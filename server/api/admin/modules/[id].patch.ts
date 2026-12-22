export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const id = intParam(event, 'id')
  const body = await readBody<Record<string, unknown>>(event)
  const db = useDb()
  if (!db.prepare('SELECT id FROM modules WHERE id = ?').get(id)) throw createError({ statusCode: 404, statusMessage: '入口不存在' })
  const sets: string[] = []
  const vals: unknown[] = []
  if ('title' in (body ?? {})) { sets.push('title = ?'); vals.push(str(body.title, '标题', { required: true, max: 40 })) }
  if ('subtitle' in (body ?? {})) { sets.push('subtitle = ?'); vals.push(str(body.subtitle, '一句话', { max: 120 })) }
  if ('href' in (body ?? {})) { sets.push('href = ?'); vals.push(str(body.href, '链接', { max: 300 })) }
  if ('status' in (body ?? {})) { sets.push('status = ?'); vals.push(status(body.status)) }
  if ('key' in (body ?? {})) {
    const key = slugify(str(body.key, '标识', { max: 40 }))
    const clash = db.prepare('SELECT id FROM modules WHERE key = ? AND id <> ?').get(key, id)
    if (clash) throw createError({ statusCode: 409, statusMessage: `标识 ${key} 已被占用` })
    sets.push('key = ?'); vals.push(key)
  }
  if (typeof body?.sort === 'number' && Number.isFinite(body.sort)) { sets.push('sort = ?'); vals.push(body.sort) }
  if (sets.length) {
    sets.push("updated_at = datetime('now')")
    db.prepare(`UPDATE modules SET ${sets.join(', ')} WHERE id = ?`).run(...(vals as any[]), id)
  }
  return db.prepare('SELECT id, key, title, subtitle, href, status, sort FROM modules WHERE id = ?').get(id)
})
