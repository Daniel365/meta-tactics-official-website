import { getSeriesById } from '../../../utils/content'

/** 系列详情 + 系列内目录（全部状态，按章序） */
export default defineEventHandler((event) => {
  requireAdmin(event)
  const id = intParam(event, 'id')
  const series = getSeriesById(id)
  if (!series) throw createError({ statusCode: 404, message: '系列不存在' })
  const posts = useDb()
    .prepare(
      `SELECT p.id, p.slug, p.title, p.type, p.access, p.status, p.sort, p.chapter_no, p.series_id
       FROM posts p WHERE p.series_id = ? ORDER BY p.chapter_no, p.sort, p.id`,
    )
    .all(id)
  return { ...series, posts, post_count: posts.length }
})
