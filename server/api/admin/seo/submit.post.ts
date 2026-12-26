import { requireAdmin } from '../../../utils/auth'
import { submitIndexing } from '../../../utils/seo'

/** 收录提交：域名未就绪返回 409 blocked 且不外发；就绪后按渠道推送并留回执。 */
export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const b = await readBody(event).catch(() => ({}))
  const channel = String(b?.channel ?? '').trim().toLowerCase()
  if (!['baidu', 'google', 'bing', 'indexnow'].includes(channel)) {
    throw createError({ statusCode: 400, message: 'channel 须为 baidu/google/bing/indexnow' })
  }
  const result = await submitIndexing(channel)
  if (result.blocked) setResponseStatus(event, 409)
  return result
})
