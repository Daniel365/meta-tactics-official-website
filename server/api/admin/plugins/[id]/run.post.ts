/** 立即检测一个插件（只读）：结果落状态并审计；巡检发现登记不一致只生成提议。 */
export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const id = getRouterParam(event, 'id')!
  return runAdminPlugin(id, sessionUsername(event) ?? 'admin')
})
