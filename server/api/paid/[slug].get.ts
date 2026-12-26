import { getPostBySlug, hasEntitlement, listEntitlements } from '../../utils/content'
import { buyerKey } from '../../utils/buyer'
import { currentUser, hasUserEntitlement } from '../../utils/identity'

/** 解锁后取全文：注册用户权益或历史凭证权益任一通过才下发。 */
export default defineEventHandler((event) => {
  const slug = getRouterParam(event, 'slug') as string
  const post = getPostBySlug(slug)
  if (!post || post.status !== 'published') throw createError({ statusCode: 404, message: '文章不存在' })
  const user = currentUser(event)
  const key = buyerKey(event)
  const unlocked = Boolean((user && hasUserEntitlement(user.id, post)) || (key && hasEntitlement(key, post)))
  if (!unlocked) throw createError({ statusCode: user || key ? 403 : 401, message: user || key ? '尚未解锁该内容' : '请先登录' })
  return {
    slug: post.slug, title: post.title, type: post.type, body: post.body,
    media_url: post.media_url, duration: post.duration,
    expires_hint: key ? ((listEntitlements(key) as any[]).find((e) => e.expires_at)?.expires_at ?? null) : null,
  }
})
