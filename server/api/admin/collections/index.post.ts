import { COLLECTION_KINDS, BOARDS, ACCESSES, type CollectionKind, type Board, type Access } from '../../../utils/content'
import { pick } from '../../../utils/enum'
import { slugify, str } from '../../../utils/validate'


export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const body = await readBody<Record<string, unknown>>(event)
  const db = useDb()
  const title = str(body?.title, '标题', { required: true, max: 80 })
  let slug = slugify(str(body?.slug, '地址', { max: 60 }) || title)
  if (db.prepare('SELECT id FROM collections WHERE slug = ?').get(slug))
    slug = `${slug}-${Date.now().toString(36).slice(-4)}`
  const kind = pick(body?.kind, COLLECTION_KINDS, 'collection' as CollectionKind)
  const board = pick(body?.board, BOARDS, 'wiki' as Board)
  const access = pick(body?.access, ACCESSES, 'free' as Access)
  const price = Math.max(0, Number(body?.price) || 0)
  const sort = (db.prepare('SELECT COALESCE(MAX(sort), 0) + 1 AS n FROM collections').get() as { n: number }).n
  const r = db
    .prepare(
      `INSERT INTO collections(slug, title, subtitle, cover, kind, board, access, price, sort, status)
       VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      slug,
      title,
      str(body?.subtitle, '副标题', { max: 200 }),
      str(body?.cover, '封面', { max: 500 }),
      kind,
      board,
      access,
      price,
      sort,
      str(body?.status, '状态', { max: 20 }) || 'published',
    )
  return { id: Number(r.lastInsertRowid), slug }
})
