/**
 * 配置中心读取：分组配置项（值 / 来源 DB·env·默认 / 脱敏回显）+ 引导项只读状态 + 最近审计。
 * 未登录一律 401，敏感项永不返回明文。
 * 支付渠道项（payment.wechat.* 与 payment.alipay.*）现值以 payment_channel_configs 专用表为准 overlay。
 */
import { requireAdmin } from '../../utils/auth'
import { listConfig } from '../../utils/config'
import { overlayPaymentChannelConfigItems } from '../../utils/payment-channel-config'

export default defineEventHandler((event) => {
  requireAdmin(event)
  return overlayPaymentChannelConfigItems(listConfig())
})
