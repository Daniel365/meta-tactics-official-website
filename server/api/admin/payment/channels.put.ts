import { requireAdmin, sessionUsername } from '../../../utils/auth'
import { adminPaymentChannelsView } from '../../../utils/payment'
import { savePaymentChannelConfig } from '../../../utils/payment-channel-config'

/**
 * 支付渠道配置表保存（PUT /api/admin/payment/channels，管理员鉴权）。
 * body: { channel, values: { 表单字段 }, reason?: string }，channel 为任意 channel_type。
 * values 含 channel_type（改名）/name/description/checkout_kind/enabled/status/
 * sort_order/config（键值对象，全量替换）/extra，或平铺商户参数字段；
 * 敏感项传空/掩码 = 保留原值，null = 清空/删键。后端全量校验、整段加密落表、
 * 记审计，保存即热生效（收银台/回调每次现查表）。未知渠道只维护配置。
 */
export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const body = await readBody<{ channel?: unknown, channel_type?: unknown, values?: unknown, reason?: unknown }>(event)
  const channel = String((body as any)?.channel ?? (body as any)?.channel_type ?? '')
  if (!channel.trim())
    throw createError({ statusCode: 400, message: 'channel 必填（任意 channel_type）' })
  if (!body?.values || typeof body.values !== 'object' || Array.isArray(body.values))
    throw createError({ statusCode: 400, message: '请求体需要 { channel, values: { 字段: 值 } }' })
  const reason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 80) : ''
  const actor = `${sessionUsername(event) ?? 'admin'}${reason ? `（${reason}）` : ''}`
  const values = body.values as Record<string, unknown>
  const { changed } = savePaymentChannelConfig(channel, values, actor, undefined, {
    configMode: 'config' in values ? 'replace' : 'merge',
  })
  return { ...adminPaymentChannelsView(), changed }
})
