import { checkoutCloseOrder, handleCheckout } from '../../../../../utils/payment-checkout'

/** 收银台 Close Order：显式取消才关单，关弹窗不调用（契约 §4.4）。 */
export default defineEventHandler(async (event) => {
  const bizOrderNo = getRouterParam(event, 'bizOrderNo') as string
  const body = await readBody(event).catch(() => ({}))
  return handleCheckout(event, () => checkoutCloseOrder(event, bizOrderNo, body))
})
