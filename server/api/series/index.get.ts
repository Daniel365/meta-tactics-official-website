import { listSeries } from '../../utils/content'

/** 公开系列列表：只出 published，可按 ?collection=<合集 slug> 或 ?collectionId= 过滤 */
export default defineEventHandler((event) => {
  const q = getQuery(event)
  return listSeries({
    collection: (q.collection as string) || undefined,
    collectionId: Number(q.collectionId) || undefined,
    publishedOnly: true,
  })
})
