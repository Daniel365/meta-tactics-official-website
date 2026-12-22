export default defineEventHandler((event) => {
  requireAdmin(event)
  const db = useDb()
  const has = db.prepare('SELECT COUNT(*) AS n FROM books').get() as { n: number }
  if (has.n > 0) throw createError({ statusCode: 409, statusMessage: '已有知识库数据，导入会覆盖，已拒绝' })
  return importBooks(db)
})
