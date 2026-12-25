import { requireAdmin, sessionUsername } from '../../../utils/auth'
import { adminPaymentChannelsView } from '../../../utils/payment'
import { savePaymentChannelConfig } from '../../../utils/payment-channel-config'

/**
 * 新增支付渠道（POST /api/admin/payment/channels，管理员鉴权）。
 * body: { channel_type, values: { name, description, checkout_kind, enabled/status,
 * sort_order, config: {键:值}, extra: {} }, reason? }
 * 结算方式保存时校验组合（微信扫码 / 支付宝电脑网站支付），不支持直接 409；
 * 已存在同名渠道 409。未知渠道只维护配置、明示暂不能结算，不假装可用。
 */
export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const body = await readBody<Record<string, unknown>>(event)
  // 请求键统一 channel_type，旧 channelType/channel 写法兼容读入
  const channel = String(body?.channel_type ?? body?.channelType ?? body?.channel ?? '')
  if (!channel.trim())
    throw createError({ statusCode: 400, message: '渠道标识必填：微信填 wechat、支付宝填 alipay，其他平台填英文标识' })
  if (!body?.values || typeof body.values !== 'object' || Array.isArray(body.values))
    throw createError({ statusCode: 400, message: '请求内容不完整，请刷新后重试' })
  const reason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 80) : ''
  const actor = `${sessionUsername(event) ?? 'admin'}${reason ? `（${reason}）` : ''}`
  const values = { ...(body.values as Record<string, unknown>) }
  if (!Object.keys(values).length) values.name = channel
  const { changed } = savePaymentChannelConfig(channel, values, actor, undefined, { create_only: true })
  return { ...adminPaymentChannelsView(), changed }
})
