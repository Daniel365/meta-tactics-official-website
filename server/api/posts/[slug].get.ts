import { getPostBySlug, getCollectionById, getSeriesById, effectiveAccess, buildPreview, hasEntitlement } from '../../utils/content'
import { buyerKey } from '../../utils/buyer'
import { currentUser, hasUserEntitlement } from '../../utils/identity'
import { postCanonicalPath } from '../../utils/seo'

/** 文章详情（付费墙核心）：付费未解锁只给元数据+截断 preview，正文/媒体源不下发。字段全下划线。 */
export default defineEventHandler((event) => {
  const slug = getRouterParam(event, 'slug') as string
  const post = getPostBySlug(slug) as any
  if (!post || post.status !== 'published') throw createError({ statusCode: 404, message: '文章不存在' })
  const coll = post.collection_id ? getCollectionById(post.collection_id) as any : undefined
  const series = post.series_id ? getSeriesById(post.series_id) : undefined
  const ea = effectiveAccess(post)
  const user = currentUser(event)
  const key = buyerKey(event)
  const unlocked = ea.paid
    ? Boolean((user && hasUserEntitlement(user.id, post)) || (key && hasEntitlement(key, post)))
    : true
  const base = {
    id: post.id, slug: post.slug, title: post.title, summary: post.summary,
    board: post.board, type: post.type, access: post.access,
    effective_access: ea.paid ? 'paid' : 'free', paid_source: ea.source,
    price: post.price, cover: post.cover, duration: post.duration,
    preview_seconds: post.preview_seconds, chapter_no: post.chapter_no,
    category_id: post.category_id, collection_id: post.collection_id,
    collection: coll ? { slug: coll.slug, title: coll.title, access: coll.access, price: coll.price } : null,
    series_id: post.series_id,
    series: series && series.status === 'published' ? { id: series.id, slug: series.slug, title: series.title, subtitle: series.subtitle } : null,
    seo_title: post.seo_title || '', seo_description: post.seo_description || '',
    social_image: post.social_image || '', canonical_path: postCanonicalPath({ ...post, collection_slug: coll?.slug ?? null }),
    published_at: post.published_at ?? null, updated_at: post.updated_at,
    indexable: post.indexable !== 0, unlocked,
  }
  if (unlocked) return { ...base, body: post.body, media_url: post.media_url, paywall: null }
  const preview = post.preview || (post.type === 'article' ? buildPreview(post.body) : '')
  return {
    ...base, body: '', media_url: '', preview,
    paywall: {
      post_price: post.price,
      collection: coll && coll.access === 'paid' ? { slug: coll.slug, title: coll.title, price: coll.price } : null,
      hint: user ? '当前账号未解锁本篇，购买后自动开通' : '登录后购买，权益归账号所有',
      login_required: !user,
    },
  }
})
