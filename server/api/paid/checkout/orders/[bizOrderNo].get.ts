import { checkoutGetOrder, handleCheckout } from '../../../../utils/payment-checkout'

/** 收银台 Get Order：查单与恢复，只允许订单所属用户（契约 §4.3）。 */
export default defineEventHandler(async (event) => {
  const bizOrderNo = getRouterParam(event, 'bizOrderNo') as string
  return handleCheckout(event, () => checkoutGetOrder(event, bizOrderNo))
})
