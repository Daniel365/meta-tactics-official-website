/** 系列内章排序：body = { order: [postId, ...] }，同步重写 sort 与 chapter_no（从 1 起） */
export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const id = intParam(event, 'id')
  const body = await readBody<{ order?: unknown }>(event)
  const order = Array.isArray(body?.order) ? body.order.map(Number).filter((n) => Number.isInteger(n) && n > 0) : []
  if (!order.length) throw createError({ statusCode: 400, message: 'order 不能为空' })
  const db = useDb()
  if (!db.prepare('SELECT id FROM series WHERE id = ?').get(id))
    throw createError({ statusCode: 404, message: '系列不存在' })
  const upd = db.prepare(
    "UPDATE posts SET sort = ?, chapter_no = ?, updated_at = datetime('now') WHERE id = ? AND series_id = ?",
  )
  db.exec('BEGIN')
  try {
    order.forEach((pid, i) => upd.run(i, i + 1, pid, id))
    db.exec('COMMIT')
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
  return { ok: true, count: order.length }
})
