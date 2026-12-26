import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
import type { H3Event } from 'h3'
import { useDb } from './db'
import { hashPassword } from './auth'
import { cfgBool, cfgNumber, cfgString } from './config'
import { mailConfig, mailReady, sendMail } from './mailer'

/**
 * 官网身份层（O1）：临时访客 guest / 注册用户 user / 管理员 admin 三套主体分离。
 * - 访客是临时用户：匿名会话 + 收藏/进度/购买意图 + 访客分析主体，不是账号。
 * - 用户：邮箱密码 + 邮箱验证码；订单/权益归 user_id，邮箱只作账号标识。
 * - 管理员继续走 auth.ts（official_admin_sid），本文件不碰。
 * 字段全下划线；会话只存 sid 哈希，Cookie 分名防互顶。
 */

export const USER_COOKIE = 'official_user_sid'
export const GUEST_COOKIE = 'official_guest_sid'

const nowIso = () => new Date().toISOString()
const sha256 = (s: string) => createHash('sha256').update(s).digest('hex')
const randomToken = (bytes = 32) => randomBytes(bytes).toString('base64url')

function cfgNum(key: string, fallback: number): number {
  try { const v = cfgNumber(key); return Number.isFinite(v) && v > 0 ? v : fallback } catch { return fallback }
}
function cfgFlag(key: string, fallback: boolean): boolean {
  try { return cfgBool(key) } catch { return fallback }
}
function cfgStr(key: string, fallback = ''): string {
  try { return cfgString(key) || fallback } catch { return fallback }
}

export function ensureIdentitySchema() {
  const db = useDb()
  db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE,
  email_verified_at TEXT,
  display_name TEXT NOT NULL DEFAULT '',
  avatar_url TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_login_at TEXT
);
CREATE TABLE IF NOT EXISTS user_identities (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  provider_subject TEXT NOT NULL,
  credential_hash TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(provider, provider_subject)
);
CREATE TABLE IF NOT EXISTS user_sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  session_hash TEXT NOT NULL UNIQUE,
  device_label TEXT NOT NULL DEFAULT '',
  ip_hash TEXT NOT NULL DEFAULT '',
  user_agent_hash TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL,
  revoked_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_user_sessions_user ON user_sessions(user_id, expires_at);
