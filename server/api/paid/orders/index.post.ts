import { createOrder, publicOrder, type PayChannel } from '../../../utils/payment'
import { requireUser } from '../../../utils/identity'

/** 建单：购买前必须登录，订单归 user_id；请求下划线优先、驼峰双读一版；手工渠道已删除。 */
export default defineEventHandler(async (event) => {
  const user = requireUser(event)
  const body = await readBody<Record<string, unknown>>(event)
  const channel = String(body?.channel ?? '').trim().toLowerCase()
  if (!channel || channel === 'manual') {
    throw createError({ statusCode: 409, message: '支付尚未开通或渠道无效，暂时不能下单' })
  }
  const { order, replayed, payment } = await createOrder({
    userKey: user.email,
    userId: user.id,
    channel: channel as PayChannel,
    collectionId: Number(body?.collection_id ?? body?.collection_id) || null,
    postId: Number(body?.post_id ?? body?.post_id) || null,
    intentType: String(body?.intent_type ?? ''),
    entrySource: String(body?.entry_source ?? ''),
    idempotencyKey: String(body?.idempotency_key ?? body?.idempotencyKey ?? '') || undefined,
    attempt: Number(body?.attempt) || undefined,
    returnPath: String(body?.return_path ?? body?.returnPath ?? '') || undefined,
  })
  return { ...publicOrder(order), replayed, payment }
})
