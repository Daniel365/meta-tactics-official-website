import { createOrder, publicOrder, type PayChannel } from '../../../utils/payment'
import { buyerKey } from '../../../utils/buyer'

/**
 * 建业务订单（章程 v5 §7 POST /api/paid/orders）。
 * 服务端核价 + 商品快照锁定；前端金额不采信。真实渠道未开通 409 不假下单，
 * manual 单为个人收款码待确认单，管理员手工开通后履约。
 */
export default defineEventHandler(async (event) => {
  const body = await readBody<Record<string, unknown>>(event)
  const userKey = buyerKey(event) || String(body?.userKey ?? '').trim()
  const { order, replayed } = createOrder({
    userKey,
    channel: String(body?.channel ?? 'manual') as PayChannel,
    collectionId: body?.collectionId ? Number(body.collectionId) : null,
    postId: body?.postId ? Number(body.postId) : null,
    idempotencyKey: body?.idempotencyKey ? String(body.idempotencyKey) : undefined,
    attempt: body?.attempt ? Number(body.attempt) : undefined,
  })
  return { ...publicOrder(order), replayed }
})
