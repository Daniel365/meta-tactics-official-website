import { BOARDS, POST_TYPES, ACCESSES, POST_STATUSES, type Board, type PostType, type Access, type PostStatus } from '../../../utils/content'
import { pick } from '../../../utils/enum'
import { slugify, str } from '../../../utils/validate'

export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const id = intParam(event, 'id')
  const body = await readBody<Record<string, unknown>>(event)
  const db = useDb()
  if (!db.prepare('SELECT id FROM posts WHERE id = ?').get(id))
    throw createError({ statusCode: 404, message: '文章不存在' })
  const title = str(body?.title, '标题', { required: true, max: 200 })
  const slug = slugify(str(body?.slug, '地址', { max: 60 }) || title)
  if (db.prepare('SELECT id FROM posts WHERE slug = ? AND id <> ?').get(slug, id))
    throw createError({ statusCode: 409, message: `地址 ${slug} 已被占用` })
  db.prepare(
    `UPDATE posts SET slug = ?, title = ?, summary = ?, board = ?, category_id = ?, collection_id = ?,
       type = ?, access = ?, price = ?, preview = ?, body = ?, media_url = ?, cover = ?, duration = ?,
       preview_seconds = ?, status = ?, chapter_no = ?, updated_at = datetime('now') WHERE id = ?`,
  ).run(
    slug,
    title,
    str(body?.summary, '摘要', { max: 400 }),
    pick(body?.board, BOARDS, 'wiki' as Board),
    Number(body?.categoryId) || null,
    Number(body?.collectionId) || null,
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
    Math.max(0, Number(body?.chapterNo) || 0),
    id,
  )
  return db.prepare('SELECT id, slug, title FROM posts WHERE id = ?').get(id)
})
