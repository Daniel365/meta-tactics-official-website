import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
import type { H3Event } from 'h3'
import { useDb } from './db'

/**
 * 后台鉴权：管理员账号（首次本机初始化）+ 可选旧环境口令兜底。
 *
 * - 未初始化（admin_users 为空）时，仅本机回环请求可 POST /api/admin/setup 创建首个管理员；
 * - 初始化完成后 setup 永久锁定（409），远程请求始终 403；
 * - 密码只存 scrypt 哈希；会话 cookie 为带过期时间的 HMAC 签名，无默认口令兜底；
 * - 若运维显式设置 ADMIN_TOKEN / NUXT_ADMIN_TOKEN，旧口令登录仍可用作应急通道，
 *   未设置时不存在任何默认口令。
 */
const COOKIE = 'wiki_admin'
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7
const TOKEN_USERNAME = '__env_token__'

type AdminRow = { id: number; username: string; password_hash: string }

function ensureAdminTable() {
  useDb().exec(`CREATE TABLE IF NOT EXISTS admin_users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now'))
  )`)
}

function envToken(): string {
  return process.env.ADMIN_TOKEN || process.env.NUXT_ADMIN_TOKEN || ''
}

export function isInitialized(): boolean {
  ensureAdminTable()
  const row = useDb().prepare('SELECT COUNT(*) AS n FROM admin_users').get() as { n: number }
  return row.n > 0
}

/** 只认 TCP 对端地址，不信任 X-Forwarded-For 等可伪造请求头。 */
export function isLocalRequest(event: H3Event): boolean {
  const addr = event.node?.req?.socket?.remoteAddress || ''
  const ip = addr.replace(/^::ffff:/, '')
  return ip === '::1' || ip === 'localhost' || /^127\.\d+\.\d+\.\d+$/.test(ip)
}

export function setupState(event: H3Event) {
  const initialized = isInitialized()
  const local = isLocalRequest(event)
  return { initialized, local, canSetup: !initialized && local }
}

function hashPassword(password: string): string {
  const salt = randomBytes(16)
  const hash = scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 })
  return ['scrypt', '16384', '8', '1', salt.toString('base64'), hash.toString('base64')].join('$')
}

function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split('$')
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false
  const [, n, r, p, saltB64, hashB64] = parts as [string, string, string, string, string, string]
  const expected = Buffer.from(hashB64, 'base64')
  if (!expected.length) return false
  const actual = scryptSync(password, Buffer.from(saltB64, 'base64'), expected.length, {
    N: Number(n),
    r: Number(r),
    p: Number(p),
  })
  return actual.length === expected.length && timingSafeEqual(actual, expected)
}

function findAdmin(username: string): AdminRow | undefined {
  ensureAdminTable()
  return useDb()
    .prepare('SELECT id, username, password_hash FROM admin_users WHERE username = ?')
    .get(username) as AdminRow | undefined
}

/**
 * 创建首个管理员。调用方须先校验本机来源；此处再以事务复核未初始化，
 * 避免并发请求抢注第二个账号。
 */
export function createInitialAdmin(username: string, password: string): string {
  ensureAdminTable()
  const db = useDb()
  db.exec('BEGIN IMMEDIATE')
  try {
    const row = db.prepare('SELECT COUNT(*) AS n FROM admin_users').get() as { n: number }
    if (row.n > 0) throw createError({ statusCode: 409, statusMessage: '管理员已初始化，初始化入口已锁定' })
    db.prepare('INSERT INTO admin_users(username, password_hash) VALUES(?, ?)').run(username, hashPassword(password))
    db.exec('COMMIT')
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
  return username
}

export function verifyAdminCredentials(username: unknown, password: unknown): string | null {
  if (typeof username !== 'string' || typeof password !== 'string' || !username || !password) return null
  const admin = findAdmin(username.trim())
  if (!admin) {
    // 用户不存在时也跑一次哈希，抹平响应时序差异。
    verifyPassword(password, hashPassword('timing-equalizer'))
    return null
  }
  return verifyPassword(password, admin.password_hash) ? admin.username : null
}

export function checkToken(input: unknown): boolean {
  const token = envToken()
  if (!token || typeof input !== 'string' || !input) return false
  const a = Buffer.from(input)
  const b = Buffer.from(token)
  return a.length === b.length && timingSafeEqual(a, b)
}

function sessionSecret(username: string): string | null {
  const explicit = process.env.ADMIN_SESSION_SECRET || envToken()
  if (explicit) return explicit
  if (username === TOKEN_USERNAME) return null
  // 未配会话密钥时以密码哈希为签名密钥：改密即令旧会话失效，且无硬编码默认密钥。
  return findAdmin(username)?.password_hash || null
}

function signSession(username: string): string | null {
  const secret = sessionSecret(username)
  if (!secret) return null
  const exp = Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS
  const payload = `v2.${Buffer.from(username).toString('base64url')}.${exp}`
  const sig = createHmac('sha256', secret).update(payload).digest('base64url')
  return `${payload}.${sig}`
}

export function sessionUsername(event: H3Event): string | null {
  const value = getCookie(event, COOKIE)
  if (!value) return null
  const parts = value.split('.')
  if (parts.length !== 4 || parts[0] !== 'v2') return null
  const [, userB64, expText, sig] = parts as [string, string, string, string]
  const exp = Number(expText)
  if (!Number.isFinite(exp) || exp <= Math.floor(Date.now() / 1000)) return null
  let username = ''
  try {
    username = Buffer.from(userB64, 'base64url').toString('utf8')
  } catch {
    return null
  }
  if (!username) return null
  if (username === TOKEN_USERNAME && !envToken()) return null
  if (username !== TOKEN_USERNAME && !findAdmin(username)) return null
  const secret = sessionSecret(username)
  if (!secret) return null
  const payload = `v2.${userB64}.${expText}`
  const expected = createHmac('sha256', secret).update(payload).digest('base64url')
  const a = Buffer.from(sig)
  const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b) ? username : null
}

export function isAdmin(event: H3Event): boolean {
  return sessionUsername(event) !== null
}

export function setAdminCookie(event: H3Event, username: string) {
  const value = signSession(username)
  if (!value) throw createError({ statusCode: 500, statusMessage: '会话签发失败，请检查管理员配置' })
  setCookie(event, COOKIE, value, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_TTL_SECONDS,
    secure: process.env.NODE_ENV === 'production',
  })
}

export function setTokenAdminCookie(event: H3Event) {
  setAdminCookie(event, TOKEN_USERNAME)
}

export function clearAdminCookie(event: H3Event) {
  deleteCookie(event, COOKIE, { path: '/' })
}

export function requireAdmin(event: H3Event) {
  if (!isAdmin(event)) throw createError({ statusCode: 401, statusMessage: '未登录或登录已过期' })
}
