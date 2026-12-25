import { requireAdmin, sessionUsername } from '../../../utils/auth'
import { adminPaymentChannelsView } from '../../../utils/payment'
import { savePaymentChannelConfig } from '../../../utils/payment-channel-config'

/**
 * 新增支付渠道（POST /api/admin/payment/channels，管理员鉴权）。
 * body: { channel_type, values: { name, description, checkout_kind, enabled/status,
 * sort_order, config: {键:值}, extra: {} }, reason? }
 * channel_type / checkout_kind 自由填写不锁平台；已存在同名渠道 409。
 * 未知渠道只维护配置、明示无运行时适配器，不假装可用。
 */
export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const body = await readBody<{ channel_type?: unknown, channel?: unknown, values?: unknown, reason?: unknown }>(event)
  const channel = String(body?.channel_type ?? body?.channel ?? '')
  if (!channel.trim())
    throw createError({ statusCode: 400, message: 'channel_type 必填（自由填写，如 wechat / alipay / stripe）' })
  if (!body?.values || typeof body.values !== 'object' || Array.isArray(body.values))
    throw createError({ statusCode: 400, message: '请求体需要 { channel_type, values: { 表单字段 } }' })
  const reason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 80) : ''
  const actor = `${sessionUsername(event) ?? 'admin'}${reason ? `（${reason}）` : ''}`
  const values = { ...(body.values as Record<string, unknown>) }
  if (!Object.keys(values).length) values.name = channel
  const { changed } = savePaymentChannelConfig(channel, values, actor, undefined, { createOnly: true })
  return { ...adminPaymentChannelsView(), changed }
})
