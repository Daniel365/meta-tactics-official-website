import { slugify, str } from '../../../utils/validate'

export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const id = intParam(event, 'id')
  const body = await readBody<Record<string, unknown>>(event)
  const db = useDb()
  if (!db.prepare('SELECT id FROM categories WHERE id = ?').get(id))
    throw createError({ statusCode: 404, message: '分类不存在' })
  const name = str(body?.name, '名称', { required: true, max: 40 })
  const slug = slugify(str(body?.slug, '地址', { max: 60 }) || name)
  if (db.prepare('SELECT id FROM categories WHERE slug = ? AND id <> ?').get(slug, id))
    throw createError({ statusCode: 409, message: `地址 ${slug} 已被占用` })
  db.prepare("UPDATE categories SET name = ?, slug = ?, color = ?, updated_at = datetime('now') WHERE id = ?").run(
    name,
    slug,
    str(body?.color, '颜色', { max: 20 }),
    id,
  )
  return db.prepare('SELECT id, slug, name, color, sort FROM categories WHERE id = ?').get(id)
})
