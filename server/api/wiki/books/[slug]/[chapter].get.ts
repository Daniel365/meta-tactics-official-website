import { getBookBySlug, getChapter, listChapters, useDb } from '../../../../utils/db'
import { effectiveAccess, getPostById, hasEntitlement } from '../../../../utils/content'
import { buyerKey } from '../../../../utils/buyer'
import { currentUser, hasUserEntitlement } from '../../../../utils/identity'

/** O0 止血：旧章节直读必须查 published + 隐藏 + 付费，未解锁不下发全文。 */
const WIKI_HIDDEN_SLUGS = new Set([
  'zhiguang', 'sop-199', 'operator-plan', 'traffic-basics', 'redbook-series',
  'private-domain-manual', 'private-domain-camp', 'redbook-traffic',
])
export default defineEventHandler(async (event) => {
  const slug = getRouterParam(event, 'slug') as string
  const chapterId = Number(getRouterParam(event, 'chapter'))
  const book = getBookBySlug(slug) as any
  if (!book || book.published !== 1 || WIKI_HIDDEN_SLUGS.has(book.slug) || /知光|共创199|共创操盘/.test(`${book.title ?? ''} ${book.subtitle ?? ''}`)) {
    throw createError({ statusCode: 404, message: '知识库不存在' })
  }
  const chapter = getChapter(book.id, chapterId)
  if (!chapter || /知光/.test(String(chapter.title ?? ''))) {
    throw createError({ statusCode: 404, message: '章节不存在' })
  }
  // 对应新模型文章若付费/隐藏，未解锁只给 403，不下发全文
  const legacy = useDb().prepare('SELECT id FROM posts WHERE legacy_chapter_id = ? LIMIT 1').get(chapter.id) as { id: number } | undefined
  if (legacy) {
    const post = getPostById(legacy.id)
    if (post && post.status !== 'published') throw createError({ statusCode: 404, message: '章节不存在' })
    if (post && effectiveAccess(post).paid) {
      const user = currentUser(event)
      const key = buyerKey(event)
      const unlocked = (user && hasUserEntitlement(user.id, post)) || (key && hasEntitlement(key, post))
      if (!unlocked) throw createError({ statusCode: 403, message: '该内容为付费内容，请登录购买后查看' })
    }
  }
  const { marked, Renderer } = await import('marked')
  const outline = mdOutline(chapter.md)
  let h = 0
  const renderer = new Renderer()
  renderer.heading = function ({ tokens, depth }: any) {
    const text = this.parser.parseInline(tokens)
    if (depth > 3) return `<h${depth}>${text}</h${depth}>\n`
    const item = outline[h] ?? { id: `h-${h + 1}`, text: '', level: depth }
    h++
    return `<h${depth} id="${item.id}">${text}</h${depth}>\n`
  }
  const html = await marked.parse(chapter.md, { gfm: true, breaks: true, renderer })
  const all = listChapters(book.id) as { id: number; title: string; position: number }[]
  const idx = all.findIndex((c) => c.id === chapter.id)
  const { md: _md, ...chapter_public } = chapter as typeof chapter & { md?: string }
  return {
    book,
    chapter: { ...chapter_public, html, outline },
    prev: idx > 0 ? all[idx - 1] : null,
    next: idx < all.length - 1 ? all[idx + 1] : null,
    index: idx,
    total: all.length,
  }
})
