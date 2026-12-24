/** 官网管理助手（P2）：管理员会话，未登录 401；只读巡检/提议确认 */
export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const body = await readBody(event) ?? {}
  return assistantRegisterPluginTool(sessionUsername(event) ?? 'admin', body.manifest ?? body)
})
