import { feedXml } from '../utils/seo'
export default defineEventHandler((event) => { setHeader(event, 'content-type', 'application/rss+xml; charset=utf-8'); return feedXml(getRequestURL(event).origin) })
