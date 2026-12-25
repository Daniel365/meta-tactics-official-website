/** 删除系列：章不删，series_id 置空直挂合集根（外键 ON DELETE SET NULL 已覆盖，这里显式兜底并回报章数） */
export default defineEventHandler((event) => {
  requireAdmin(event)
  const id = intParam(event, 'id')
  const db = useDb()
  if (!db.prepare('SELECT id FROM series WHERE id = ?').get(id))
    throw createError({ statusCode: 404, message: '系列不存在' })
  const detached = db
    .prepare("UPDATE posts SET series_id = NULL, updated_at = datetime('now') WHERE series_id = ?")
    .run(id)
  db.prepare('DELETE FROM series WHERE id = ?').run(id)
  return { ok: true, detached: Number(detached.changes) }
})
