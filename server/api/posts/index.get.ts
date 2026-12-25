import { listPosts, type Board, type PostType } from '../../utils/content'

/** 公开文章流：只出 published 的元数据，正文永远不带（详情接口才决定给全文还是试看） */
export default defineEventHandler((event) => {
  const q = getQuery(event)
  const rows = listPosts({
    board: (q.board as Board) || undefined,
    collection: (q.collection as string) || undefined,
    // 系列过滤：series=<系列 slug> 或 seriesId=<系列 id>，按系列内 chapter_no 排序
    series: (q.series as string) || undefined,
    seriesId: Number(q.seriesId) || undefined,
    category: (q.category as string) || undefined,
    type: (q.type as PostType) || undefined,
    status: 'published',
  }) as any[]
  // 元数据接口：去掉正文/媒体源，只留摘要，避免列表页就能拿到付费内容
  return rows.map((p) => {
    const { body, media_url, preview, ...meta } = p
    return { ...meta, hasPreview: !!preview, minutes: Math.max(1, Math.round((p.chars || 0) / 500)) }
  })
})
