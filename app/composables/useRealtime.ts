/**
 * Socket.IO 实时层（官网后台，namespace /admin，cookie official_admin_sid 鉴权，与梦媒/网关同形态）。
 *
 * - 登录态启停由 admin layout 管：进后台 connect、登出/离开 disconnect；
 * - 响应式连接状态（顶栏状态点），connect_error 区分鉴权失败（停重试、跳登录）与网络错误（退避重连）；
 * - 重连成功广播 realtime:reconnected，页面据此补拉数据（避开重连不补拉缺陷）；
 * - 事件分发走 typed emitter，组件 onEvent 订阅、卸载清理（不用 window 事件）；
 * - 推送只带标识，权威数据仍走 HTTP 重拉。
 */
import { io, type Socket } from 'socket.io-client'

export type RealtimeStatus = 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'disconnected' | 'unauthorized'

type Handler = (payload: any) => void

const handlers = new Map<string, Set<Handler>>()
let socket: Socket | null = null
let everConnected = false
let revokedHandler: ((reason: string) => void) | null = null

function emitLocal(event: string, payload: any) {
  handlers.get(event)?.forEach((fn) => {
    try {
      fn(payload)
    } catch {
      /* 单个订阅者出错不拖垮分发 */
    }
  })
}

export function useRealtime() {
  const status = useState<RealtimeStatus>('rt-status', () => 'idle')
  const totalConnections = useState<number>('rt-total-connections', () => 0)
  const lastEventAt = useState<number | null>('rt-last-event', () => null)

  function onEvent(event: string, fn: Handler): () => void {
    const set = handlers.get(event) ?? new Set()
    set.add(fn)
    handlers.set(event, set)
    return () => set.delete(fn)
  }

  function onRevoked(fn: (reason: string) => void) {
    revokedHandler = fn
  }

  function connect() {
    if (!import.meta.client || socket) return
    status.value = 'connecting'
    socket = io('/admin', {
      path: '/socket.io',
      withCredentials: true,
      // polling 先连再升级 websocket：dev 代理若不转发升级请求也能保持连接，生产自动升级
      transports: ['polling', 'websocket'],
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
      randomizationFactor: 0.5,
    })

    socket.on('connect', () => {
      const reconnected = everConnected
      everConnected = true
      status.value = 'connected'
      if (reconnected) emitLocal('realtime:reconnected', { at: Date.now() })
    })
    socket.on('disconnect', (reason) => {
      if (status.value !== 'unauthorized') {
        status.value = reason === 'io client disconnect' ? 'disconnected' : 'reconnecting'
      }
    })
    socket.io.on('reconnect_attempt', () => {
      if (status.value !== 'unauthorized') status.value = 'reconnecting'
    })
    socket.on('connect_error', (e) => {
      const msg = String(e?.message ?? '')
      if (msg.includes('UNAUTHENTICATED') || msg.includes('FORBIDDEN_ORIGIN')) {
        // 鉴权失败停重试，等登录态变化再 connect；layout 收到后跳登录
        status.value = 'unauthorized'
        if (socket) socket.io.opts.reconnection = false
        disconnect()
        status.value = 'unauthorized'
        revokedHandler?.('unauthorized')
      } else {
        status.value = 'reconnecting'
      }
    })

    socket.on('auth:session:revoked', (p: any) => {
      status.value = 'unauthorized'
      disconnect()
      status.value = 'unauthorized'
      revokedHandler?.(String(p?.reason ?? 'revoked'))
      emitLocal('auth:session:revoked', p)
    })
    socket.on('auth:session:info', (p: any) => emitLocal('auth:session:info', p))
    socket.on('presence:changed', (p: any) => {
      totalConnections.value = Number(p?.totalConnections ?? 0)
      emitLocal('presence:changed', p)
    })
    socket.on('scheduler:task', (p: any) => {
      lastEventAt.value = Date.now()
      emitLocal('scheduler:task', p)
    })
  }

  function disconnect() {
    if (socket) {
      socket.removeAllListeners()
      socket.close()
      socket = null
    }
    everConnected = false
    if (status.value !== 'unauthorized') status.value = 'idle'
  }

  const statusLabel = computed(
    () =>
      ({
        idle: '实时未连接',
        connecting: '实时连接中',
        connected: '实时已连接',
        reconnecting: '实时重连中，数据可能延迟',
        disconnected: '实时已断开，数据可能延迟',
        unauthorized: '登录已失效',
      })[status.value],
  )

  return { status, statusLabel, totalConnections, lastEventAt, connect, disconnect, onEvent, onRevoked }
}
