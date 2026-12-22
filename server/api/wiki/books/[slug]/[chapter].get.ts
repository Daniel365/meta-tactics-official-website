export default defineEventHandler(async (event) => {
  const slug = getRouterParam(event, 'slug') as string
  const chapterId = Number(getRouterParam(event, 'chapter'))
  const book = getBookBySlug(slug)
  if (!book) throw createError({ statusCode: 404, statusMessage: '知识库不存在' })
  const chapter = getChapter(book.id, chapterId)
  if (!chapter) throw createError({ statusCode: 404, statusMessage: '章节不存在' })
  const { marked, Renderer } = await import('marked')
  const outline = mdOutline(chapter.md)
  // 给 h1–h3 挂上 id，右侧大纲才能锚点跳转（顺序与 mdOutline 一致）
  let h = 0
  const renderer = new Renderer()
  renderer.heading = function ({ tokens, depth }: any) {
    const text = this.parser.parseInline(tokens)
    if (depth > 3) return `<h${depth}>${text}</h${depth}>\n`
    const item = outline[h] ?? { id: `h-${h + 1}`, text: '', level: depth }
    h++
    return `<h${depth} id="${item.id}">${text}</h${depth}>\n`
  }
  const html = await marked.parse(chapter.md, { gfm: true, breaks: true, renderer })
  const all = listChapters(book.id) as { id: number; title: string; position: number }[]
  const idx = all.findIndex((c) => c.id === chapter.id)
  return {
    book,
    chapter: { ...chapter, html, outline },
    prev: idx > 0 ? all[idx - 1] : null,
    next: idx < all.length - 1 ? all[idx + 1] : null,
    index: idx,
    total: all.length,
  }
})
