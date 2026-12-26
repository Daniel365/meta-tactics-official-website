import { checkoutQuote, handleCheckout } from '../../../utils/payment-checkout'

/** 收银台 Quote：只报价、不建业务订单（契约 1.2 §4.1）。 */
export default defineEventHandler(async (event) => {
  const body = await readBody(event).catch(() => ({}))
  return handleCheckout(event, () => checkoutQuote(event, body))
})
