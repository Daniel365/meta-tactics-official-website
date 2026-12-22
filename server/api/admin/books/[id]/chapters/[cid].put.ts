export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const bookId = intParam(event, 'id')
  const cid = intParam(event, 'cid')
  const body = await readBody<Record<string, unknown>>(event)
  const db = useDb()
  if (!db.prepare('SELECT id FROM chapters WHERE id = ? AND book_id = ?').get(cid, bookId))
    throw createError({ statusCode: 404, statusMessage: '章节不存在' })
  db.prepare("UPDATE chapters SET title = ?, md = ?, updated_at = datetime('now') WHERE id = ?").run(
    str(body?.title, '章节标题', { required: true, max: 120 }),
    str(body?.md, '正文', { max: 500_000 }),
    cid,
  )
  return { ok: true }
})
