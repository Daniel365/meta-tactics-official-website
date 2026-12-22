export default defineEventHandler((event) => {
  requireAdmin(event)
  return useDb()
    .prepare('SELECT id, key, title, subtitle, href, status, sort FROM modules ORDER BY sort, id')
    .all()
})
