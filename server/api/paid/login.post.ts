import { useDb } from '../../utils/db'
import { issueBuyerCookie } from '../../utils/buyer'
import { str } from '../../utils/validate'

/**
 * 买家凭证登录：手工开通后，买家输入 user_key（邮箱 / 微信 openid）换取签名 cookie。
 * 只校验该 key 在 entitlements 里存在，不校验密码——凭证本身就是管理员线下发给他的。
 */
export default defineEventHandler(async (event) => {
  const body = await readBody<Record<string, unknown>>(event)
  const key = str(body?.userKey, '凭证', { required: true, max: 200 })
  const row = useDb().prepare('SELECT id FROM entitlements WHERE user_key = ? LIMIT 1').get(key)
  if (!row) throw createError({ statusCode: 403, message: '该凭证没有已购内容' })
  issueBuyerCookie(event, key)
  return { ok: true, userKey: key }
})