CREATE TABLE IF NOT EXISTS guests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  guest_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL,
  merged_into_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  merged_at TEXT,
  purchase_intent TEXT NOT NULL DEFAULT '',
  entry_source TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS favorites (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  guest_id INTEGER REFERENCES guests(id) ON DELETE CASCADE,
  post_id INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK ((user_id IS NULL) <> (guest_id IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_favorites_user_post ON favorites(user_id, post_id) WHERE user_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_favorites_guest_post ON favorites(guest_id, post_id) WHERE guest_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS reading_progress (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  guest_id INTEGER REFERENCES guests(id) ON DELETE CASCADE,
  post_id INTEGER NOT NULL,
  progress REAL NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK ((user_id IS NULL) <> (guest_id IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_progress_user_post ON reading_progress(user_id, post_id) WHERE user_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_progress_guest_post ON reading_progress(guest_id, post_id) WHERE guest_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS auth_tokens (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  purpose TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS auth_rate_limits (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  bucket TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_auth_rate_bucket ON auth_rate_limits(bucket, created_at);
CREATE TABLE IF NOT EXISTS identity_audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_type TEXT NOT NULL,
  actor_id TEXT NOT NULL DEFAULT '',
  action TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS access_passes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code_hash TEXT NOT NULL UNIQUE,
  collection_id INTEGER,
  post_id INTEGER,
  max_uses INTEGER NOT NULL DEFAULT 1,
  used_count INTEGER NOT NULL DEFAULT 0,
  expires_at TEXT,
  revoked_at TEXT,
  created_by TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`)
  // 权益/订单归户增量列（表可能尚未由 content/payment 建，先探存在）
  const addCol = (table: string, col: string, ddl: string) => {
    const exists = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(table)
    if (!exists) return
    const cols = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]
    if (!cols.some((c) => c.name === col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${ddl}`)
  }
  addCol('entitlements', 'user_id', 'user_id INTEGER')
  addCol('entitlements', 'grant_source', "grant_source TEXT NOT NULL DEFAULT ''")
  addCol('entitlements', 'source_order_no', "source_order_no TEXT NOT NULL DEFAULT ''")
  addCol('entitlements', 'grant_reason', "grant_reason TEXT NOT NULL DEFAULT ''")
  addCol('entitlements', 'granted_by', "granted_by TEXT NOT NULL DEFAULT ''")
  addCol('pay_orders', 'user_id', 'user_id INTEGER')
  addCol('pay_orders', 'intent_type', "intent_type TEXT NOT NULL DEFAULT ''")
  addCol('pay_orders', 'entry_source', "entry_source TEXT NOT NULL DEFAULT ''")
  addCol('pay_orders', 'checkout_kind_snapshot', "checkout_kind_snapshot TEXT NOT NULL DEFAULT ''")
  addCol('pay_orders', 'presentation', "presentation TEXT NOT NULL DEFAULT ''")
}

export function auditIdentity(actor_type: string, actor_id: string | number, action: string, detail = '') {
  ensureIdentitySchema()
  useDb().prepare('INSERT INTO identity_audit(actor_type, actor_id, action, detail) VALUES(?, ?, ?, ?)')
    .run(actor_type, String(actor_id), action, detail.slice(0, 500))
}

function cookieSecure(): boolean {
  const policy = cfgStr('auth.cookie_secure', 'auto')
  return policy === 'always' || (policy === 'auto' && process.env.NODE_ENV === 'production')
}
function setSidCookie(event: H3Event, name: string, value: string, maxAgeDays: number) {
  setCookie(event, name, value, {
    httpOnly: true, sameSite: 'lax', path: '/', secure: cookieSecure(),
    maxAge: Math.floor(maxAgeDays * 86400),
  })
}

export type Subject =
  | { subject_type: 'user'; user_id: number; email: string; display_name: string; email_verified_at: string | null }
  | { subject_type: 'guest'; guest_id: number }
  | { subject_type: 'anonymous' }

export function currentUser(event: H3Event) {
  ensureIdentitySchema()
  const sid = getCookie(event, USER_COOKIE)
  if (!sid) return null
  const row = useDb().prepare(
    `SELECT u.id, u.email, u.display_name, u.email_verified_at, u.status, s.id AS session_id, s.expires_at
     FROM user_sessions s JOIN users u ON u.id = s.user_id
     WHERE s.session_hash = ? AND s.revoked_at IS NULL AND s.expires_at > datetime('now')`,
  ).get(sha256(sid)) as any
  if (!row || row.status !== 'active') return null
  useDb().prepare("UPDATE user_sessions SET last_seen_at = datetime('now') WHERE id = ?").run(row.session_id)
  return row as { id: number; email: string; display_name: string; email_verified_at: string | null; session_id: number }
}

export function currentGuest(event: H3Event, create = false): { id: number } | null {
  ensureIdentitySchema()
  const sid = getCookie(event, GUEST_COOKIE)
  if (sid) {
    const row = useDb().prepare(
      "SELECT id FROM guests WHERE guest_hash = ? AND merged_into_user_id IS NULL AND expires_at > datetime('now')",
    ).get(sha256(sid)) as { id: number } | undefined
    if (row) {
      useDb().prepare("UPDATE guests SET last_seen_at = datetime('now') WHERE id = ?").run(row.id)
      return row
    }
  }
  if (!create) return null
  const days = cfgNum('identity.guest_ttl_days', 30)
  const token = randomToken()
  const expires = new Date(Date.now() + days * 86400_000).toISOString()
  const r = useDb().prepare('INSERT INTO guests(guest_hash, expires_at) VALUES(?, ?)').run(sha256(token), expires)
  setSidCookie(event, GUEST_COOKIE, token, days)
  return { id: Number(r.lastInsertRowid) }
}

export function resolveSubject(event: H3Event, createGuest = false): Subject {
  const user = currentUser(event)
  if (user) return { subject_type: 'user', user_id: user.id, email: user.email, display_name: user.display_name, email_verified_at: user.email_verified_at }
  const guest = currentGuest(event, createGuest)
  if (guest) return { subject_type: 'guest', guest_id: guest.id }
  return { subject_type: 'anonymous' }
}

export function requireUser(event: H3Event) {
  const user = currentUser(event)
  if (!user) throw createError({ statusCode: 401, message: '请先登录' })
  return user
}

function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split('$')
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false
  const [, n, r, p, saltB64, hashB64] = parts as [string, string, string, string, string, string]
  const expected = Buffer.from(hashB64, 'base64')
  if (!expected.length) return false
  const actual = scryptSync(password, Buffer.from(saltB64, 'base64'), expected.length, { N: Number(n), r: Number(r), p: Number(p) })
  return actual.length === expected.length && timingSafeEqual(actual, expected)
}

export const normalizeEmail = (v: unknown) => String(v ?? '').trim().toLowerCase()
export const validEmail = (email: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254

export function rateLimit(bucket: string, limit: number, windowMinutes: number) {
  ensureIdentitySchema()
  const db = useDb()
  db.prepare("DELETE FROM auth_rate_limits WHERE created_at < datetime('now', '-1 day')").run()
  const row = db.prepare(
    `SELECT COUNT(*) AS n FROM auth_rate_limits WHERE bucket = ? AND created_at > datetime('now', ?)`,
  ).get(bucket, `-${windowMinutes} minutes`) as { n: number }
  if (row.n >= limit) throw createError({ statusCode: 429, message: '操作太频繁，请稍后再试' })
  db.prepare('INSERT INTO auth_rate_limits(bucket) VALUES(?)').run(bucket)
}
export function clientIpHash(event: H3Event): string {
  const ip = getHeader(event, 'x-forwarded-for')?.split(',')[0]?.trim() || event.node?.req?.socket?.remoteAddress || ''
  return ip ? sha256(ip).slice(0, 32) : ''
}

function issueUserSession(event: H3Event, userId: number) {
  const days = cfgNum('identity.user_session_ttl_days', 30)
  const token = randomToken()
  const expires = new Date(Date.now() + days * 86400_000).toISOString()
  const ua = getHeader(event, 'user-agent') || ''
  useDb().prepare(
    'INSERT INTO user_sessions(user_id, session_hash, device_label, ip_hash, user_agent_hash, expires_at) VALUES(?, ?, ?, ?, ?, ?)',
  ).run(userId, sha256(token), ua.slice(0, 80), clientIpHash(event), ua ? sha256(ua).slice(0, 32) : '', expires)
  setSidCookie(event, USER_COOKIE, token, days)
  useDb().prepare("UPDATE users SET last_login_at = datetime('now') WHERE id = ?").run(userId)
}

/** 登录/注册成功后合并访客：收藏/进度/购买意图/分析归并，访客失效换发正式会话。 */
export function mergeGuestIntoUser(event: H3Event, userId: number) {
  const guest = currentGuest(event, false)
  if (!guest) return { merged: false }
  const db = useDb()
  db.exec('BEGIN IMMEDIATE')
  try {
    db.prepare(
      `INSERT INTO favorites(user_id, guest_id, post_id, created_at, updated_at)
       SELECT ?, NULL, post_id, created_at, updated_at FROM favorites WHERE guest_id = ?
       ON CONFLICT(user_id, post_id) WHERE user_id IS NOT NULL DO UPDATE SET updated_at = excluded.updated_at`,
    ).run(userId, guest.id)
    db.prepare('DELETE FROM favorites WHERE guest_id = ?').run(guest.id)
    db.prepare(
      `INSERT INTO reading_progress(user_id, guest_id, post_id, progress, updated_at)
       SELECT ?, NULL, post_id, progress, updated_at FROM reading_progress WHERE guest_id = ?
       ON CONFLICT(user_id, post_id) WHERE user_id IS NOT NULL
       DO UPDATE SET progress = excluded.progress, updated_at = excluded.updated_at
       WHERE excluded.updated_at > reading_progress.updated_at`,
    ).run(userId, guest.id)
    db.prepare('DELETE FROM reading_progress WHERE guest_id = ?').run(guest.id)
    // 分析历史归并（表由 analytics 建，存在才并）
    for (const table of ['analytics_events', 'analytics_sessions']) {
      const exists = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(table)
      if (exists) db.prepare(`UPDATE ${table} SET user_id = ? WHERE guest_id = ? AND user_id IS NULL`).run(userId, guest.id)
    }
    db.prepare("UPDATE guests SET merged_into_user_id = ?, merged_at = datetime('now') WHERE id = ?").run(userId, guest.id)
    db.exec('COMMIT')
  } catch (e) { db.exec('ROLLBACK'); throw e }
  deleteCookie(event, GUEST_COOKIE, { path: '/' })
  auditIdentity('user', userId, 'guest_merged', `guest_id=${guest.id}`)
  return { merged: true, guest_id: guest.id }
}

/** 历史 user_key 权益认领：仅同邮箱且已验证时，认领一次并使旧凭证失效。 */
export function claimLegacyEntitlements(userId: number, email: string) {
  ensureIdentitySchema()
  const db = useDb()
  const cols = db.prepare('PRAGMA table_info(entitlements)').all() as { name: string }[]
  if (!cols.some((c) => c.name === 'user_id')) return { claimed: 0 }
  const r = db.prepare(
    "UPDATE entitlements SET user_id = ?, grant_source = CASE WHEN grant_source = '' THEN 'migration' ELSE grant_source END WHERE lower(user_key) = lower(?) AND user_id IS NULL",
  ).run(userId, email)
  if (Number(r.changes) > 0) auditIdentity('user', userId, 'legacy_entitlements_claimed', `count=${r.changes}`)
  return { claimed: Number(r.changes) }
}

function publicUser(row: any) {
  return {
    user_id: row.id, email: row.email, display_name: row.display_name || '',
    email_verified_at: row.email_verified_at ?? null, created_at: row.created_at ?? null,
    last_login_at: row.last_login_at ?? null,
  }
}
function findUserByEmail(email: string) {
  return useDb().prepare('SELECT * FROM users WHERE lower(email) = lower(?)').get(email) as any
}

export async function registerUser(event: H3Event, body: any) {
  ensureIdentitySchema()
  if (!cfgFlag('identity.registration_enabled', true)) throw createError({ statusCode: 403, message: '注册暂未开放' })
  const email = normalizeEmail(body?.email)
  const password = String(body?.password ?? '')
  const display_name = String(body?.display_name ?? '').trim().slice(0, 60)
  if (!validEmail(email)) throw createError({ statusCode: 400, message: '邮箱格式不正确' })
  if (password.length < 8) throw createError({ statusCode: 400, message: '密码至少 8 位' })
  rateLimit(`register:${clientIpHash(event)}`, 10, 60)
  if (findUserByEmail(email)) throw createError({ statusCode: 409, message: '该邮箱已注册，请直接登录' })
  const db = useDb()
  const r = db.prepare('INSERT INTO users(email, display_name) VALUES(?, ?)').run(email, display_name)
  const userId = Number(r.lastInsertRowid)
  db.prepare('INSERT INTO user_identities(user_id, provider, provider_subject, credential_hash) VALUES(?, ?, ?, ?)')
    .run(userId, 'email_password', email, hashPassword(password))
  mergeGuestIntoUser(event, userId)
  issueUserSession(event, userId)
  await sendAuthToken(event, email, 'verify_email').catch(() => null)
  auditIdentity('user', userId, 'registered')
  return publicUser(findUserByEmail(email))
}

function passwordIdentity(userId: number) {
  return useDb().prepare("SELECT credential_hash FROM user_identities WHERE user_id = ? AND provider = 'email_password'").get(userId) as any
}

/** 已注册用户的密码校验：错误明示（停用 / 未设密码 / 密码错误），不给模糊报错。 */
function assertPasswordLogin(user: any, password: string) {
  if (user.status !== 'active') throw createError({ statusCode: 403, message: '账号已停用，请联系站长处理' })
  const identity = passwordIdentity(user.id)
  if (!identity?.credential_hash) {
    throw createError({ statusCode: 409, message: '该邮箱已注册但未设置密码，请用邮箱验证码登录，或通过忘记密码设置密码' })
  }
  if (!verifyPassword(password, identity.credential_hash)) {
    throw createError({ statusCode: 401, message: '密码错误，请重试或找回密码' })
  }
}

export function loginUser(event: H3Event, body: any) {
  ensureIdentitySchema()
  const email = normalizeEmail(body?.email)
  const password = String(body?.password ?? '')
  rateLimit(`login:${clientIpHash(event)}:${email}`, 20, 15)
  const user = findUserByEmail(email)
  if (!user) throw createError({ statusCode: 401, message: '该邮箱尚未注册' })
  assertPasswordLogin(user, password)
  mergeGuestIntoUser(event, user.id)
  issueUserSession(event, user.id)
  if (user.email_verified_at) claimLegacyEntitlements(user.id, user.email)
  auditIdentity('user', user.id, 'login')
  return publicUser(user)
}

/**
 * 登录即注册（参考元弈梦媒邮箱登录）：邮箱没注册过就自动建号并登录，
 * 已注册走密码校验。成功后合并访客收藏/进度/分析，换发正式会话。
 * 防暴力破解/批量注册：同 IP+邮箱 15 分钟 20 次、同 IP 15 分钟 60 次双桶限流。
 */
export async function loginOrRegisterUser(event: H3Event, body: any) {
  ensureIdentitySchema()
  const email = normalizeEmail(body?.email)
  const password = String(body?.password ?? '')
  const display_name = String(body?.display_name ?? '').trim().slice(0, 60)
  if (!validEmail(email)) throw createError({ statusCode: 400, message: '邮箱格式不正确' })
  if (password.length < 8) throw createError({ statusCode: 400, message: '密码至少 8 位' })
  const ip_hash = clientIpHash(event)
  rateLimit(`login-or-register:${ip_hash}:${email}`, 20, 15)
  rateLimit(`login-or-register-ip:${ip_hash}`, 60, 15)
  const existing = findUserByEmail(email)
  if (existing) {
    assertPasswordLogin(existing, password)
    const merged = mergeGuestIntoUser(event, existing.id)
    issueUserSession(event, existing.id)
    if (existing.email_verified_at) claimLegacyEntitlements(existing.id, existing.email)
    auditIdentity('user', existing.id, 'login', 'login_or_register')
    return { user: publicUser(existing), is_new_user: false, guest_merged: merged.merged }
  }
  if (!cfgFlag('identity.registration_enabled', true)) throw createError({ statusCode: 403, message: '注册暂未开放' })
  const db = useDb()
  const r = db.prepare('INSERT INTO users(email, display_name) VALUES(?, ?)').run(email, display_name)
  const userId = Number(r.lastInsertRowid)
  db.prepare('INSERT INTO user_identities(user_id, provider, provider_subject, credential_hash) VALUES(?, ?, ?, ?)')
    .run(userId, 'email_password', email, hashPassword(password))
  const merged = mergeGuestIntoUser(event, userId)
  issueUserSession(event, userId)
  await sendAuthToken(event, email, 'verify_email').catch(() => null)
  auditIdentity('user', userId, 'registered', 'login_or_register')
  return { user: publicUser(findUserByEmail(email)), is_new_user: true, guest_merged: merged.merged }
}

export function logoutUser(event: H3Event) {
  ensureIdentitySchema()
  const sid = getCookie(event, USER_COOKIE)
  if (sid) useDb().prepare("UPDATE user_sessions SET revoked_at = datetime('now') WHERE session_hash = ?").run(sha256(sid))
  deleteCookie(event, USER_COOKIE, { path: '/' })
  return { ok: true }
}

/** 邮箱验证码 / 验证 / 找回：token 只存哈希、单次、短时；无 SMTP 时明示不可用不假发。 */
export async function sendAuthToken(event: H3Event, rawEmail: string, purpose: 'verify_email' | 'login_code' | 'password_reset') {
  ensureIdentitySchema()
  const email = normalizeEmail(rawEmail)
  if (!validEmail(email)) throw createError({ statusCode: 400, message: '邮箱格式不正确' })
  rateLimit(`token:${purpose}:${email}`, 5, 15)
  const user = findUserByEmail(email)
  // 防枚举：找回/验证码对不存在邮箱也回 ok（但不真发）
  if (!user && purpose !== 'verify_email') return { ok: true, mail_ready: mailReady() }
  if (!mailReady()) {
    if (purpose === 'verify_email') return { ok: false, mail_ready: false, message: '邮件服务未配置，邮箱验证暂不可用' }
    throw createError({ statusCode: 503, message: '邮件服务未配置，暂不能发送验证码' })
  }
  const isCode = purpose === 'login_code'
  const token = isCode ? String(Math.floor(100000 + Math.random() * 900000)) : randomToken(24)
  const minutes = cfgNum('identity.auth_token_ttl_minutes', isCode ? 10 : 60)
  const expires = new Date(Date.now() + minutes * 60_000).toISOString()
  useDb().prepare('INSERT INTO auth_tokens(user_id, email, purpose, token_hash, expires_at) VALUES(?, ?, ?, ?, ?)')
    .run(user?.id ?? null, email, purpose, sha256(`${purpose}:${email}:${token}`), expires)
  const origin = cfgStr('site.canonical_origin') || cfgStr('mail.site_origin') || 'http://localhost:3200'
  const subject = purpose === 'login_code' ? '元弈官网登录验证码' : purpose === 'password_reset' ? '元弈官网重置密码' : '元弈官网验证邮箱'
  const text = isCode
    ? `你的登录验证码是 ${token}，${minutes} 分钟内有效。如非本人操作请忽略。`
    : purpose === 'password_reset'
      ? `点击链接重置密码（${minutes} 分钟内有效）：${origin}/forgot-password?token=${token}&email=${encodeURIComponent(email)}`
      : `点击链接验证邮箱（${minutes} 分钟内有效）：${origin}/login?verify_token=${token}&email=${encodeURIComponent(email)}`
  await sendMail(mailConfig()!, email, subject, text)
  return { ok: true, mail_ready: true }
}

function consumeAuthToken(email: string, purpose: string, token: string) {
  const row = useDb().prepare(
    "SELECT * FROM auth_tokens WHERE email = ? AND purpose = ? AND token_hash = ? AND used_at IS NULL AND expires_at > datetime('now') ORDER BY id DESC LIMIT 1",
  ).get(email, purpose, sha256(`${purpose}:${email}:${token}`)) as any
  if (!row) throw createError({ statusCode: 400, message: '验证码/链接无效或已过期' })
  useDb().prepare("UPDATE auth_tokens SET used_at = datetime('now') WHERE id = ?").run(row.id)
  return row
}

export function verifyEmailToken(body: any) {
  ensureIdentitySchema()
  const email = normalizeEmail(body?.email)
  consumeAuthToken(email, 'verify_email', String(body?.token ?? ''))
  useDb().prepare("UPDATE users SET email_verified_at = datetime('now') WHERE lower(email) = lower(?)").run(email)
  const user = findUserByEmail(email)
  if (user) claimLegacyEntitlements(user.id, email)
  return { ok: true, email_verified: true }
}

export function loginWithEmailCode(event: H3Event, body: any) {
  ensureIdentitySchema()
  const email = normalizeEmail(body?.email)
  rateLimit(`code-login:${clientIpHash(event)}:${email}`, 20, 15)
  consumeAuthToken(email, 'login_code', String(body?.code ?? '').trim())
  let user = findUserByEmail(email)
  if (!user) {
    if (!cfgFlag('identity.registration_enabled', true)) throw createError({ statusCode: 403, message: '注册暂未开放' })
    const r = useDb().prepare("INSERT INTO users(email, email_verified_at) VALUES(?, datetime('now'))").run(email)
    user = { id: Number(r.lastInsertRowid), email, display_name: '', email_verified_at: nowIso() }
    useDb().prepare('INSERT OR IGNORE INTO user_identities(user_id, provider, provider_subject) VALUES(?, ?, ?)')
      .run(user.id, 'email_code', email)
  } else if (!user.email_verified_at) {
    useDb().prepare("UPDATE users SET email_verified_at = datetime('now') WHERE id = ?").run(user.id)
    user.email_verified_at = nowIso()
  }
  if (user.status && user.status !== 'active') throw createError({ statusCode: 403, message: '账号已停用，请联系站长处理' })
  mergeGuestIntoUser(event, user.id)
  issueUserSession(event, user.id)
  claimLegacyEntitlements(user.id, email)
  return publicUser(findUserByEmail(email))
}

export function resetPassword(body: any) {
  ensureIdentitySchema()
  const email = normalizeEmail(body?.email)
  const password = String(body?.password ?? '')
  if (password.length < 8) throw createError({ statusCode: 400, message: '密码至少 8 位' })
  consumeAuthToken(email, 'password_reset', String(body?.token ?? ''))
  const user = findUserByEmail(email)
  if (!user) throw createError({ statusCode: 400, message: '链接无效或已过期' })
  useDb().prepare(
    `INSERT INTO user_identities(user_id, provider, provider_subject, credential_hash) VALUES(?, 'email_password', ?, ?)
     ON CONFLICT(provider, provider_subject) DO UPDATE SET credential_hash = excluded.credential_hash, updated_at = datetime('now')`,
  ).run(user.id, email, hashPassword(password))
  useDb().prepare("UPDATE user_sessions SET revoked_at = datetime('now') WHERE user_id = ?").run(user.id)
  auditIdentity('user', user.id, 'password_reset')
  return { ok: true }
}

export function hasUserEntitlement(userId: number, post: { id: number; collection_id: number | null }): boolean {
  ensureIdentitySchema()
  const now = new Date().toISOString().slice(0, 10)
  const hit = useDb().prepare(
    `SELECT id FROM entitlements WHERE user_id = ?
       AND (expires_at IS NULL OR expires_at >= ?)
       AND (post_id = ? OR (? IS NOT NULL AND collection_id = ?)) LIMIT 1`,
  ).get(userId, now, post.id, post.collection_id, post.collection_id)
  return !!hit
}
