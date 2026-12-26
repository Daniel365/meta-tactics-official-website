import { BOARDS, POST_TYPES, ACCESSES, POST_STATUSES, resolvePostSeries, type Board, type PostType, type Access, type PostStatus } from '../../../utils/content'
import { pick } from '../../../utils/enum'
import { slugify, str } from '../../../utils/validate'
import { ensureSeoSchema, postCanonicalPath, recordRedirect } from '../../../utils/seo'
import { enqueueContentChange } from '../../../utils/webmaster'

const boolInt = (v: unknown, fallback = 1) => v === undefined || v === null ? fallback : (v === false || v === 0 || v === '0' ? 0 : 1)

export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const id = intParam(event, 'id')
  const body = await readBody<Record<string, unknown>>(event)
  ensureSeoSchema()
  const db = useDb()
  const existing = db.prepare(
    `SELECT p.id, p.slug, p.board, p.collection_id, p.series_id, p.canonical_path,
            p.seo_title, p.seo_description, p.social_image, p.indexable, c.slug AS collection_slug
     FROM posts p LEFT JOIN collections c ON c.id = p.collection_id WHERE p.id = ?`,
  ).get(id) as any
  if (!existing) throw createError({ statusCode: 404, message: '文章不存在' })
  const oldPath = postCanonicalPath(existing)
  const title = str(body?.title, '标题', { required: true, max: 200 })
  const slug = slugify(str(body?.slug, '地址', { max: 60 }) || title)
  if (db.prepare('SELECT id FROM posts WHERE slug = ? AND id <> ?').get(slug, id))
    throw createError({ statusCode: 409, message: `地址 ${slug} 已被占用` })
  const { seriesId, collectionId } = resolvePostSeries(body, Number(body?.collection_id) || null, db, existing.series_id)
  const board = pick(body?.board, BOARDS, 'wiki' as Board)
  const keep = (key: string, label: string, max: number) => body?.[key] === undefined ? (existing[key] ?? '') : str(body?.[key], label, { max })
  const canonical_path = keep('canonical_path', '规范地址', 300)
  if (canonical_path && !canonical_path.startsWith('/')) throw createError({ statusCode: 400, message: '规范地址须以 / 开头' })
  db.prepare(
    `UPDATE posts SET slug = ?, title = ?, summary = ?, board = ?, category_id = ?, collection_id = ?, series_id = ?,
       type = ?, access = ?, price = ?, preview = ?, body = ?, media_url = ?, cover = ?, duration = ?,
       preview_seconds = ?, status = ?, chapter_no = ?,
       seo_title = ?, seo_description = ?, social_image = ?, canonical_path = ?, indexable = ?,
       updated_at = datetime('now') WHERE id = ?`,
  ).run(
    slug, title,
    str(body?.summary, '摘要', { max: 400 }),
    board,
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
    Math.max(0, Number(body?.chapter_no ?? body?.chapterNo) || 0),
    keep('seo_title', '搜索标题', 200),
    keep('seo_description', '搜索描述', 500),
    keep('social_image', '分享图', 1000),
    canonical_path,
    boolInt(body?.indexable, existing.indexable ?? 1),
    id,
  )
  const coll = collectionId ? db.prepare('SELECT slug FROM collections WHERE id = ?').get(collectionId) as any : null
  const newPath = postCanonicalPath({ slug, board, canonical_path, collection_slug: coll?.slug ?? null })
  if (oldPath !== newPath) recordRedirect(oldPath, newPath)
  enqueueContentChange('post', id, 'updated', oldPath)
  return db.prepare('SELECT id, slug, title, collection_id, series_id FROM posts WHERE id = ?').get(id)
})
