import { createOrder, publicOrder, type PayChannel } from '../../../utils/payment'
import { requireUser } from '../../../utils/identity'

/**
 * 旧建单入口兼容一版：购买前必须登录、订单归 user_id；手工已删除；
 * 前端自报 entry_source 一律忽略（记 unknown），新入口走 /api/paid/checkout。
 */
export default defineEventHandler(async (event) => {
  const user = requireUser(event)
  const body = await readBody<Record<string, unknown>>(event)
  const channel = String(body?.channel ?? '').trim().toLowerCase()
  if (!channel || channel === 'manual') {
    throw createError({ statusCode: 422, message: '支付尚未开通或渠道无效，暂时不能下单' })
  }
  const { order, replayed, payment } = await createOrder({
    userKey: `user:${user.id}`,
    userId: user.id,
    channel: channel as PayChannel,
    collectionId: Number(body?.collection_id) || null,
    postId: Number(body?.post_id) || null,
    intentType: String(body?.intent_type ?? ''),
    entrySource: 'unknown',
    idempotencyKey: String(body?.idempotency_key ?? '') || undefined,
    attempt: Number(body?.attempt) || undefined,
    returnPath: String(body?.return_path ?? '') || undefined,
  })
  return { ...publicOrder(order), replayed, payment }
})
