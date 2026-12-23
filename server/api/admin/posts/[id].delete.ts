export default defineEventHandler((event) => {
  requireAdmin(event)
  const id = intParam(event, 'id')
  useDb().prepare('DELETE FROM posts WHERE id = ?').run(id)
  return { ok: true }
})
