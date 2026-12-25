import { listSeries } from '../../../utils/content'

/** 后台系列列表（全部状态，含章数）：可按 ?collectionId= 或 ?collection=<合集 slug> 过滤 */
export default defineEventHandler((event) => {
  requireAdmin(event)
  const q = getQuery(event)
  return listSeries({
    collectionId: Number(q.collectionId) || undefined,
    collection: (q.collection as string) || undefined,
  })
})
