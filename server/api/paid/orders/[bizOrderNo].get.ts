import { getOrder, publicOrder } from '../../../utils/payment'
import { buyerKey } from '../../../utils/buyer'

/** 订单状态轮询。只回状态与快照，不作履约依据（履约只认验签事件）。 */
export default defineEventHandler((event) => {
  const bizOrderNo = getRouterParam(event, 'bizOrderNo') as string
  const order = getOrder(bizOrderNo)
  if (!order) throw createError({ statusCode: 404, message: '订单不存在' })
  const key = buyerKey(event)
  const q = getQuery(event)
  if (key !== order.user_key && String(q.userKey ?? '') !== order.user_key)
    throw createError({ statusCode: 403, message: '无权查看该订单' })
  return publicOrder(order)
})
