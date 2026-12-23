import { COLLECTION_KINDS, BOARDS, ACCESSES, type CollectionKind, type Board, type Access } from '../../../utils/content'
import { pick } from '../../../utils/enum'
import { slugify, str } from '../../../utils/validate'


export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const id = intParam(event, 'id')
  const body = await readBody<Record<string, unknown>>(event)
  const db = useDb()
  if (!db.prepare('SELECT id FROM collections WHERE id = ?').get(id))
    throw createError({ statusCode: 404, message: '合集不存在' })
  const title = str(body?.title, '标题', { required: true, max: 80 })
  const slug = slugify(str(body?.slug, '地址', { max: 60 }) || title)
  if (db.prepare('SELECT id FROM collections WHERE slug = ? AND id <> ?').get(slug, id))
    throw createError({ statusCode: 409, message: `地址 ${slug} 已被占用` })
  db.prepare(
    `UPDATE collections SET slug = ?, title = ?, subtitle = ?, cover = ?, kind = ?, board = ?,
       access = ?, price = ?, status = ?, updated_at = datetime('now') WHERE id = ?`,
  ).run(
    slug,
    title,
    str(body?.subtitle, '副标题', { max: 200 }),
    str(body?.cover, '封面', { max: 500 }),
    pick(body?.kind, COLLECTION_KINDS, 'collection' as CollectionKind),
    pick(body?.board, BOARDS, 'wiki' as Board),
    pick(body?.access, ACCESSES, 'free' as Access),
    Math.max(0, Number(body?.price) || 0),
    str(body?.status, '状态', { max: 20 }) || 'published',
    id,
  )
  return db.prepare('SELECT id, slug, title FROM collections WHERE id = ?').get(id)
})
