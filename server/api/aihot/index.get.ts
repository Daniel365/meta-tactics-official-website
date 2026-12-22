/**
 * 首页 AIHOT 板块：只读缓存。没缓存就现拉一次（首屏最多等 12 秒，且只拉一次）。
 */
export default defineEventHandler(async () => {
  const db = useDb()
  const cur = getAihot(db)
  if (cur) return { ...cur, cached: true }
  try {
    const snap = await fetchAihot()
    if (snap.items.length || snap.hot.length) saveAihot(db, snap)
    return { ...snap, cached: false }
  } catch (e: any) {
    return { fetched_at: '', window: '7d', mode: 'selected', items: [], hot: [], errors: { all: String(e?.message ?? e).slice(0, 120) }, cached: false }
  }
})
