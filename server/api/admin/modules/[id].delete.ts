export default defineEventHandler((event) => {
  requireAdmin(event)
  const id = intParam(event, 'id')
  const r = useDb().prepare('DELETE FROM modules WHERE id = ?').run(id)
  if (!r.changes) throw createError({ statusCode: 404, statusMessage: '入口不存在' })
  return { ok: true }
})
