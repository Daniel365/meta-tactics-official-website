import { slugify, str } from '../../../utils/validate'

export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const body = await readBody<Record<string, unknown>>(event)
  const db = useDb()
  const name = str(body?.name, '名称', { required: true, max: 40 })
  let slug = slugify(str(body?.slug, '地址', { max: 60 }) || name)
  if (db.prepare('SELECT id FROM categories WHERE slug = ?').get(slug))
    slug = `${slug}-${Date.now().toString(36).slice(-4)}`
  const sort = (db.prepare('SELECT COALESCE(MAX(sort), 0) + 1 AS n FROM categories').get() as { n: number }).n
  const color = str(body?.color, '颜色', { max: 20 })
  const r = db.prepare('INSERT INTO categories(slug, name, color, sort) VALUES(?, ?, ?, ?)').run(slug, name, color, sort)
  return { id: Number(r.lastInsertRowid), slug }
})
