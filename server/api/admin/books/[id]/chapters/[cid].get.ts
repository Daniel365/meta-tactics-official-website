export default defineEventHandler((event) => {
  requireAdmin(event)
  const bookId = Number(getRouterParam(event, 'id'))
  const cid = Number(getRouterParam(event, 'cid'))
  const ch = getChapter(bookId, cid)
  if (!ch) throw createError({ statusCode: 404, statusMessage: '章节不存在' })
  return ch
})
