/** 改插件开关 / 配置：低风险宿主写，直接执行并审计。密钥类配置字段会被后端拒绝。 */
export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const id = getRouterParam(event, 'id')!
  const body = await readBody<{ enabled?: unknown; config?: unknown }>(event).catch(() => ({}))
  return patchAdminPlugin(id, body ?? {}, sessionUsername(event) ?? 'admin')
})
