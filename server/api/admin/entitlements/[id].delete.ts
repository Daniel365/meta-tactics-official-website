export default defineEventHandler((event) => {
  requireAdmin(event)
  const id = intParam(event, 'id')
  useDb().prepare('DELETE FROM entitlements WHERE id = ?').run(id)
  return { ok: true }
})
