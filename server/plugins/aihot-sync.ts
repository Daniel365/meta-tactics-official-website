/**
 * 启动时后台补一次 AIHOT 快照（超过 4 小时才拉），首页读缓存不等它。
 * 不做定时轮询：AIHOT 同一 IP 每小时 150 次总上限，启动 + 手动刷新足够。
 */
const TTL_MS = 4 * 3600_000

export default defineNitroPlugin(() => {
  setTimeout(async () => {
    try {
      const db = useDb()
      const cur = getAihot(db)
      if (cur && Date.now() - Date.parse(cur.fetched_at) < TTL_MS) return
      const snap = await fetchAihot({ window: '7d', mode: 'selected' })
      if (snap.items.length || snap.hot.length) saveAihot(db, snap)
      const bad = Object.keys(snap.errors)
      console.log(`[aihot] ${snap.items.length} items / ${snap.hot.length} hot${bad.length ? ` · failed: ${bad.join(',')}` : ''}`)
    } catch (e: any) {
      console.warn('[aihot] skipped:', String(e?.message ?? e).slice(0, 200))
    }
  }, 6000)
})
