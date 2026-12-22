/**
 * 后台手动刷新雷达：抓一轮，写库，返回每个源的状态（失败源不等于「没人讨论」）。
 * 逻辑和定时任务 trends 是同一份（syncTrends）。
 */
export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const body = await readBody<{ query?: string }>(event).catch(() => ({} as { query?: string }))
  const r = await syncTrends(useDb(), body?.query ?? '')
  return { count: r.count, meta: r.meta }
})
