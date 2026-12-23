import { getPostById, listPublications } from '../../../utils/content'

export default defineEventHandler((event) => {
  requireAdmin(event)
  const id = intParam(event, 'id')
  const p = getPostById(id)
  if (!p) throw createError({ statusCode: 404, message: '文章不存在' })
  return { ...p, publications: listPublications(id) }
})
