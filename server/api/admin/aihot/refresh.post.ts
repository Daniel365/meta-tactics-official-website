/**
 * 后台手动刷新 AIHOT 快照。
 * 逻辑和定时任务 aihot 是同一份（syncAihot）。
 */
export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const body = await readBody<{ window?: '24h' | '7d'; mode?: 'selected' | 'all' }>(event).catch(() => ({}))
  const { snap } = await syncAihot(useDb(), { window: body?.window, mode: body?.mode })
  return snap
})
