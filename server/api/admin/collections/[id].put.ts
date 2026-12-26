import { COLLECTION_KINDS, BOARDS, ACCESSES, type CollectionKind, type Board, type Access } from '../../../utils/content'
import { pick } from '../../../utils/enum'
import { slugify, str } from '../../../utils/validate'
import { collectionCanonicalPath, ensureSeoSchema, postCanonicalPath, recordRedirect } from '../../../utils/seo'
import { enqueueContentChange } from '../../../utils/webmaster'

const boolInt = (v: unknown, fallback = 1) => v === undefined || v === null ? fallback : (v === false || v === 0 || v === '0' ? 0 : 1)

export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const id = intParam(event, 'id')
  const body = await readBody<Record<string, unknown>>(event)
  ensureSeoSchema()
  const db = useDb()
  const existing = db.prepare('SELECT id, slug, board, canonical_path, summary, seo_title, seo_description, social_image, indexable FROM collections WHERE id = ?').get(id) as any
  if (!existing) throw createError({ statusCode: 404, message: '合集不存在' })
  const title = str(body?.title, '标题', { required: true, max: 80 })
  const slug = slugify(str(body?.slug, '地址', { max: 60 }) || title)
  if (db.prepare('SELECT id FROM collections WHERE slug = ? AND id <> ?').get(slug, id))
    throw createError({ statusCode: 409, message: `地址 ${slug} 已被占用` })
  const board = pick(body?.board, BOARDS, 'wiki' as Board)
  const keep = (key: string, label: string, max: number) => body?.[key] === undefined ? (existing[key] ?? '') : str(body?.[key], label, { max })
  const canonical_path = keep('canonical_path', '规范地址', 300)
  if (canonical_path && !canonical_path.startsWith('/')) throw createError({ statusCode: 400, message: '规范地址须以 / 开头' })
  const oldPosts = db.prepare('SELECT slug, board, canonical_path FROM posts WHERE collection_id = ?').all(id) as any[]
  db.prepare(
    `UPDATE collections SET slug = ?, title = ?, subtitle = ?, cover = ?, kind = ?, board = ?,
       access = ?, price = ?, status = ?, summary = ?,
       seo_title = ?, seo_description = ?, social_image = ?, canonical_path = ?, indexable = ?,
       updated_at = datetime('now') WHERE id = ?`,
  ).run(
    slug, title,
    str(body?.subtitle, '副标题', { max: 200 }),
    str(body?.cover, '封面', { max: 500 }),
    pick(body?.kind, COLLECTION_KINDS, 'collection' as CollectionKind),
    board,
    pick(body?.access, ACCESSES, 'free' as Access),
    Math.max(0, Number(body?.price) || 0),
    str(body?.status, '状态', { max: 20 }) || 'published',
    keep('summary', '摘要', 500),
    keep('seo_title', '搜索标题', 200),
    keep('seo_description', '搜索描述', 500),
    keep('social_image', '分享图', 1000),
    canonical_path,
    boolInt(body?.indexable, existing.indexable ?? 1),
    id,
  )
  const oldPath = collectionCanonicalPath(existing)
  const newPath = collectionCanonicalPath({ slug, board, canonical_path })
  if (oldPath !== newPath) recordRedirect(oldPath, newPath)
  if (existing.slug !== slug || existing.board !== board) {
    for (const p of oldPosts) {
      const before = postCanonicalPath({ ...p, collection_slug: existing.slug })
      const after = postCanonicalPath({ ...p, board: p.board, collection_slug: slug })
      if (before !== after) recordRedirect(before, after)
    }
  }
  enqueueContentChange('collection', id, 'updated', oldPath)
  return db.prepare('SELECT id, slug, title FROM collections WHERE id = ?').get(id)
})
