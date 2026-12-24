/**
 * 配置中心保存：后端按注册表全量校验（不信任前端），事务落库 + 审计，改完热生效。
 * body: { values: { [key]: value | null } }，null = 恢复 env 回落 / 默认值；
 * 敏感项传空字符串 = 保持不变。
 */
import { requireAdmin, sessionUsername } from '../../utils/auth'
import { cfgBool, listConfig, updateConfig } from '../../utils/config'
import { revokeAdminSessions } from '../../utils/realtime'

export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const body = await readBody<{ values?: unknown }>(event)
  if (!body?.values || typeof body.values !== 'object' || Array.isArray(body.values)) {
    throw createError({ statusCode: 400, message: '请求体需要 { values: { 配置项: 值 } }' })
  }
  const actor = sessionUsername(event) ?? 'admin'
  const { changed } = updateConfig(body.values as Record<string, unknown>, actor)
  // 应急口令通道关掉后，已签发的应急会话立即失效——实时连接同步撤销并主动断开
  if (changed.includes('auth.emergency_token_enabled') && !cfgBool('auth.emergency_token_enabled')) {
    revokeAdminSessions('__env_token__', 'emergency_token_disabled')
  }
  return { ok: true, changed, ...listConfig() }
})
