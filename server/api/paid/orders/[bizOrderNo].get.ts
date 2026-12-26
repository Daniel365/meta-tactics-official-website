import { getOrder, publicOrder, syncOrderFromChannel } from '../../../utils/payment'
import { buyerKey, issueBuyerCookie } from '../../../utils/buyer'
import { currentUser } from '../../../utils/identity'

export default defineEventHandler(async (event) => {
  const bizOrderNo = getRouterParam(event, 'bizOrderNo') as string
  const order = getOrder(bizOrderNo) as any
  if (!order) throw createError({ statusCode: 404, message: '订单不存在' })
  const user = currentUser(event)
  const key = buyerKey(event)
  const q = getQuery(event)
  const owner = Boolean(
    (user && order.user_id === user.id) ||
    (key && key === order.user_key) ||
    (String(q.user_key ?? q.user_key ?? '') && String(q.user_key ?? q.user_key) === order.user_key),
  )
  if (!owner) throw createError({ statusCode: 403, message: '无权查看该订单' })
  let channel_sync_error: string | null = null
  if (order.status === 'pending') {
    try { await syncOrderFromChannel(order) } catch (e: any) { channel_sync_error = String(e?.message ?? e).slice(0, 200) }
  }
  const fresh = getOrder(bizOrderNo) as any
  if (fresh.status === 'paid' && !user) issueBuyerCookie(event, fresh.user_key)
  return { ...publicOrder(fresh), channel_sync_error }
})
