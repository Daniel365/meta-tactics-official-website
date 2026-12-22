export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const id = intParam(event, 'id')
  const body = await readBody<Record<string, unknown>>(event)
  const db = useDb()
  if (!db.prepare('SELECT id FROM books WHERE id = ?').get(id)) throw createError({ statusCode: 404, statusMessage: '专题不存在' })
  const title = str(body?.title, '标题', { required: true, max: 80 })
  const slug = slugify(str(body?.slug, '地址', { max: 60 }) || title)
  if (db.prepare('SELECT id FROM books WHERE slug = ? AND id <> ?').get(slug, id))
    throw createError({ statusCode: 409, statusMessage: `地址 ${slug} 已被占用` })
  db.prepare("UPDATE books SET title = ?, slug = ?, subtitle = ?, source_url = ?, published = ?, updated_at = datetime('now') WHERE id = ?").run(
    title,
    slug,
    str(body?.subtitle, '副标题', { max: 160 }),
    str(body?.sourceUrl, '原文链接', { max: 500 }),
    body?.published === false ? 0 : 1,
    id,
  )
  return db.prepare('SELECT id, slug, title, subtitle, source_url AS sourceUrl, published FROM books WHERE id = ?').get(id)
})
