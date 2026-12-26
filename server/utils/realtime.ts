/**
 * Socket.IO 实时层（官网 3200，Nitro 同端口挂载，namespace /admin）。
 *
 * 形态与元弈梦媒 / 元弈网关一致（见《元弈-Socket.IO登录态与定时器收拢技术实现文档》）：
 * - 登录态本体不动：握手读 official_admin_sid cookie（旧名 wiki_admin 验签通过也认），复用 auth.ts 与 HTTP 完全相同的 HMAC 校验；
 *   无有效会话直接拒绝握手，不降级 guest，默认 namespace 一律拒绝（只开 /admin）；
 * - Origin 白名单：同源放行，跨源须在配置中心 auth.socket_allowed_origins 登记
 *   （mail.site_origin 同源也放行），防跨站 WebSocket 劫持（CSWSH）；
 * - 连接注册表（内存 Map，单实例精确统计）+ 房间 principal:admin:{username} / surface:admin；
 * - 撤销即断：登出 / 改密 / TOTP 重绑 / 重置走 revokeAdminSessions()，先推
 *   auth:session:revoked，再服务端 disconnectSockets 主动断开（不靠客户端自觉）；
 * - 推送只带标识与原因，权威数据客户端走 HTTP 重拉（scheduler:task 例外：连接即推一份
 *   调度快照，之后只推 {taskId,status,at}，页面收到再重拉）。
 *
 * Nitro 挂载走 Socket.IO 官方 Nuxt 指南：engine.io 手工 bind + nitroApp.router 注册
 * /socket.io/（polling 走 handler，websocket 走 Nitro 实验性 websocket peer）。
 * 需要 nuxt.config 里 nitro.features.websocket = true。
 */
import { createHash } from 'node:crypto'
import { Server as Engine } from 'engine.io'
import { Server, type Namespace, type Socket } from 'socket.io'
import { sessionUsernameFromCookieHeader } from './auth'
import { cfgString } from './config'
import { useDb } from './db'

/** 单管理员同时连接上限（多标签页够用，防刷连接） */
const MAX_CONNECTIONS_PER_ADMIN = 10

export type RealtimePresence = {
  namespace: '/admin'
  ready: boolean
  totalConnections: number
  online: { username: string | null; connections: number; connectedAt: string; lastSeenAt: string }[]
}

type ConnInfo = {
  id: string
  username: string
  connectedAt: number
  lastSeenAt: number
  ip: string
  ua: string
}

type RealtimeState = {
  io: Server | null
  engine: Engine | null
  admin: Namespace | null
  user: Namespace | null
  nitroApp: unknown
  conns: Map<string, ConnInfo>
  byPrincipal: Map<string, Set<string>>
}

type RealtimeGlobals = { __wikiRealtime?: RealtimeState }
const G = globalThis as unknown as RealtimeGlobals

function state(): RealtimeState {
  if (!G.__wikiRealtime) {
    G.__wikiRealtime = { io: null, engine: null, admin: null, user: null, nitroApp: null, conns: new Map(), byPrincipal: new Map() }
  }
  return G.__wikiRealtime
}

function principalRoom(username: string): string {
  return `principal:admin:${username}`
}

/* ------------------------------------------------------------ Origin 白名单 */

function configuredOrigins(): string[] {
  const out: string[] = []
  try {
    for (const raw of cfgString('auth.socket_allowed_origins').split(',')) {
      const v = raw.trim().replace(/\/$/, '')
      if (v) out.push(v)
    }
    const site = cfgString('mail.site_origin').trim()
    if (site) {
      try {
        out.push(new URL(site).origin)
      } catch {
        /* 配置写错就不放行这一项，握手鉴权仍在 */
      }
    }
  } catch {
    /* 配置中心读不到时只剩同源放行，不放大面 */
  }
  return out
}

/**
 * 握手 Origin 校验：无 Origin 的非浏览器客户端放行到鉴权一步（仍须有效 cookie）；
 * 浏览器必带 Origin——同源（Origin 主机 == Host）或白名单内才放行。
 */
export function isAllowedSocketOrigin(origin: string | undefined | null, host: string | undefined | null): boolean {
  if (!origin) return true
  let url: URL
  try {
    url = new URL(origin)
  } catch {
    return false
  }
  if (host && url.host === host) return true
  return configuredOrigins().includes(url.origin)
}

/** CORS 头只给白名单跨源；同源请求不需要 ACAO，allowRequest 已按 Host 校验过。 */
function corsOriginAllowed(origin: string | undefined): boolean {
  if (!origin) return true
  try {
    return configuredOrigins().includes(new URL(origin).origin)
  } catch {
    return false
  }
}

/* ------------------------------------------------------------------ 挂载 */

type NitroAppLike = {
  router: { use: (path: string, handler: unknown) => void }
  hooks?: { hook: (name: string, fn: (...args: any[]) => unknown) => void }
}

