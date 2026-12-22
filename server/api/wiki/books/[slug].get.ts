export default defineEventHandler((event) => {
  const slug = getRouterParam(event, 'slug') as string
  const book = getBookBySlug(slug)
  if (!book || !book.published) throw createError({ statusCode: 404, statusMessage: '知识库不存在' })
  return { ...book, chapters: listChapters(book.id) }
})
