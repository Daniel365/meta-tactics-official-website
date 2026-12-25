import { handleAlipayNotify } from '../../../utils/payment'

/**
 * 支付宝异步通知（POST /api/paid/notify/alipay）。
 * 配置中心 payment.alipay.notify_url 填公网可达的这个地址。
 * RSA2 验签 + 核 app_id/金额后履约；成功回纯文本 success，
 * 失败回 failure 让支付宝退避重试。同步 return_url 跳转不作履约依据。
 */
export default defineEventHandler(async (event) => {
  const raw = (await readRawBody(event, 'utf8')) ?? ''
  setHeader(event, 'content-type', 'text/plain; charset=utf-8')
  try {
    handleAlipayNotify(Object.fromEntries(new URLSearchParams(raw)))
    return 'success'
  } catch (e: any) {
    setResponseStatus(event, Number(e?.statusCode) || 500)
    return 'failure'
  }
})
