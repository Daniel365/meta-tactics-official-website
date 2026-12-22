export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const bookId = intParam(event, 'id')
  const body = await readBody<Record<string, unknown>>(event)
  const db = useDb()
  if (!db.prepare('SELECT id FROM books WHERE id = ?').get(bookId)) throw createError({ statusCode: 404, statusMessage: '专题不存在' })
  const pos = (db.prepare('SELECT COALESCE(MAX(position), -1) + 1 AS n FROM chapters WHERE book_id = ?').get(bookId) as { n: number }).n
  const r = db
    .prepare('INSERT INTO chapters(book_id, position, title, md) VALUES(?, ?, ?, ?)')
    .run(bookId, pos, str(body?.title, '章节标题', { required: true, max: 120 }), str(body?.md, '正文', { max: 500_000 }))
  return { id: Number(r.lastInsertRowid), position: pos }
})
