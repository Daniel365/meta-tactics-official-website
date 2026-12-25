import { getPostBySlug, getCollectionById, getSeriesById, effectiveAccess, buildPreview, hasEntitlement } from '../../utils/content'
import { buyerKey } from '../../utils/buyer'

/**
 * 文章详情（付费墙核心）。
 *
 * 免费：返回全文 / 媒体源。
 * 付费：只返回元数据 + 服务端截断的 preview；body 与 media_url 一律不下发，
 *       完整内容必须走 /api/paid/:slug 校验 entitlement。
 * 已解锁：直接返回全文，前端无需再跳转。
 */
export default defineEventHandler((event) => {
  const slug = getRouterParam(event, 'slug') as string
  const post = getPostBySlug(slug)
  if (!post || post.status !== 'published') throw createError({ statusCode: 404, message: '文章不存在' })

  const coll = post.collection_id ? getCollectionById(post.collection_id) : undefined
  const series = post.series_id ? getSeriesById(post.series_id) : undefined
  const ea = effectiveAccess(post)
  const key = buyerKey(event)
  const unlocked = ea.paid ? (key ? hasEntitlement(key, post) : false) : true

  const base = {
    id: post.id,
    slug: post.slug,
    title: post.title,
    summary: post.summary,
    board: post.board,
    type: post.type,
    access: post.access,
    effectiveAccess: ea.paid ? 'paid' : 'free',
    paidSource: ea.source,
    price: post.price,
    cover: post.cover,
    duration: post.duration,
    previewSeconds: post.preview_seconds,
    chapterNo: post.chapter_no,
    categoryId: post.category_id,
    collectionId: post.collection_id,
    collection: coll ? { slug: coll.slug, title: coll.title, access: coll.access, price: coll.price } : null,
    seriesId: post.series_id,
    series: series && series.status === 'published' ? { id: series.id, slug: series.slug, title: series.title, subtitle: series.subtitle } : null,
    updatedAt: post.updated_at,
    unlocked,
  }

  if (unlocked) {
    return { ...base, body: post.body, mediaUrl: post.media_url, paywall: null }
  }

  // 付费且未解锁：正文截断，媒体源不给
  const preview = post.preview || (post.type === 'article' ? buildPreview(post.body) : '')
  return {
    ...base,
    body: '',
    mediaUrl: '',
    preview,
    previewSeconds: post.preview_seconds,
    paywall: {
      // 能买什么：单篇（price>0）或整个合集
      postPrice: post.price,
      collection: coll && coll.access === 'paid' ? { slug: coll.slug, title: coll.title, price: coll.price } : null,
      hint: key ? '当前凭证未解锁本篇，可联系管理员开通' : '输入购买凭证后查看完整内容',
    },
  }
})
