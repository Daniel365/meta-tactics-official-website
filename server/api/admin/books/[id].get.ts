export default defineEventHandler((event) => {
  requireAdmin(event)
  const id = intParam(event, 'id')
  const row = useDb()
    .prepare('SELECT id, slug, title, subtitle, source_url AS sourceUrl, published, sort FROM books WHERE id = ?')
    .get(id)
  if (!row) throw createError({ statusCode: 404, statusMessage: '专题不存在' })
  return { ...row, chapters: listChapters(id) }
})
