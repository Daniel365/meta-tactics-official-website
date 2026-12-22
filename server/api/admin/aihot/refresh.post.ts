/**
 * 后台手动刷新 AIHOT 快照。
 */
export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const body = await readBody<{ window?: '24h' | '7d'; mode?: 'selected' | 'all' }>(event).catch(() => ({}))
  const snap = await fetchAihot({ window: body?.window, mode: body?.mode })
  if (snap.items.length || snap.hot.length) saveAihot(useDb(), snap)
  return snap
})
