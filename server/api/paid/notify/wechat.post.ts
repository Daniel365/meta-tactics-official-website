import { handleWechatNotify } from '../../../utils/payment'

/**
 * 微信支付结果回调（POST /api/paid/notify/wechat）。
 * 配置中心 payment.wechat.notify_url 填公网 HTTPS 的这个地址。
 * 原始字节验签 + AES-GCM 解密 + 核金额后履约；成功回 {code:'SUCCESS'}，
 * 失败回非 2xx + {code:'FAIL'} 让微信退避重试。绝不无验签履约。
 */
export default defineEventHandler(async (event) => {
  const raw = (await readRawBody(event, 'utf8')) ?? ''
  try {
    handleWechatNotify(event.node.req.headers as Record<string, unknown>, raw)
    return { code: 'SUCCESS', message: '成功' }
  } catch (e: any) {
    setResponseStatus(event, Number(e?.statusCode) || 500)
    return { code: 'FAIL', message: String(e?.message ?? e).slice(0, 200) }
  }
})
