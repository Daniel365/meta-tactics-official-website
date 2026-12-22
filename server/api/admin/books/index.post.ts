export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const body = await readBody<Record<string, unknown>>(event)
  const db = useDb()
  const title = str(body?.title, '标题', { required: true, max: 80 })
  let slug = slugify(str(body?.slug, '地址', { max: 60 }) || title)
  if (getBookBySlug(slug)) slug = `${slug}-${Date.now().toString(36).slice(-4)}`
  const sort = (db.prepare('SELECT COALESCE(MAX(sort), -1) + 1 AS n FROM books').get() as { n: number }).n
  const r = db
    .prepare('INSERT INTO books(slug, title, subtitle, source_url, sort, published) VALUES(?, ?, ?, ?, ?, ?)')
    .run(slug, title, str(body?.subtitle, '副标题', { max: 160 }), str(body?.sourceUrl, '原文链接', { max: 500 }), sort, body?.published === false ? 0 : 1)
  const id = Number(r.lastInsertRowid)
  // 可选：创建时直接写入第一章
  const md = str(body?.md, '正文', { max: 500_000 })
  let chapterId: number | null = null
  if (md) {
    const cr = db
      .prepare('INSERT INTO chapters(book_id, position, title, md) VALUES(?, 0, ?, ?)')
      .run(id, str(body?.firstChapterTitle, '章节标题', { max: 120 }) || title, md)
    chapterId = Number(cr.lastInsertRowid)
  }
  return { id, slug, chapterId }
})
