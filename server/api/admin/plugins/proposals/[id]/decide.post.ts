/** 管理员确认 / 驳回高风险提议。确认不等于已执行：一期未开放高风险写执行器，结果明示并审计。 */
export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const id = Number(getRouterParam(event, 'id'))
  if (!Number.isInteger(id) || id <= 0) throw createError({ statusCode: 400, message: '提议 id 不合法' })
  const body = await readBody<{ decision?: unknown }>(event).catch(() => ({}))
  if (body?.decision !== 'confirmed' && body?.decision !== 'rejected') {
    throw createError({ statusCode: 400, message: 'decision 必须是 confirmed 或 rejected' })
  }
  return decideProposal(id, body.decision, sessionUsername(event) ?? 'admin')
})
