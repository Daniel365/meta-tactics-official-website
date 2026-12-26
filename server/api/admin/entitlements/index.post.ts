import { str } from '../../../utils/validate'
import { ensurePaymentSchema, getOrder } from '../../../utils/payment'
import { auditIdentity, ensureIdentitySchema } from '../../../utils/identity'
import { sessionUsername } from '../../../utils/auth'

/** 管理员赠予/补开（不是手工支付）：必须填原因，写审计；支持 user_id 或历史 user_key。 */
export default defineEventHandler(async (event) => {
  requireAdmin(event)
  ensureIdentitySchema()
  const body = await readBody<Record<string, unknown>>(event)
  const db = useDb()
  const user_id = Number(body?.user_id) || null
  const user_key = str(body?.user_key ?? body?.userKey, '买家凭证', { max: 200 })
  const grant_reason = str(body?.grant_reason ?? body?.reason, '赠予原因', { required: true, max: 300 })
  const grant_source = ['admin_grant', 'promotion', 'compensation', 'migration'].includes(String(body?.grant_source))
    ? String(body?.grant_source) : 'admin_grant'
  if (!user_id && !user_key) throw createError({ statusCode: 400, message: '请选择用户或填写历史凭证' })
  let email = user_key
  if (user_id) {
    const user = db.prepare('SELECT email FROM users WHERE id = ?').get(user_id) as { email: string } | undefined
    if (!user) throw createError({ statusCode: 404, message: '用户不存在' })
    email = user.email
  }
  const collection_id = Number(body?.collection_id ?? body?.collectionId) || null
  const post_id = Number(body?.post_id ?? body?.postId) || null
  if (!collection_id && !post_id) throw createError({ statusCode: 400, message: '请选择合集或单篇' })
  if (collection_id && post_id) throw createError({ statusCode: 400, message: '合集与单篇只能选一个' })
  const expires_at = str(body?.expires_at ?? body?.expiresAt, '到期日', { max: 20 }) || null
  const dup = db.prepare(
    `SELECT id FROM entitlements WHERE ((? IS NOT NULL AND user_id = ?) OR (? IS NULL AND user_key = ?))
     AND ((collection_id IS NULL AND ? IS NULL) OR collection_id = ?)
     AND ((post_id IS NULL AND ? IS NULL) OR post_id = ?)`,
  ).get(user_id, user_id, user_id, email, collection_id, collection_id, post_id, post_id)
  if (dup) throw createError({ statusCode: 409, message: '该用户已开通此项' })
  const granted_by = sessionUsername(event) || 'admin'
  const r = db.prepare(
    'INSERT INTO entitlements(user_key, user_id, post_id, collection_id, expires_at, grant_source, grant_reason, granted_by) VALUES(?, ?, ?, ?, ?, ?, ?, ?)',
  ).run(email, user_id, post_id, collection_id, expires_at, grant_source, grant_reason, granted_by)
  const entitlement_id = Number(r.lastInsertRowid)
  const biz_order_no = str(body?.biz_order_no ?? body?.bizOrderNo, '订单号', { max: 64 })
  if (biz_order_no) {
    ensurePaymentSchema(db)
    const order = getOrder(biz_order_no, db)
    if (order && order.channel === 'manual' && order.status === 'pending' && order.user_key === email) {
      db.prepare(
        "UPDATE pay_orders SET status = 'paid', entitlement_id = ?, paid_at = datetime('now'), updated_at = datetime('now') WHERE biz_order_no = ?",
      ).run(entitlement_id, biz_order_no)
    }
  }
  auditIdentity('admin', granted_by, 'entitlement_granted', `user_id=${user_id ?? ''} source=${grant_source} reason=${grant_reason}`)
  return { id: entitlement_id, grant_source }
})
