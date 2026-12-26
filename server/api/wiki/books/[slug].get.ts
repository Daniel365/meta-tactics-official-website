const WIKI_HIDDEN_SLUGS = new Set([
  'zhiguang', 'sop-199', 'operator-plan', 'traffic-basics', 'redbook-series',
  'private-domain-manual', 'private-domain-camp', 'redbook-traffic',
])
export default defineEventHandler((event) => {
  const slug = getRouterParam(event, 'slug') as string
  const book = getBookBySlug(slug) as any
  if (!book || !book.published || WIKI_HIDDEN_SLUGS.has(book.slug) || /知光|共创199|共创操盘/.test(`${book.title ?? ''} ${book.subtitle ?? ''}`)) {
    throw createError({ statusCode: 404, message: '知识库不存在' })
  }
  return { ...book, chapters: listChapters(book.id) }
})
