export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const id = intParam(event, 'id')
  const body = await readBody<{ hidden?: boolean }>(event)
  const db = useDb()
  if (!db.prepare('SELECT id FROM trends WHERE id = ?').get(id)) throw createError({ statusCode: 404, statusMessage: '这条不存在' })
  db.prepare('UPDATE trends SET hidden = ? WHERE id = ?').run(body?.hidden ? 1 : 0, id)
  return { ok: true }
})
