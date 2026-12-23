import { getPostBySlug, hasEntitlement, listEntitlements } from '../../utils/content'
import { requireBuyer } from '../../utils/buyer'

/** 解锁后取全文 / 媒体源。校验 entitlement 通过才下发，这是唯一的付费内容出口。 */
export default defineEventHandler((event) => {
  const key = requireBuyer(event)
  const slug = getRouterParam(event, 'slug') as string
  const post = getPostBySlug(slug)
  if (!post || post.status !== 'published') throw createError({ statusCode: 404, message: '文章不存在' })

  if (!hasEntitlement(key, post)) {
    throw createError({ statusCode: 403, message: '尚未解锁该内容' })
  }
  return {
    slug: post.slug,
    title: post.title,
    type: post.type,
    body: post.body,
    mediaUrl: post.media_url,
    duration: post.duration,
    expiresHint: (listEntitlements(key) as any[]).find((e) => e.expiresAt)?.expiresAt ?? null,
  }
})
