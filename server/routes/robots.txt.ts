import { robotsTxt } from '../utils/seo'
export default defineEventHandler((event) => { setHeader(event, 'content-type', 'text/plain; charset=utf-8'); return robotsTxt(getRequestURL(event).origin) })
