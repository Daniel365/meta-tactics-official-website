export default defineEventHandler((event) => {
  requireAdmin(event)
  const id = intParam(event, 'id')
  const db = useDb()
  // 合集下的文章 collection_id / series_id 置空、系列随合集删除（外键已覆盖，这里再兜一层）
  db.prepare('UPDATE posts SET collection_id = NULL, series_id = NULL WHERE collection_id = ?').run(id)
  db.prepare('DELETE FROM series WHERE collection_id = ?').run(id)
  db.prepare('DELETE FROM collections WHERE id = ?').run(id)
  return { ok: true }
})
