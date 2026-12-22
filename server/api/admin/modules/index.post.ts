export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const body = await readBody<Record<string, unknown>>(event)
  const db = useDb()
  const title = str(body?.title, '标题', { required: true, max: 40 })
  let key = str(body?.key, '标识', { max: 40 })
  key = slugify(key || title)
  if (db.prepare('SELECT id FROM modules WHERE key = ?').get(key)) key = `${key}-${Date.now().toString(36).slice(-4)}`
  const sort = (db.prepare('SELECT COALESCE(MAX(sort), -1) + 1 AS n FROM modules').get() as { n: number }).n
  const r = db
    .prepare('INSERT INTO modules(key, title, subtitle, href, status, sort) VALUES(?, ?, ?, ?, ?, ?)')
    .run(key, title, str(body?.subtitle, '一句话', { max: 120 }), str(body?.href, '链接', { max: 300 }), status(body?.status), sort)
  return db.prepare('SELECT id, key, title, subtitle, href, status, sort FROM modules WHERE id = ?').get(Number(r.lastInsertRowid))
})
