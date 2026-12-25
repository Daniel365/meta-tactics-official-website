import { BOARDS, POST_TYPES, ACCESSES, POST_STATUSES, resolvePostSeries, type Board, type PostType, type Access, type PostStatus } from '../../../utils/content'
import { pick } from '../../../utils/enum'
import { slugify, str } from '../../../utils/validate'

export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const body = await readBody<Record<string, unknown>>(event)
  const db = useDb()
  const title = str(body?.title, '标题', { required: true, max: 200 })
  let slug = slugify(str(body?.slug, '地址', { max: 60 }) || title)
  if (db.prepare('SELECT id FROM posts WHERE slug = ?').get(slug))
    slug = `${slug}-${Date.now().toString(36).slice(-4)}`
  const sort = (db.prepare('SELECT COALESCE(MAX(sort), 0) + 1 AS n FROM posts').get() as { n: number }).n
  // 系列归属：seriesId / series_id 均可，校验存在且与合集一致；只给系列时合集以系列为准
  const { seriesId, collectionId } = resolvePostSeries(body, Number(body?.collectionId) || null, db)
  const r = db
    .prepare(
      `INSERT INTO posts(slug, title, summary, board, category_id, collection_id, series_id, type, access, price,
                         preview, body, media_url, cover, duration, preview_seconds, status, sort, chapter_no)
       VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      slug,
      title,
      str(body?.summary, '摘要', { max: 400 }),
      pick(body?.board, BOARDS, 'wiki' as Board),
      Number(body?.categoryId) || null,
      collectionId,
      seriesId,
      pick(body?.type, POST_TYPES, 'article' as PostType),
      pick(body?.access, ACCESSES, 'free' as Access),
      Math.max(0, Number(body?.price) || 0),
      str(body?.preview, '试看', { max: 20000 }),
      str(body?.body, '正文', { max: 500000 }),
      str(body?.mediaUrl, '媒体地址', { max: 1000 }),
      str(body?.cover, '封面', { max: 500 }),
      Math.max(0, Number(body?.duration) || 0),
      Math.max(0, Number(body?.previewSeconds) || 0),
      pick(body?.status, POST_STATUSES, 'draft' as PostStatus),
      sort,
      Math.max(0, Number(body?.chapterNo) || 0),
    )
  return { id: Number(r.lastInsertRowid), slug, collectionId, seriesId }
})
