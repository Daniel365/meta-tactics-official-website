/** 合集内系列排序：body = { collectionId?: number, order: [seriesId, ...] }，按数组顺序写 sort */
export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const body = await readBody<{ collectionId?: unknown; order?: unknown }>(event)
  const order = Array.isArray(body?.order) ? body.order.map(Number).filter((n) => Number.isInteger(n) && n > 0) : []
  if (!order.length) throw createError({ statusCode: 400, message: 'order 不能为空' })
  const collectionId = Number(body?.collection_id) || null
  const db = useDb()
  const upd = collectionId
    ? db.prepare("UPDATE series SET sort = ?, updated_at = datetime('now') WHERE id = ? AND collection_id = ?")
    : db.prepare("UPDATE series SET sort = ?, updated_at = datetime('now') WHERE id = ?")
  db.exec('BEGIN')
  try {
    order.forEach((sid, i) => (collectionId ? upd.run(i + 1, sid, collectionId) : upd.run(i + 1, sid)))
    db.exec('COMMIT')
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
  return { ok: true, count: order.length }
})
