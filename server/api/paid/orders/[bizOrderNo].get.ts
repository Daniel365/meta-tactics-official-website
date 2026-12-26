import { checkoutGetOrder, handleCheckout } from '../../../utils/payment-checkout'

/** 旧查单入口兼容：只认登录用户归属，无凭证邮箱；新入口走 checkout/orders。 */
export default defineEventHandler(async (event) => {
  const bizOrderNo = getRouterParam(event, 'bizOrderNo') as string
  return handleCheckout(event, () => checkoutGetOrder(event, bizOrderNo))
})
