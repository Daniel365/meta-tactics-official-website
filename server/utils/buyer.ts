import { createHmac, timingSafeEqual } from 'node:crypto'
import type { H3Event } from 'h3'
import { useDb } from './db'

/**
 * 买家鉴权：付费内容的「你是谁」。
 *
 * - 本期不接支付 SDK：管理员在后台手工开通 entitlements，买家凭 user_key 进入。
 * - user_key 存在签名 cookie 里（HMAC，密钥来自管理员密码哈希派生，与后台会话同源思路），
 *   服务端据此查 entitlements，前端拿不到别人的凭证，也改不了自己的。
 * - 未登录时 /api/paid/:slug 只回 401，正文与媒体源一字节都不下发。
 */
const COOKIE = 'wiki_buyer'
const TTL_DAYS = 30

function secret(): string {
  const db = useDb()
  const row = db.prepare('SELECT password_hash, totp_secret FROM admin_users ORDER BY id LIMIT 1').get() as
    | { password_hash: string; totp_secret: string | null }
    | undefined
  const base = process.env.BUYER_SECRET || 'meta-tactics-buyer'
  return base + '|' + (row ? row.password_hash.slice(0, 32) + (row.totp_secret ?? '') : 'uninitialized')
}

function sign(payload: string): string {
  return createHmac('sha256', secret()).update(payload).digest('base64url')
}

/**
 * user_key 用 base64url 编码后进 cookie。
 * 不能用 encodeURIComponent：`@` → `%40`，而 cookie 传输层会把 `%` 再转成 `%25`，
 * 读回来就变成 `test%40demo.local`，永远对不上 entitlements。base64url 只含 [A-Za-z0-9_-]，
 * 全程无二次编码风险。
 */
export function issueBuyerCookie(event: H3Event, userKey: string) {
  const exp = Date.now() + TTL_DAYS * 86400_000
  const payload = `${Buffer.from(userKey, 'utf8').toString('base64url')}.${exp}`
  const value = `${payload}.${sign(payload)}`
  setCookie(event, COOKIE, value, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    secure: process.env.NODE_ENV === 'production',
    maxAge: TTL_DAYS * 86400,
  })
  return value
}

export function clearBuyerCookie(event: H3Event) {
  deleteCookie(event, COOKIE, { path: '/' })
}

/** 读当前买家身份；签名不对 / 过期 / 缺失 → null */
export function buyerKey(event: H3Event): string | null {
  const raw = getCookie(event, COOKIE)
  if (!raw) return null
  const idx = raw.lastIndexOf('.')
  if (idx <= 0) return null
  const payload = raw.slice(0, idx)
  const mac = raw.slice(idx + 1)
  const expect = sign(payload)
  const a = Buffer.from(mac)
  const b = Buffer.from(expect)
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null
  const [encKey, exp] = payload.split('.')
  if (!exp || Number(exp) < Date.now()) return null
  try {
    return Buffer.from(encKey, 'base64url').toString('utf8')
  } catch {
    return null
  }
}

export function requireBuyer(event: H3Event): string {
  const key = buyerKey(event)
  if (!key) throw createError({ statusCode: 401, message: '请先输入购买凭证' })
  return key
}
