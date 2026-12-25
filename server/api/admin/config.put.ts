/**
 * 配置中心保存：后端按注册表全量校验（不信任前端），事务落库 + 审计，改完热生效。
 * body: { values: { [key]: value | null } }，null = 恢复 env 回落 / 默认值；
 * 敏感项传空字符串 = 保持不变。
 * 支付渠道项（payment.wechat.* 与 payment.alipay.*）分流写 payment_channel_configs 专用表，
 * 不再写旧键（旧键仅双读回落一版），避免配置中心改了却被表影子盖住。
 */
import { requireAdmin, sessionUsername } from '../../utils/auth'
import { cfgBool, getConfigDef, listConfig, updateConfig, validateConfigValue } from '../../utils/config'
import {
  overlayPaymentChannelConfigItems,
  savePaymentChannelConfig,
  splitPaymentChannelValues,
} from '../../utils/payment-channel-config'
import { revokeAdminSessions } from '../../utils/realtime'

export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const body = await readBody<{ values?: unknown }>(event)
  if (!body?.values || typeof body.values !== 'object' || Array.isArray(body.values)) {
    throw createError({ statusCode: 400, message: '请求体需要 { values: { 配置项: 值 } }' })
  }
  const actor = sessionUsername(event) ?? 'admin'
  if (!Object.keys(body.values as Record<string, unknown>).length)
    throw createError({ statusCode: 400, message: '没有要保存的配置' })
  const { channelValues, rest } = splitPaymentChannelValues(body.values as Record<string, unknown>)
  // 其余键先全量校验，再写渠道表，避免一半落库一半报错
  for (const [key, raw] of Object.entries(rest)) {
    if (raw === null) {
      if (!getConfigDef(key)) throw createError({ statusCode: 400, message: `未知配置项：${key}` })
      continue
    }
    const def = getConfigDef(key)
    if (!def) throw createError({ statusCode: 400, message: `未知配置项：${key}` })
    if (def.type === 'secret' && typeof raw === 'string' && raw.trim() === '') continue
    validateConfigValue(key, raw)
  }
  const changed: string[] = []
  for (const channel of Object.keys(channelValues)) {
    if (!Object.keys(channelValues[channel]).length) continue
    changed.push(...savePaymentChannelConfig(channel, channelValues[channel], actor).changed)
  }
  if (Object.keys(rest).length) changed.push(...updateConfig(rest, actor).changed)
  // 应急口令通道关掉后，已签发的应急会话立即失效——实时连接同步撤销并主动断开
  if (changed.includes('auth.emergency_token_enabled') && !cfgBool('auth.emergency_token_enabled')) {
    revokeAdminSessions('__env_token__', 'emergency_token_disabled')
  }
  return { ok: true, changed, ...overlayPaymentChannelConfigItems(listConfig()) }
})
