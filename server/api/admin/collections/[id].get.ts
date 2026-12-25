import { getCollectionById, listSeries } from '../../../utils/content'

export default defineEventHandler((event) => {
  requireAdmin(event)
  const id = intParam(event, 'id')
  const c = getCollectionById(id)
  if (!c) throw createError({ statusCode: 404, message: '合集不存在' })
  const toc = useDb()
    .prepare(
      `SELECT p.id, p.slug, p.title, p.type, p.access, p.status, p.sort, p.chapter_no, p.series_id
       FROM posts p WHERE p.collection_id = ? ORDER BY p.sort, p.id`,
    )
    .all(id)
  return { ...c, posts: toc, series: listSeries({ collectionId: id }) }
})
