export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const body = await readBody<{ order?: number[] }>(event)
  if (!Array.isArray(body?.order)) throw createError({ statusCode: 400, statusMessage: 'order 必须是 ID 数组' })
  const db = useDb()
  const upd = db.prepare("UPDATE modules SET sort = ?, updated_at = datetime('now') WHERE id = ?")
  db.exec('BEGIN')
  try {
    body.order.forEach((id, i) => upd.run(i, id))
    db.exec('COMMIT')
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
  return { ok: true }
})
