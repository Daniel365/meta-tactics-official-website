import { requireAdmin, sessionUsername } from '../../../utils/auth'
import { adminPaymentChannelsView } from '../../../utils/payment'
import { deletePaymentChannelConfig } from '../../../utils/payment-channel-config'

/**
 * 删除支付渠道（DELETE /api/admin/payment/channels?channel=xxx，管理员鉴权）。
 * 删行记审计；历史渠道删后不靠旧键复活。body.channel 也可。
 */
export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const q = getQuery(event)
  const body = await readBody<Record<string, unknown>>(event).catch(() => null)
  const channel = String(q.channel_type ?? q.channelType ?? q.channel ?? body?.channel_type ?? body?.channelType ?? body?.channel ?? '')
  if (!channel.trim())
    throw createError({ statusCode: 400, message: 'channel_type 必填' })
  const { deleted } = deletePaymentChannelConfig(channel, sessionUsername(event) ?? 'admin')
  if (!deleted)
    throw createError({ statusCode: 404, message: `渠道 ${channel} 不存在` })
  return { ...adminPaymentChannelsView(), deleted: channel }
})
