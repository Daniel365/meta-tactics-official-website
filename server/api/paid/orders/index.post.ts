import { createOrder, publicOrder, type PayChannel } from '../../../utils/payment'
import { buyerKey, issueBuyerCookie } from '../../../utils/buyer'

/**
 * 建业务订单（POST /api/paid/orders）。
 * 服务端核价 + 商品快照锁定；前端金额不采信。
 * 真实渠道 available 时真下单并回支付参数（微信 codeUrl 二维码 / 支付宝 redirectUrl），
 * 未开通 409 不假下单；manual 单为个人收款码待确认单。
 * 幂等重放且已 paid 时顺带发买家 cookie，前端可直接解锁。
 */
export default defineEventHandler(async (event) => {
  const body = await readBody<Record<string, unknown>>(event)
  const userKey = buyerKey(event) || String(body?.userKey ?? '').trim()
  const { order, replayed, payment } = await createOrder({
    userKey,
    channel: String(body?.channel ?? 'manual') as PayChannel,
    collectionId: body?.collectionId ? Number(body.collectionId) : null,
    postId: body?.postId ? Number(body.postId) : null,
    idempotencyKey: body?.idempotencyKey ? String(body.idempotencyKey) : undefined,
    attempt: body?.attempt ? Number(body.attempt) : undefined,
    returnPath: body?.returnPath ? String(body.returnPath) : undefined,
  })
  if (order.status === 'paid') issueBuyerCookie(event, order.user_key)
  return { ...publicOrder(order), replayed, payment }
})
