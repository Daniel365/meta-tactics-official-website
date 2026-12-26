import { applyPaymentEvent, paymentEventFromPayload, verifyEventSignature, PAY_SIGNATURE_HEADER, PAY_TIMESTAMP_HEADER } from '../../utils/payment'
import { cfgString } from '../../utils/config'

/**
 * 支付事件入口（章程 v5 §7 POST /api/paid/payment-events）。
 * 先对原始字节验签（X-Meta-Pay-Signature/Timestamp），再核金额幂等履约；
 * 未配置事件密钥直接 503，绝不无验签履约。非 200 时投递方退避重试。
 */
export default defineEventHandler(async (event) => {
  if (!cfgString('payment_event_secret').trim())
    throw createError({ statusCode: 503, message: '支付事件密钥未配置，拒绝履约' })
  const raw = (await readRawBody(event, 'utf8')) ?? ''
  const headers = event.node.req.headers
  const signature = String(headers[PAY_SIGNATURE_HEADER] ?? '')
  const timestamp = String(headers[PAY_TIMESTAMP_HEADER] ?? '')
  if (!verifyEventSignature(raw, timestamp, signature))
    throw createError({ statusCode: 401, message: '事件验签失败' })
  let payload: any
  try { payload = JSON.parse(raw) } catch { throw createError({ statusCode: 400, message: '事件不是合法 JSON' }) }
  return applyPaymentEvent(paymentEventFromPayload(payload))
})
