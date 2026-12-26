import { getPostBySlug } from '../../utils/content'
import { currentUser, hasUserEntitlement } from '../../utils/identity'

/** 解锁后取全文：只认注册用户 user_id 权益（无凭证邮箱）。 */
export default defineEventHandler((event) => {
  const slug = getRouterParam(event, 'slug') as string
  const post = getPostBySlug(slug)
  if (!post || post.status !== 'published') throw createError({ statusCode: 404, message: '文章不存在' })
  const user = currentUser(event)
  if (!user) throw createError({ statusCode: 401, message: '请先登录' })
  if (!hasUserEntitlement(user.id, post)) throw createError({ statusCode: 403, message: '尚未解锁该内容' })
  return {
    slug: post.slug, title: post.title, type: post.type, body: post.body,
    media_url: post.media_url, duration: post.duration,
  }
})
