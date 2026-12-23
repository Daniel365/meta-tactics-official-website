export default defineEventHandler((event) => {
  requireAdmin(event)
  const id = intParam(event, 'id')
  const db = useDb()
  // 删除分类时把文章 category_id 置空（外键 ON DELETE SET NULL 已覆盖，这里再兜一层）
  db.prepare('UPDATE posts SET category_id = NULL WHERE category_id = ?').run(id)
  db.prepare('DELETE FROM categories WHERE id = ?').run(id)
  return { ok: true }
})
