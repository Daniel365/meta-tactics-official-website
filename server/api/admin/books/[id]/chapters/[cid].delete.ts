export default defineEventHandler((event) => {
  requireAdmin(event)
  const bookId = Number(getRouterParam(event, 'id'))
  const cid = Number(getRouterParam(event, 'cid'))
  useDb().prepare('DELETE FROM chapters WHERE id = ? AND book_id = ?').run(cid, bookId)
  return { ok: true }
})
