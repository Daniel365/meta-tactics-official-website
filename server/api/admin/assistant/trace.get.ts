/** 官网管理助手（P2）：管理员会话，未登录 401；只读巡检/提议确认 */
export default defineEventHandler((event) => {
  requireAdmin(event)
  const q = getQuery(event)
  return assistantTraceStatus(sessionUsername(event) ?? 'admin', q.run_id ? String(q.run_id) : undefined)
})
