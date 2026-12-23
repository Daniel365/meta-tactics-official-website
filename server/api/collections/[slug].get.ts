import { getCollectionBySlug, collectionToc } from '../../utils/content'

/** 合集详情：简介 + 有序目录（每章带 access / type / 时长 / effectiveAccess） */
export default defineEventHandler((event) => {
  const slug = getRouterParam(event, 'slug') as string
  const c = getCollectionBySlug(slug)
  if (!c || c.status !== 'published') throw createError({ statusCode: 404, message: '合集不存在' })

  // collectionToc 不返回 collection_id，所以 effectiveAccess() 在这里用不了
  // （它的合集分支会因 collection_id 缺失而被跳过，导致整部合集都被判成免费）。
  // 这里已知合集本身，直接按「自身付费 / 售价>0 / 合集付费」就地判定。
  const toc = (collectionToc(c.id) as any[]).map((p) => ({
    ...p,
    effectiveAccess:
      p.access === 'paid' || (p.price ?? 0) > 0 || c.access === 'paid' ? 'paid' : 'free',
  }))
  const chars = toc.reduce((n, p) => n + (p.chars || 0), 0)
  const duration = toc.reduce((n, p) => n + (p.duration || 0), 0)
  return {
    ...c,
    posts: toc,
    postCount: toc.length,
    minutes: Math.max(1, Math.round(chars / 500)),
    duration,
  }
})
