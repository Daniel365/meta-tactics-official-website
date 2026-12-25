import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
import type { H3Event } from 'h3'
import { cfgBool, cfgNumber, cfgString } from './config'
import { useDb } from './db'
import { generateTotpSecret, verifyTotp } from './totp'

/**
 * 后台鉴权：管理员账号（首次本机初始化 + TOTP 二次验证）+ 可选旧环境口令兜底。
 *
 * - 「已初始化」= 存在一个绑了 TOTP 的管理员。只有密码、没绑 TOTP 的账号算「待初始化」，
 *   登录会被拒（而不是放行）——否则「忘了绑 TOTP」就等于没有二次验证；
 * - 未初始化时，仅本机回环请求可走 /api/admin/setup 完成「设密码 → 绑 TOTP → 动态码确认」；
 * - 初始化完成后 setup 永久锁定（409），远程请求始终 403；
 * - 密码只存 scrypt 哈希；TOTP 密钥只存库、不回显；
 *   会话 cookie 为带过期时间的 HMAC 签名，签名密钥由「密码哈希 + TOTP 密钥」派生——
 *   改密码或重绑 TOTP 会让所有旧会话立刻失效；
 * - 若运维显式设置 ADMIN_TOKEN / NUXT_ADMIN_TOKEN，旧口令登录仍可用作应急通道，
 *   未设置时不存在任何默认口令；通道开关在配置中心（auth.emergency_token_enabled）热生效，
 *   口令本体是引导项、只在 .env。会话有效期 / Cookie Secure 策略同样走配置中心。
 */
const COOKIE = 'official_admin_sid'
/** 旧 cookie 名：仅用于存量会话迁移（验签通过才认），新会话一律写新名。 */
const LEGACY_COOKIE = 'wiki_admin'
const TOKEN_USERNAME = '__env_token__'
/** 验证器里显示的签发方名字 */
export const TOTP_ISSUER = '元弈 · 元弈共创'

function sessionTtlSeconds(): number {
  return cfgNumber('auth.session_ttl_days') * 60 * 60 * 24
}

type AdminRow = { id: number; username: string; email: string | null; password_hash: string; totp_secret: string | null }

function ensureAdminTable() {
  useDb().exec(`CREATE TABLE IF NOT EXISTS admin_users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    totp_secret TEXT,
    email TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now'))
  )`)
  // 老库补列：CREATE TABLE IF NOT EXISTS 不会给已存在的表加字段
  const cols = useDb().prepare('PRAGMA table_info(admin_users)').all() as { name: string }[]
  if (!cols.some((c) => c.name === 'totp_secret')) {
    useDb().exec('ALTER TABLE admin_users ADD COLUMN totp_secret TEXT')
  }
  if (!cols.some((c) => c.name === 'email')) {
    useDb().exec('ALTER TABLE admin_users ADD COLUMN email TEXT')
  }
}

function rawEnvToken(): string {
  return process.env.ADMIN_TOKEN || process.env.NUXT_ADMIN_TOKEN || ''
}

/** 应急口令：本体在 .env（引导项），开关在配置中心；关掉后登录与已签发应急会话立即失效。 */
function envToken(): string {
  return cfgBool('auth.emergency_token_enabled') ? rawEnvToken() : ''
}

/**
 * 已初始化 = 至少一个绑好 TOTP 的管理员。
 * 只有密码没绑 TOTP 的账号算「待初始化」，否则「忘了绑」= 没有二次验证。
 */
export function isInitialized(): boolean {
  ensureAdminTable()
  const row = useDb()
    .prepare("SELECT COUNT(*) AS n FROM admin_users WHERE totp_secret IS NOT NULL AND totp_secret <> ''")
    .get() as { n: number }
  return row.n > 0
}

/** 库里有没有管理员（不论绑没绑 TOTP） */
export function hasAnyAdmin(): boolean {
  ensureAdminTable()
  const row = useDb().prepare('SELECT COUNT(*) AS n FROM admin_users').get() as { n: number }
  return row.n > 0
}

/**
 * 本机判定。
 *
 * Nuxt 4 的 Node 适配器（srvx）在 h3 的 node.req 上拿不到 TCP 对端（socket.remoteAddress 为 null），
 * 对端地址只剩 x-forwarded-for，所以不能像以前那样「只信 socket」。用 getRequestIP 的 xff 模式：
 * 只有「直接连上来的对端本身是回环」时才会采信 xff 第一跳（srvx 的 trustProxy='loopback'），
 * 外部机器直连时第一跳就是它自己的公网地址，伪造 XFF 也拿不到回环身份。
 */
export function isLocalRequest(event: H3Event): boolean {
  const addr = getRequestIP(event, { xForwardedFor: true }) || event.node?.req?.socket?.remoteAddress || ''
  const ip = addr.replace(/^::ffff:/, '')
  return ip === '::1' || ip === 'localhost' || /^127\.\d+\.\d+\.\d+$/.test(ip)
}

export function setupState(event: H3Event) {
  const initialized = isInitialized()
  const local = isLocalRequest(event)
  // local 只作为提示：能不能真的建账号，由 POST /api/admin/setup 再判一次（未初始化 + 本机）
  return { initialized, local, canSetup: !initialized }
}

