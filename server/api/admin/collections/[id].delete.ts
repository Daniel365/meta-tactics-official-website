export default defineEventHandler((event) => {
  requireAdmin(event)
  const id = intParam(event, 'id')
  const db = useDb()
  // 合集下的文章 collection_id 置空（外键 ON DELETE SET NULL 已覆盖，这里再兜一层）
  db.prepare('UPDATE posts SET collection_id = NULL WHERE collection_id = ?').run(id)
  db.prepare('DELETE FROM collections WHERE id = ?').run(id)
  return { ok: true }
})
