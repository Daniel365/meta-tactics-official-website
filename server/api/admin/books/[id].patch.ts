export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const id = Number(getRouterParam(event, 'id'))
  const body = await readBody<Record<string, unknown>>(event)
  const db = useDb()
  const cur = db.prepare('SELECT id FROM books WHERE id = ?').get(id)
  if (!cur) throw createError({ statusCode: 404, statusMessage: '知识库不存在' })
  const sets: string[] = []
  const vals: any[] = []
  for (const [k, col] of [
    ['title', 'title'],
    ['subtitle', 'subtitle'],
    ['sourceUrl', 'source_url'],
    ['slug', 'slug'],
  ] as const) {
    if (typeof body?.[k] === 'string') {
      sets.push(`${col} = ?`)
      vals.push(body[k])
    }
  }
  if (typeof body?.published === 'boolean') {
    sets.push('published = ?')
    vals.push(body.published ? 1 : 0)
  }
  if (!sets.length) return { ok: true }
  sets.push("updated_at = datetime('now')")
  db.prepare(`UPDATE books SET ${sets.join(', ')} WHERE id = ?`).run(...vals, id)
  return { ok: true }
})