export function hashPassword(password: string): string {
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
    .prepare('SELECT id, username, email, password_hash, totp_secret FROM admin_users WHERE username = ?')
    .get(username) as AdminRow | undefined
}

/** 按邮箱查管理员（找回密码用）。邮箱不唯一，但本站只有一个管理员，取第一个即可。 */
export function findAdminByEmail(email: string): AdminRow | undefined {
  ensureAdminTable()
  return useDb()
    .prepare('SELECT id, username, email, password_hash, totp_secret FROM admin_users WHERE lower(email) = lower(?)')
    .get(email.trim()) as AdminRow | undefined
}

/**
 * 登录用：账号或邮箱号都能查到人。
 *
 * 先按账号精确匹配（大小写敏感，和初始化时的规则一致），没命中再按邮箱号匹配（不分大小写，
 * 邮箱本来就不区分大小写）。顺序固定，所以「某人的账号恰好等于另一个人的邮箱」时结果也是确定的。
 */
export function findAdminByLogin(login: string): AdminRow | undefined {
  const key = login.trim()
  if (!key) return undefined
  return findAdmin(key) ?? findAdminByEmail(key)
}

/** 管理员有没有配邮箱（决定「忘记密码」入口要不要出现） */
export function adminEmailOf(username: string): string | null {
  const a = findAdmin(username)
  return a?.email ? a.email : null
}

/**
 * 写入新密码 + 新 TOTP 密钥。入参 passwordHash 必须是**已经哈希过**的字符串
 * （重置流程在 begin 阶段就哈希了，避免明文在内存里多活一会儿）。
 *
 * 副作用：旧会话全部失效——签名密钥由「密码哈希 + TOTP 密钥」派生，两者都变了。
 */
export function applyNewCredentials(username: string, passwordHash: string, totpSecret: string): void {
  ensureAdminTable()
  useDb()
    .prepare("UPDATE admin_users SET password_hash = ?, totp_secret = ?, updated_at = datetime('now') WHERE username = ?")
    .run(passwordHash, totpSecret, username)
}

/**
 * 创建首个管理员（密码 + TOTP 密钥）。调用方须先校验本机来源与动态码；
 * 此处再以事务复核未初始化，避免并发请求抢注第二个账号。
 */
