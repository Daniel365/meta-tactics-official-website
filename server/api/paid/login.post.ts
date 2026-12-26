import { createHash } from 'node:crypto'
import { useDb } from '../../utils/db'
import { issueBuyerCookie } from '../../utils/buyer'
import { str } from '../../utils/validate'
import { auditIdentity, clientIpHash, ensureIdentitySchema, rateLimit } from '../../utils/identity'

/**
 * 旧买家凭证登录（过渡）：仅未认领、未过期的历史权益可用。
 * 限流防枚举；权益被注册账号认领（user_id 回填）后旧凭证即失效。
 */
export default defineEventHandler(async (event) => {
  const body = await readBody<Record<string, unknown>>(event)
  const key = str(body?.user_key, '凭证', { required: true, max: 200 })
  ensureIdentitySchema()
  const keyHash = createHash('sha256').update(key.toLowerCase()).digest('hex').slice(0, 32)
  rateLimit(`paid-login:${clientIpHash(event)}:${keyHash}`, 10, 15)
  rateLimit(`paid-login-ip:${clientIpHash(event)}`, 30, 15)
  const row = useDb().prepare(
    `SELECT id FROM entitlements
     WHERE lower(user_key) = lower(?) AND user_id IS NULL
       AND (expires_at IS NULL OR expires_at >= datetime('now'))
     LIMIT 1`,
  ).get(key)
  if (!row) {
    auditIdentity('guest', '', 'paid_login_failed', `key_hash=${keyHash}`)
    throw createError({ statusCode: 403, message: '该凭证没有可用的已购内容，请登录账号查看' })
  }
  auditIdentity('guest', '', 'paid_login_succeeded', `key_hash=${keyHash}`)
  issueBuyerCookie(event, key)
  return { ok: true, user_key: key }
})
