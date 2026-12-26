import { llmsTxt } from '../utils/seo'
export default defineEventHandler((event) => { setHeader(event, 'content-type', 'text/plain; charset=utf-8'); return llmsTxt(getRequestURL(event).origin) })
