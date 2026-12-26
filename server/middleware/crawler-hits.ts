import { botName } from '../utils/analytics'
import { recordCrawlerHit } from '../utils/webmaster'

/** 爬虫逐路径抓取记录：只记已知爬虫的公开路径/状态码/耗时，不记 IP，不与人类访客混算。 */
export default defineEventHandler((event) => {
  if (event.method !== 'GET') return
  const path = getRequestURL(event).pathname
  if (path.startsWith('/api/') || path.startsWith('/admin') || path.startsWith('/_nuxt')) return
  const bot = botName(getHeader(event, 'user-agent') || '')
  if (!bot) return
  const started = Date.now()
  event.node.res.once('finish', () => {
    recordCrawlerHit(bot, path, event.node.res.statusCode || 0, Date.now() - started)
  })
})
