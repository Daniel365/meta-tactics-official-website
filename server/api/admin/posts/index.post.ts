import { BOARDS, POST_TYPES, ACCESSES, POST_STATUSES, resolvePostSeries, type Board, type PostType, type Access, type PostStatus } from '../../../utils/content'
import { pick } from '../../../utils/enum'
import { slugify, str } from '../../../utils/validate'
import { ensureSeoSchema } from '../../../utils/seo'
import { enqueueContentChange } from '../../../utils/webmaster'

const boolInt = (v: unknown) => v === undefined || v === null ? 1 : (v === false || v === 0 || v === '0' ? 0 : 1)

export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const body = await readBody<Record<string, unknown>>(event)
  ensureSeoSchema()
  const db = useDb()
  const title = str(body?.title, '标题', { required: true, max: 200 })
  let slug = slugify(str(body?.slug, '地址', { max: 60 }) || title)
  if (db.prepare('SELECT id FROM posts WHERE slug = ?').get(slug))
    slug = `${slug}-${Date.now().toString(36).slice(-4)}`
  const canonical_path = str(body?.canonical_path, '规范地址', { max: 300 })
  if (canonical_path && !canonical_path.startsWith('/')) throw createError({ statusCode: 400, message: '规范地址须以 / 开头' })
  const sort = (db.prepare('SELECT COALESCE(MAX(sort), 0) + 1 AS n FROM posts').get() as { n: number }).n
  const { seriesId, collectionId } = resolvePostSeries(body, Number(body?.collection_id) || null, db)
  const r = db.prepare(
    `INSERT INTO posts(slug, title, summary, board, category_id, collection_id, series_id, type, access, price,
                       preview, body, media_url, cover, duration, preview_seconds, status, sort, chapter_no,
                       seo_title, seo_description, social_image, canonical_path, indexable)
     VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    slug, title,
    str(body?.summary, '摘要', { max: 400 }),
    pick(body?.board, BOARDS, 'wiki' as Board),
    Number(body?.category_id ?? body?.categoryId) || null,
    collectionId, seriesId,
    pick(body?.type, POST_TYPES, 'article' as PostType),
    pick(body?.access, ACCESSES, 'free' as Access),
    Math.max(0, Number(body?.price) || 0),
    str(body?.preview, '试看', { max: 20000 }),
    str(body?.body, '正文', { max: 500000 }),
    str(body?.media_url ?? body?.mediaUrl, '媒体地址', { max: 1000 }),
    str(body?.cover, '封面', { max: 500 }),
    Math.max(0, Number(body?.duration) || 0),
    Math.max(0, Number(body?.preview_seconds ?? body?.previewSeconds) || 0),
    pick(body?.status, POST_STATUSES, 'draft' as PostStatus),
    sort,
    Math.max(0, Number(body?.chapter_no ?? body?.chapterNo) || 0),
    str(body?.seo_title, '搜索标题', { max: 200 }),
    str(body?.seo_description, '搜索描述', { max: 500 }),
    str(body?.social_image, '分享图', { max: 1000 }),
    canonical_path,
    boolInt(body?.indexable),
  )
  const id = Number(r.lastInsertRowid)
  enqueueContentChange('post', id, 'created')
  return { id, slug, collection_id: collectionId, series_id: seriesId }
})
