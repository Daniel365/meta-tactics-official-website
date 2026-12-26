
import { getCollectionBySlug, collectionToc, listSeries } from '../../utils/content'
import { issueCheckoutEntry } from '../../utils/payment-checkout'

/** 合集详情：简介 + 有序目录（每章带 access / type / 时长 / effectiveAccess）。
 * 章程 v5 三级目录：series 分组（系列 → 章）+ ungrouped（直挂合集根的章）；
 * posts 平铺保留兼容旧前端，顺序已按系列序、系列内章序排。 */
export default defineEventHandler((event) => {
  const slug = getRouterParam(event, 'slug') as string
  const c = getCollectionBySlug(slug)
  if (!c || c.status !== 'published') throw createError({ statusCode: 404, message: '合集不存在' })

  // collectionToc 不返回 collection_id，所以 effectiveAccess() 在这里用不了
  // （它的合集分支会因 collection_id 缺失而被跳过，导致整部合集都被判成免费）。
  // 这里已知合集本身，直接按「自身付费 / 售价>0 / 合集付费」就地判定（series 不参与付费）。
  const toc = (collectionToc(c.id) as any[]).map((p) => ({
    ...p,
    effective_access:
      p.access === 'paid' || (p.price ?? 0) > 0 || c.access === 'paid' ? 'paid' : 'free',
  }))
  const chars = toc.reduce((n, p) => n + (p.chars || 0), 0)
  const duration = toc.reduce((n, p) => n + (p.duration || 0), 0)
  const seriesRows = listSeries({ collectionId: c.id, publishedOnly: true }) as any[]
  const publishedSeriesIds = new Set(seriesRows.map((x) => x.id))
  const series = seriesRows.map((x) => {
    const posts = toc.filter((post) => post.series_id === x.id)
    return { ...x, posts, post_count: posts.length }
  })
  // 无系列、或所属系列未发布的章进 ungrouped，不丢章
  const ungrouped = toc.filter((post) => !post.series_id || !publishedSeriesIds.has(post.series_id))
  return {
    ...c,
    checkout_entry: c.access === 'paid' && c.price > 0 ? {
      intent_type: 'paid_collection', collection_id: String(c.id),
      ...issueCheckoutEntry(event, {
        entry_source: 'collection_detail_purchase', intent_type: 'paid_collection',
        subject_type: 'collection', subject_id: c.id,
      }),
    } : null,
    posts: toc,
    series,
    ungrouped,
    post_count: toc.length,
    minutes: Math.max(1, Math.round(chars / 500)),
    duration,
  }
})
