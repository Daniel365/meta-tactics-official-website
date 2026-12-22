export default defineEventHandler((event) => {
  requireAdmin(event)
  const id = intParam(event, 'id')
  const db = useDb()
  const ids = (db.prepare('SELECT id FROM modules ORDER BY sort, id').all() as { id: number }[]).map((r) => r.id)
  const i = ids.indexOf(id)
  if (i < 0) throw createError({ statusCode: 404, statusMessage: '入口不存在' })
  const dir = getQuery(event).dir === 'up' ? -1 : 1
  const j = i + dir
  if (j >= 0 && j < ids.length) {
    ;[ids[i], ids[j]] = [ids[j], ids[i]]
    const upd = db.prepare('UPDATE modules SET sort = ? WHERE id = ?')
    ids.forEach((mid, idx) => upd.run(idx, mid))
  }
  return { ok: true, order: ids }
})
