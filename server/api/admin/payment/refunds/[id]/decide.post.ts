import { decideRefund } from '../../../../../utils/payment'
import { intParam } from '../../../../../utils/validate'

/** 退款审核：approve/reject。手工单 approve 即回收权益，渠道单等 refunded 事件。 */
export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const id = intParam(event, 'id')
  const body = await readBody<Record<string, unknown>>(event)
  if (typeof body?.approve !== 'boolean')
    throw createError({ statusCode: 400, message: 'approve 必须是布尔值' })
  return decideRefund(id, body.approve, sessionUsername(event) ?? 'admin', String(body?.note ?? ''))
})
