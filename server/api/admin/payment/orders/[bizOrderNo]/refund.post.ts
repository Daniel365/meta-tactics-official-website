import { requestRefund } from '../../../../../utils/payment'

/** 后台发起退款申请（业务审核前置）；执行原路退款归支付内核/中心。 */
export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const bizOrderNo = getRouterParam(event, 'bizOrderNo') as string
  const body = await readBody<Record<string, unknown>>(event)
  return requestRefund(bizOrderNo, String(body?.reason ?? ''), sessionUsername(event) ?? 'admin')
})
