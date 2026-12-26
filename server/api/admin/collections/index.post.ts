import { COLLECTION_KINDS, BOARDS, ACCESSES, type CollectionKind, type Board, type Access } from '../../../utils/content'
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
  const title = str(body?.title, '标题', { required: true, max: 80 })
  let slug = slugify(str(body?.slug, '地址', { max: 60 }) || title)
  if (db.prepare('SELECT id FROM collections WHERE slug = ?').get(slug))
    slug = `${slug}-${Date.now().toString(36).slice(-4)}`
  const canonical_path = str(body?.canonical_path, '规范地址', { max: 300 })
  if (canonical_path && !canonical_path.startsWith('/')) throw createError({ statusCode: 400, message: '规范地址须以 / 开头' })
  const sort = (db.prepare('SELECT COALESCE(MAX(sort), 0) + 1 AS n FROM collections').get() as { n: number }).n
  const r = db.prepare(
    `INSERT INTO collections(slug, title, subtitle, cover, kind, board, access, price, sort, status,
                             summary, seo_title, seo_description, social_image, canonical_path, indexable)
     VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    slug, title,
    str(body?.subtitle, '副标题', { max: 200 }),
    str(body?.cover, '封面', { max: 500 }),
    pick(body?.kind, COLLECTION_KINDS, 'collection' as CollectionKind),
    pick(body?.board, BOARDS, 'wiki' as Board),
    pick(body?.access, ACCESSES, 'free' as Access),
    Math.max(0, Number(body?.price) || 0),
    sort,
    str(body?.status, '状态', { max: 20 }) || 'published',
    str(body?.summary, '摘要', { max: 500 }),
    str(body?.seo_title, '搜索标题', { max: 200 }),
    str(body?.seo_description, '搜索描述', { max: 500 }),
    str(body?.social_image, '分享图', { max: 1000 }),
    canonical_path,
    boolInt(body?.indexable),
  )
  const id = Number(r.lastInsertRowid)
  enqueueContentChange('collection', id, 'created')
  return { id, slug }
})
