import { sitemapSectionXml } from '../../utils/seo'

export default defineEventHandler((event) => {
  const fromParam = String(getRouterParam(event, 'section') || '').replace(/\.xml$/, '')
  const fromPath = getRequestURL(event).pathname.split('/').pop()?.replace(/\.xml$/, '') || ''
  const section = ['pages', 'collections', 'posts'].includes(fromParam) ? fromParam : fromPath
  if (!['pages', 'collections', 'posts'].includes(section)) {
    throw createError({ statusCode: 404, message: 'sitemap section not found' })
  }
  setHeader(event, 'content-type', 'application/xml; charset=utf-8')
  return sitemapSectionXml(section, getRequestURL(event).origin)
})