export function initRealtime(
  nitroApp: NitroAppLike,
  opts?: { onAdminConnect?: (socket: Socket) => void },
): void {
  const st = state()
  // dev 热重载会换一个新的 nitroApp：同 app 不重复挂，换 app 则关旧的、重新注册路由
  if (st.io && st.nitroApp === nitroApp) return
  if (st.io) {
    try {
      st.io.close()
    } catch {
      /* 旧实例已死就算了 */
    }
    st.conns.clear()
    st.byPrincipal.clear()
  }

  const engine = new Engine({
    path: '/socket.io/',
    pingInterval: 25_000,
    pingTimeout: 20_000,
    maxHttpBufferSize: 1_000_000,
    cors: {
      origin: (origin, callback) => callback(null, corsOriginAllowed(origin)),
      credentials: true,
    },
    allowRequest: (req, callback) => {
      callback(null, isAllowedSocketOrigin(req.headers.origin, req.headers.host))
    },
  })
  const io = new Server({
    path: '/socket.io/',
    cors: {
      origin: (origin, callback) => callback(null, corsOriginAllowed(origin)),
      credentials: true,
    },
  })
  io.bind(engine)

  // 默认 namespace 不开：无会话降级 guest 的面直接关掉，只认 /admin
  io.use((_socket, next) => next(new Error('UNAUTHENTICATED: use /admin namespace')))

  const admin = io.of('/admin')
  admin.use((socket, next) => {
    const headers = socket.handshake.headers
    if (!isAllowedSocketOrigin(headers.origin, headers.host)) {
      return next(new Error('FORBIDDEN_ORIGIN'))
    }
    const username = sessionUsernameFromCookieHeader(headers.cookie)
    if (!username) return next(new Error('UNAUTHENTICATED'))
    if ((st.byPrincipal.get(username)?.size ?? 0) >= MAX_CONNECTIONS_PER_ADMIN) {
      return next(new Error('TOO_MANY_CONNECTIONS'))
    }
    socket.data.username = username
    next()
  })

  admin.on('connection', (socket) => {
    const username = String(socket.data.username ?? '')
    const now = Date.now()
    const info: ConnInfo = {
      id: socket.id,
      username,
      connectedAt: now,
      lastSeenAt: now,
      ip: socket.handshake.address ?? '',
      ua: String(socket.handshake.headers['user-agent'] ?? '').slice(0, 200),
    }
    st.conns.set(socket.id, info)
    const set = st.byPrincipal.get(username) ?? new Set<string>()
    set.add(socket.id)
    st.byPrincipal.set(username, set)
    void socket.join(principalRoom(username))
    void socket.join('surface:admin')

    socket.emit('auth:session:info', {
      username: username.startsWith('__') ? null : username,
      connectedAt: new Date(now).toISOString(),
    })
    emitPresence(username)
    try {
      opts?.onAdminConnect?.(socket)
    } catch (e: any) {
      console.warn('[realtime] onAdminConnect failed:', String(e?.message ?? e).slice(0, 160))
    }

    socket.on('disconnect', () => {
      st.conns.delete(socket.id)
      const s = st.byPrincipal.get(username)
      if (s) {
        s.delete(socket.id)
        if (!s.size) st.byPrincipal.delete(username)
      }
      emitPresence(username)
    })
  })

  // 普通用户 namespace：收银台 payment.order_updated 推送（只带定位，前端收到后查单确认）
  const userNs = io.of('/user')
  userNs.use((socket, next) => {
    const headers = socket.handshake.headers
    if (!isAllowedSocketOrigin(headers.origin, headers.host)) return next(new Error('FORBIDDEN_ORIGIN'))
    const cookie = String(headers.cookie ?? '')
    const sid = cookie.split(';').map((p) => p.trim()).find((p) => p.startsWith('official_user_sid='))?.slice('official_user_sid='.length)
    if (!sid) return next(new Error('UNAUTHENTICATED'))
    try {
      const hash = createHash('sha256').update(decodeURIComponent(sid)).digest('hex')
      const row = useDb().prepare(
        `SELECT u.id FROM user_sessions s JOIN users u ON u.id = s.user_id
         WHERE s.session_hash = ? AND s.revoked_at IS NULL AND s.expires_at > datetime('now') AND u.status = 'active'`,
      ).get(hash) as { id: number } | undefined
      if (!row) return next(new Error('UNAUTHENTICATED'))
      socket.data.user_id = row.id
      next()
    } catch {
      next(new Error('UNAUTHENTICATED'))
    }
  })
  userNs.on('connection', (socket) => {
    void socket.join(`principal:user:${socket.data.user_id}`)
  })
  st.user = userNs

  // 路由注册不在这里做：plugin 里 router.use 的 handler 带不上 __websocket__，
  // Nitro 的升级路由收录不到（实测 websocket 升级落到普通 handler 被 engine 400）。
  // /socket.io 入口改走 server/routes/socket.io.ts 扫描路由，委托下面两个函数。

  nitroApp.hooks?.hook('close', () => {
    try {
      io.close()
    } catch {
      /* 关闭阶段忽略 */
    }
  })

  st.io = io
  st.engine = engine
  st.admin = admin
  st.nitroApp = nitroApp
  console.log('[realtime] socket.io mounted at /socket.io (namespace /admin, cookie official_admin_sid)')
}

