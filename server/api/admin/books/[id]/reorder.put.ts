export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const bookId = Number(getRouterParam(event, 'id'))
  const body = await readBody<{ order?: number[] }>(event)
  if (!Array.isArray(body?.order)) throw createError({ statusCode: 400, statusMessage: 'order 必须是章节 ID 数组' })
  const db = useDb()
  const upd = db.prepare("UPDATE chapters SET position = ?, updated_at = datetime('now') WHERE id = ? AND book_id = ?")
  db.exec('BEGIN')
  try {
    body.order.forEach((cid, i) => upd.run(i, cid, bookId))
    db.exec('COMMIT')
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
  return { ok: true }
})
