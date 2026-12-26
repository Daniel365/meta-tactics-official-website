import { SERIES_STATUSES, getSeriesById, type SeriesStatus } from '../../../utils/content'
import { pick } from '../../../utils/enum'
import { slugify, str } from '../../../utils/validate'

/** 编辑系列：可改标题/slug/简介/封面/排序/状态；换合集时系列内章的 collection_id 一并跟随 */
export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const id = intParam(event, 'id')
  const body = await readBody<Record<string, unknown>>(event)
  const db = useDb()
  const existing = getSeriesById(id, db)
  if (!existing) throw createError({ statusCode: 404, message: '系列不存在' })
  const title = str(body?.title, '标题', { required: true, max: 80 })
  const slug = slugify(str(body?.slug, '地址', { max: 60 }) || title)
  if (db.prepare('SELECT id FROM series WHERE slug = ? AND id <> ?').get(slug, id))
    throw createError({ statusCode: 409, message: `地址 ${slug} 已被占用` })
  const collectionId = Number(body?.collection_id ?? body?.collection_id) || existing.collection_id
  if (!db.prepare('SELECT id FROM collections WHERE id = ?').get(collectionId))
    throw createError({ statusCode: 400, message: '所属合集不存在' })
  const sort =
    body?.sort !== undefined && body?.sort !== null && body?.sort !== ''
      ? Math.max(0, Number(body.sort) || 0)
      : existing.sort

  db.exec('BEGIN')
  try {
    db.prepare(
      `UPDATE series SET slug = ?, collection_id = ?, title = ?, subtitle = ?, cover = ?,
         sort = ?, status = ?, updated_at = datetime('now') WHERE id = ?`,
    ).run(
      slug,
      collectionId,
      title,
      str(body?.subtitle, '副标题', { max: 200 }),
      str(body?.cover, '封面', { max: 500 }),
      sort,
      pick(body?.status, SERIES_STATUSES, existing.status),
      id,
    )
    if (collectionId !== existing.collection_id) {
      db.prepare("UPDATE posts SET collection_id = ?, updated_at = datetime('now') WHERE series_id = ?").run(
        collectionId,
        id,
      )
    }
    db.exec('COMMIT')
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
  return db
    .prepare('SELECT id, slug, title, collection_id AS collectionId, sort, status FROM series WHERE id = ?')
    .get(id)
})
