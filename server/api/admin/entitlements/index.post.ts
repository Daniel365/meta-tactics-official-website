import { str } from '../../../utils/validate'
import { ensurePaymentSchema, getOrder } from '../../../utils/payment'

/** 手工开通：user_key + （合集 或 单篇）+ 可选到期日 */
export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const body = await readBody<Record<string, unknown>>(event)
  const db = useDb()
  const userKey = str(body?.userKey, '买家凭证', { required: true, max: 200 })
  const collectionId = Number(body?.collectionId) || null
  const postId = Number(body?.postId) || null
  if (!collectionId && !postId) throw createError({ statusCode: 400, message: '请选择合集或单篇' })
  if (collectionId && postId) throw createError({ statusCode: 400, message: '合集与单篇只能选一个' })
  if (collectionId && !db.prepare('SELECT id FROM collections WHERE id = ?').get(collectionId))
    throw createError({ statusCode: 404, message: '合集不存在' })
  if (postId && !db.prepare('SELECT id FROM posts WHERE id = ?').get(postId))
    throw createError({ statusCode: 404, message: '文章不存在' })

  const expiresAt = str(body?.expiresAt, '到期日', { max: 20 }) || null
  const dup = db
    .prepare(
      `SELECT id FROM entitlements WHERE user_key = ? AND
       ((collection_id IS NULL AND ? IS NULL) OR collection_id = ?) AND
       ((post_id IS NULL AND ? IS NULL) OR post_id = ?)`,
    )
    .get(userKey, collectionId, collectionId, postId, postId)
  if (dup) throw createError({ statusCode: 409, message: '该凭证已开通此项' })

  const r = db
    .prepare('INSERT INTO entitlements(user_key, post_id, collection_id, expires_at) VALUES(?, ?, ?, ?)')
    .run(userKey, postId, collectionId, expiresAt)
  const entitlementId = Number(r.lastInsertRowid)
  // PAY2：带 bizOrderNo 的手工开通同时把手工单置 paid 并绑定 entitlement，退款回收才有据可依
  const bizOrderNo = str(body?.bizOrderNo, '订单号', { max: 64 })
  if (bizOrderNo) {
    ensurePaymentSchema(db)
    const order = getOrder(bizOrderNo, db)
    if (order && order.channel === 'manual' && order.status === 'pending' && order.user_key === userKey) {
      db.prepare(
        "UPDATE pay_orders SET status = 'paid', entitlement_id = ?, paid_at = datetime('now'), updated_at = datetime('now') WHERE biz_order_no = ?",
      ).run(entitlementId, bizOrderNo)
    }
  }
  return { id: entitlementId }
})
