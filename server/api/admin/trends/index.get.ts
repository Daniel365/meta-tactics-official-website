export default defineEventHandler((event) => {
  requireAdmin(event)
  const db = useDb()
  const meta = (db.prepare("SELECT value FROM settings WHERE key = 'trends_meta'").get() as { value: string } | undefined)?.value
  // L30 条目是深研简报的落地链接，首页单独展示，这里不重复列
  const items = db
    .prepare(`SELECT id, kind, source, title, summary, url, score, comments, published_at, collected_at, hidden FROM trends WHERE kind != 'digest' ORDER BY hidden, (score + comments * 2) DESC LIMIT 200`)
    .all()
  const digest = getDigest(db)
  return {
    items,
    meta: meta ? JSON.parse(meta) : null,
    installed: last30daysInstalled(),
    digest,
  }
})
