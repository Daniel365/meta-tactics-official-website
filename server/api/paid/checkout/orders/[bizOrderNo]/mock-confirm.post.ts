import { checkoutMockConfirm, handleCheckout } from '../../../../../utils/payment-checkout'

/** 模拟支付第二阶段（适配器内部）：非生产 + 开关开才可用，生产强制关。 */
export default defineEventHandler(async (event) => {
  const bizOrderNo = getRouterParam(event, 'bizOrderNo') as string
  const body = await readBody(event).catch(() => ({}))
  return handleCheckout(event, () => checkoutMockConfirm(event, bizOrderNo, body))
})
