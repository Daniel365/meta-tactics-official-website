import { SERIES_STATUSES, type SeriesStatus } from '../../../utils/content'
import { pick } from '../../../utils/enum'
import { slugify, str } from '../../../utils/validate'

/** 新建系列：必须挂在某个合集下；series 不参与付费，没有价格字段 */
export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const body = await readBody<Record<string, unknown>>(event)
  const db = useDb()
  const title = str(body?.title, '标题', { required: true, max: 80 })
  const collectionId = Number(body?.collection_id ?? body?.collection_id) || 0
  if (!collectionId || !db.prepare('SELECT id FROM collections WHERE id = ?').get(collectionId))
    throw createError({ statusCode: 400, message: '所属合集不存在' })
  let slug = slugify(str(body?.slug, '地址', { max: 60 }) || title)
  if (db.prepare('SELECT id FROM series WHERE slug = ?').get(slug))
    slug = `${slug}-${Date.now().toString(36).slice(-4)}`
  const sort =
    body?.sort !== undefined && body?.sort !== null && body?.sort !== ''
      ? Math.max(0, Number(body.sort) || 0)
      : (db
          .prepare('SELECT COALESCE(MAX(sort), 0) + 1 AS n FROM series WHERE collection_id = ?')
          .get(collectionId) as { n: number }).n

  const r = db
    .prepare(
      `INSERT INTO series(slug, collection_id, title, subtitle, cover, sort, status)
       VALUES(?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      slug,
      collectionId,
      title,
      str(body?.subtitle, '副标题', { max: 200 }),
      str(body?.cover, '封面', { max: 500 }),
      sort,
      pick(body?.status, SERIES_STATUSES, 'published' as SeriesStatus),
    )
  return { id: Number(r.lastInsertRowid), slug, collectionId }
})
