import { listPosts, type Board, type PostType } from '../../../utils/content'

export default defineEventHandler((event) => {
  requireAdmin(event)
  const q = getQuery(event)
  return listPosts({
    board: (q.board as Board) || undefined,
    collection: (q.collection as string) || undefined,
    series: (q.series as string) || undefined,
    seriesId: Number(q.seriesId) || undefined,
    category: (q.category as string) || undefined,
    type: (q.type as PostType) || undefined,
    status: (q.status as string) || undefined,
  })
})
