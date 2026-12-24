/** 官网管理助手（P2）：管理员会话，未登录 401；只读巡检/提议确认 */
export default defineEventHandler(async (event) => {
  requireAdmin(event)
  return assistantSetPluginToolEnabled(
    sessionUsername(event) ?? 'admin',
    String(getRouterParam(event, 'id') ?? ''),
    await readBody(event) ?? {},
  )
})
