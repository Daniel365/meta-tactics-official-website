/**
 * 执行插件声明的动作：低风险宿主直接执行并审计；
 * 高风险不执行，只生成提议等管理员确认。插件永不直写（writeMode: propose）。
 */
export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const id = getRouterParam(event, 'id')!
  const body = await readBody<{ action?: unknown }>(event).catch(() => ({}))
  if (typeof body?.action !== 'string' || !body.action) {
    throw createError({ statusCode: 400, message: '缺少 action' })
  }
  return runPluginAction(id, body.action, sessionUsername(event) ?? 'admin')
})
