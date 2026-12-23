/** 合集内文章排序：body = { order: [postId, postId, ...] } */
export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const id = intParam(event, 'id')
  const body = await readBody<{ order?: unknown }>(event)
  const order = Array.isArray(body?.order) ? body!.order.map(Number).filter((n) => Number.isInteger(n)) : []
  if (!order.length) throw createError({ statusCode: 400, message: 'order 不能为空' })
  const db = useDb()
  const upd = db.prepare("UPDATE posts SET sort = ?, updated_at = datetime('now') WHERE id = ? AND collection_id = ?")
  db.exec('BEGIN')
  try {
    order.forEach((pid, i) => upd.run(i, pid, id))
    db.exec('COMMIT')
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
  return { ok: true, count: order.length }
})
