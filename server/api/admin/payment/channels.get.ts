import { requireAdmin } from '../../../utils/auth'
import { adminPaymentChannelsView } from '../../../utils/payment'

/**
 * 支付渠道配置表读取（GET /api/admin/payment/channels，管理员鉴权）。
 * 渠道列表走 payment_channel_configs 专用表（任意 channel_type，status/sort_order/checkout_kind 一并回），
 * 商户密钥只回脱敏值；通用宽卡项仍来自配置中心。
 */
export default defineEventHandler((event) => {
  requireAdmin(event)
  return adminPaymentChannelsView()
})
