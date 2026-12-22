/**
 * 后台手动刷新雷达：抓一轮，写库，返回每个源的状态（失败源不等于「没人讨论」）。
 */
export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const body = await readBody<{ query?: string }>(event).catch(() => ({} as { query?: string }))
  const db = useDb()
  const prev = (db.prepare("SELECT value FROM settings WHERE key = 'trends_meta'").get() as { value: string } | undefined)?.value
  const query = (body?.query ?? (prev ? JSON.parse(prev).query : '') ?? '').trim() || 'AI agent'
  const { items, status } = await collectTrends(query)
  saveTrends(db, items)
  const meta = { query, collected_at: new Date().toISOString(), status }
  db.prepare("INSERT INTO settings(key, value) VALUES('trends_meta', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(JSON.stringify(meta))
  return { count: items.length, meta }
})
