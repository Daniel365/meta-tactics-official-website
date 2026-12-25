import { getOrder, publicOrder, syncOrderFromChannel } from '../../../utils/payment'
import { buyerKey, issueBuyerCookie } from '../../../utils/buyer'

/**
 * 订单状态轮询（GET /api/paid/orders/:bizOrderNo?userKey=）。
 * pending 的真实渠道单会主动向渠道查单同步（回调兜底，服务端节流），
 * 履约仍只认验签回调/查单的渠道结果；paid 后发买家 cookie，前端刷新即解锁。
 * 查单失败不让轮询整体失败：回本地状态 + channelSyncError 明示，前端继续轮询。
 */
export default defineEventHandler(async (event) => {
  const bizOrderNo = getRouterParam(event, 'bizOrderNo') as string
  let order = getOrder(bizOrderNo)
  if (!order) throw createError({ statusCode: 404, message: '订单不存在' })
  const key = buyerKey(event)
  const q = getQuery(event)
  if (key !== order.user_key && String(q.userKey ?? '') !== order.user_key)
    throw createError({ statusCode: 403, message: '无权查看该订单' })
  let channelSyncError: string | null = null
  if (order.status === 'pending' && (order.channel === 'wechat' || order.channel === 'alipay')) {
    try {
      order = await syncOrderFromChannel(order)
    } catch (e: any) {
      channelSyncError = String(e?.message ?? e).slice(0, 300)
    }
  }
  if (order.status === 'paid') issueBuyerCookie(event, order.user_key)
  return { ...publicOrder(order), channelSyncError }
})
