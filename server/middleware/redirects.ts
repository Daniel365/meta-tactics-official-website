import { findRedirect } from '../utils/seo'

/** slug 变更 301 读端：只处理前台 GET 页面，接口与静态资源不跳。 */
export default defineEventHandler((event) => {
  if (event.method !== 'GET') return
  const url = getRequestURL(event)
  const path = url.pathname
  if (path.startsWith('/api/') || path.startsWith('/admin') || path.startsWith('/_nuxt/') || /\.[a-z0-9]+$/i.test(path)) return
  try {
    const row = findRedirect(path)
    if (row && row.new_path !== path) {
      return sendRedirect(event, `${row.new_path}${url.search}`, row.status_code || 301)
    }
  } catch { /* 重定向表异常不挡正常页面 */ }
})