export function createInitialAdmin(username: string, passwordHash: string, totpSecret: string, email: string): string {
  ensureAdminTable()
  const db = useDb()
  db.exec('BEGIN IMMEDIATE')
  try {
    if (isInitialized()) throw createError({ statusCode: 409, message: '管理员已初始化，初始化入口已锁定' })
    // 只保留一个管理员：库里若还躺着未绑 TOTP 的旧账号，先清掉再建，避免两份凭据同时有效
    db.prepare('DELETE FROM admin_users').run()
    db.prepare('INSERT INTO admin_users(username, password_hash, totp_secret, email) VALUES(?, ?, ?, ?)').run(
      username,
      passwordHash,
      totpSecret,
      email || null,
    )
    db.exec('COMMIT')
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
  return username
}

/**
 * 校验账号（或邮箱号）+ 密码 + 动态码。三个条件全过才返回**规范用户名**。
 * 未绑 TOTP 的账号在这里返回 'needs_totp'，让登录接口给出明确的引导文案，
 * 而不是笼统的「账号或密码不正确」。
 *
 * 第一个参数同时接受用户名和邮箱号；返回的始终是库里的用户名，
 * 因为会话 cookie 是按用户名签名的，用邮箱登录不能把邮箱写进签名。
 */
export type CredentialResult = { ok: true; username: string } | { ok: false; reason: 'invalid' | 'needs_totp' }

export function verifyAdminCredentials(username: unknown, password: unknown, totp: unknown): CredentialResult {
  const fail = { ok: false as const, reason: 'invalid' as const }
  if (typeof username !== 'string' || typeof password !== 'string' || !username || !password) return fail
  const admin = findAdminByLogin(username)
  if (!admin) {
    // 用户不存在时也跑一次哈希，抹平响应时序差异。
    verifyPassword(password, hashPassword('timing-equalizer'))
    return fail
  }
  if (!verifyPassword(password, admin.password_hash)) return fail
  // 先验密码再查 TOTP 状态：顺序反过来的话，「这个账号存在但没绑 TOTP」会被未登录的人探出来
  if (!admin.totp_secret) return { ok: false, reason: 'needs_totp' }
  if (typeof totp !== 'string' || !verifyTotp(admin.totp_secret, totp)) return fail
  return { ok: true, username: admin.username }
}

export function checkToken(input: unknown): boolean {
  const token = envToken()
  if (!token || typeof input !== 'string' || !input) return false
  const a = Buffer.from(input)
  const b = Buffer.from(token)
  return a.length === b.length && timingSafeEqual(a, b)
}

function sessionSecret(username: string): string | null {
  const explicit = process.env.ADMIN_SESSION_SECRET || rawEnvToken()
  if (explicit) return explicit
  if (username === TOKEN_USERNAME) return null
  // 未配会话密钥时，用「密码哈希 + TOTP 密钥」一起派生：改密或重绑 TOTP 都会让旧会话失效，
  // 且没有任何硬编码默认密钥。
  const admin = findAdmin(username)
  if (!admin?.totp_secret) return null
  return createHash('sha256').update(`${admin.password_hash}|${admin.totp_secret}`).digest('hex')
}

function signSession(username: string): string | null {
  const secret = sessionSecret(username)
  if (!secret) return null
  const exp = Math.floor(Date.now() / 1000) + sessionTtlSeconds()
  const payload = `v2.${Buffer.from(username).toString('base64url')}.${exp}`
  const sig = createHmac('sha256', secret).update(payload).digest('base64url')
  return `${payload}.${sig}`
}

/**
 * 校验会话 cookie 的原始值（HMAC + 过期 + 管理员存在性）。
 * HTTP 守卫（sessionUsername）与 Socket.IO 握手（sessionUsernameFromCookieHeader）
 * 共用这一份校验——握手不许比 HTTP 弱，也不许有第二份拷贝。
 */
function verifySessionValue(value: string | undefined | null): { username: string; exp: number } | null {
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
  return a.length === b.length && timingSafeEqual(a, b) ? { username, exp } : null
}

/**
 * 当前会话用户名；顺带做两件事（都在响应上写 cookie，调用方无感）：
 * - 存量迁移：只有旧名 wiki_admin 且验签通过时，换发新名 official_admin_sid 并删旧名；
 *   旧名验签不过（伪造/已失效）不认、也不清除。
 * - 滑动续期：剩余有效期不足一半且仍在活跃使用时重签，挂着页面不会到点突然掉线。
 */
export function sessionUsername(event: H3Event): string | null {
  const current = verifySessionValue(getCookie(event, COOKIE))
  if (current) {
    const remaining = current.exp - Math.floor(Date.now() / 1000)
    if (remaining < sessionTtlSeconds() / 2) {
      try {
        setAdminCookie(event, current.username)
      } catch {
        /* 续期失败不影响本次鉴权结果，下次请求再试 */
      }
    }
    return current.username
  }
  const legacy = verifySessionValue(getCookie(event, LEGACY_COOKIE))
  if (!legacy) return null
  try {
    setAdminCookie(event, legacy.username)
  } catch {
    /* 迁移写 cookie 失败时本次仍按已登录处理，下次请求重试迁移 */
  }
  return legacy.username
}

/**
 * Socket.IO 握手版：从原始 Cookie 请求头里取 official_admin_sid（存量旧名 wiki_admin 验签通过也认，
 * 与 HTTP 迁移口径一致；握手阶段不写 cookie，迁移由下一次 HTTP 请求完成），走与 HTTP 完全相同的校验。
 * 无 cookie / 签名不对 / 已过期 / 管理员不存在，一律 null（调用方拒绝握手，不降级 guest）。
 */
export function sessionUsernameFromCookieHeader(cookieHeader: string | undefined | null): string | null {
  if (!cookieHeader) return null
  const jar = new Map<string, string>()
  for (const part of cookieHeader.split(';')) {
    const eq = part.indexOf('=')
    if (eq <= 0) continue
    const name = part.slice(0, eq).trim()
    if (name !== COOKIE && name !== LEGACY_COOKIE) continue
    let value = part.slice(eq + 1).trim()
    try {
      value = decodeURIComponent(value)
    } catch {
      /* 原样校验，解码失败多半是伪造值，HMAC 会挡下 */
    }
    if (!jar.has(name)) jar.set(name, value)
  }
  return verifySessionValue(jar.get(COOKIE))?.username ?? verifySessionValue(jar.get(LEGACY_COOKIE))?.username ?? null
}

export function isAdmin(event: H3Event): boolean {
  return sessionUsername(event) !== null
}

export function setAdminCookie(event: H3Event, username: string) {
  const value = signSession(username)
  if (!value) throw createError({ statusCode: 500, message: '会话签发失败，请检查管理员配置' })
  const securePolicy = cfgString('auth.cookie_secure')
  setCookie(event, COOKIE, value, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: sessionTtlSeconds(),
    secure: securePolicy === 'always' || (securePolicy === 'auto' && process.env.NODE_ENV === 'production'),
  })
  // 新名已生效，旧名存量一并清掉，避免登出后被旧名迁移复活
  deleteCookie(event, LEGACY_COOKIE, { path: '/' })
}

export function setTokenAdminCookie(event: H3Event) {
  setAdminCookie(event, TOKEN_USERNAME)
}

export function clearAdminCookie(event: H3Event) {
  deleteCookie(event, COOKIE, { path: '/' })
  // 旧名只有验签通过（确属本站会话）才清；不属于本站的值不动
  if (verifySessionValue(getCookie(event, LEGACY_COOKIE))) {
    deleteCookie(event, LEGACY_COOKIE, { path: '/' })
  }
}

export function requireAdmin(event: H3Event) {
  if (!isAdmin(event)) throw createError({ statusCode: 401, message: '未登录或登录已过期' })
}
