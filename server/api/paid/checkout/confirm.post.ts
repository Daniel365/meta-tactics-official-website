import { checkoutConfirm, handleCheckout } from '../../../utils/payment-checkout'

/** 收银台 Confirm：确认建业务订单 + 支付单；继续支付不新建订单（契约 §4.2）。 */
export default defineEventHandler(async (event) => {
  const body = await readBody(event).catch(() => ({}))
  return handleCheckout(event, () => checkoutConfirm(event, body))
})
