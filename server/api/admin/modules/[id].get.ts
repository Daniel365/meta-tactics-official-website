export default defineEventHandler((event) => {
  requireAdmin(event)
  const id = intParam(event, 'id')
  const row = useDb().prepare('SELECT id, key, title, subtitle, href, status, sort FROM modules WHERE id = ?').get(id)
  if (!row) throw createError({ statusCode: 404, statusMessage: '入口不存在' })
  return row
})