/* ------------------------------------------------------- 路由委托（扫描路由） */

/** polling 传输：server/routes/socket.io.ts 的普通 handler 委托到 engine。 */
export function handleSocketIoRequest(event: any): void {
  const engine = state().engine
  if (!engine) throw createError({ statusCode: 503, message: '实时层未就绪' })
  engine.handleRequest(event.node.req, event.node.res)
  event._handled = true
}

/** websocket 传输：Nitro/crossws peer 还原成 node req + socket 交给 engine（官方 Nuxt 指南同法）。 */
export function handleSocketIoWebSocket(peer: any): void {
  const engine = state().engine
  if (!engine) {
    peer.close?.()
    return
  }
  const nodeReq = peer._internal?.nodeReq ?? peer.context?.nodeReq
  if (!nodeReq) {
    console.warn('[realtime] websocket peer without nodeReq, closing')
    peer.close?.()
    return
  }
  engine.prepare(nodeReq)
  engine.onWebSocket(nodeReq, nodeReq.socket, peer.websocket ?? peer._internal?.ws)
}

/* ------------------------------------------------------------------ 推送 */

function emitPresence(username: string) {
  const st = state()
  const connections = st.byPrincipal.get(username)?.size ?? 0
  st.admin?.to('surface:admin').emit('presence:changed', {
    username: username.startsWith('__') ? null : username,
    online: connections > 0,
    connections,
    totalConnections: st.conns.size,
    at: new Date().toISOString(),
  })
}

/** 收银台订单变更推送：payload 只带定位信息，前端必须查单确认（契约 §7.1）。 */
export function emitPaymentOrderUpdated(userId: number, payload: {
  contract_version: string; app_code: string; biz_order_no: string; status: string; updated_at: string
}): void {
  try {
    state().user?.to(`principal:user:${userId}`).emit('payment.order_updated', payload)
  } catch { /* 实时层未就绪时轮询兜底 */ }
}

export function emitToAdmins(event: string, payload: unknown): void {
  state().admin?.to('surface:admin').emit(event, payload)
}

/** 调度任务状态变化：只带标识，页面收到后重拉 /api/admin/scheduler 对账。 */
export function emitSchedulerTask(
  taskId: string | null,
  status: 'running' | 'ok' | 'error' | 'skipped' | 'updated' | 'snapshot',
  extra?: Record<string, unknown>,
): void {
  emitToAdmins('scheduler:task', { taskId, status, at: new Date().toISOString(), ...extra })
}

/* -------------------------------------------------------------- 撤销即断 */

/**
 * 撤销某管理员的全部实时连接：先推 auth:session:revoked（前端跳登录并提示原因），
 * 稍等一拍再服务端主动 disconnectSockets——双保险，不靠客户端自觉断开。
 * 返回被撤销的连接数。登出 / 改密 / TOTP 重绑 / 密码重置都走这里。
 */
export function revokeAdminSessions(username: string, reason: string): number {
  const st = state()
  if (!st.admin || !username) return 0
  const count = st.byPrincipal.get(username)?.size ?? 0
  if (!count) return 0
  const room = principalRoom(username)
  st.admin.to(room).emit('auth:session:revoked', { reason, at: new Date().toISOString() })
  const timer = setTimeout(() => {
    try {
      st.admin?.in(room).disconnectSockets(true)
    } catch {
      /* 连接可能已自行断开 */
    }
  }, 100)
  ;(timer as unknown as { unref?: () => void }).unref?.()
  return count
}

/** 撤销全部管理员连接（初始化重建管理员等极端路径）。 */
export function revokeAllAdminSessions(reason: string): number {
  const st = state()
  if (!st.admin) return 0
  const count = st.conns.size
  if (!count) return 0
  st.admin.to('surface:admin').emit('auth:session:revoked', { reason, at: new Date().toISOString() })
  const timer = setTimeout(() => {
    try {
      st.admin?.in('surface:admin').disconnectSockets(true)
    } catch {
      /* 同上 */
    }
  }, 100)
  ;(timer as unknown as { unref?: () => void }).unref?.()
  return count
}

/* ------------------------------------------------------------------ 在线 */

export function getRealtimePresence(): RealtimePresence {
  const st = state()
  const byUser = new Map<string, ConnInfo[]>()
  for (const info of st.conns.values()) {
    const list = byUser.get(info.username) ?? []
    list.push(info)
    byUser.set(info.username, list)
  }
  return {
    namespace: '/admin',
    ready: st.admin !== null,
    totalConnections: st.conns.size,
    online: [...byUser.entries()].map(([username, list]) => ({
      username: username.startsWith('__') ? null : username,
      connections: list.length,
      connectedAt: new Date(Math.min(...list.map((c) => c.connectedAt))).toISOString(),
      lastSeenAt: new Date(Math.max(...list.map((c) => c.lastSeenAt))).toISOString(),
    })),
  }
}
