import { cfgString } from '../utils/config'

/** IndexNow keyLocation 文件：协议要求 key 公开可读；未配置时 404，不假装已启用。 */
export default defineEventHandler((event) => {
  let key = ''
  try { key = cfgString('seo.indexnow_key') || '' } catch {}
  if (!key) throw createError({ statusCode: 404, message: 'IndexNow 未配置' })
  setHeader(event, 'content-type', 'text/plain; charset=utf-8')
  return key
})
