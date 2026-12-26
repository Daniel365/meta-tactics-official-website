/**
 * 章程 v5 P5/P7 前端兼容适配层。
 *
 * 后端契约（定版）：
 *   GET /api/collections/:slug  → 合集 + series 分组 + 每章 access/type/series_id
 *   GET /api/posts?board=tech&category= → 单篇流水
 *
 * 但上线顺序上前端可能先于后端 series 字段落地，所以这里同时兼容：
 *   1. { series: [{ id, title, sort, posts: [...] }], posts: [...] }   分组 + 平铺并存
 *   2. { series: [{ ..., posts: [...] }] }                            只有分组嵌套
 *   3. { posts: [{ series_id, series_title? / series: {id,title} }] } 只有平铺带 series_id
 *   4. { posts: [...] } / { chapters: [...] }                         旧行为（series_id 全空）
 *   5. 直接传章节数组
 * 字段别名一并收口：series_id/series_id、chapter_no/chapter_no/position、
 * effective_access/effective_access/access、posts/chapters/items。
 * series_id 为空的章归入「未分组」组且不渲染系列头，走旧平铺行为。
 */

type Raw = Record<string, any>

export type TocChapter = Raw & {
  id: number | string
  slug?: string
  title: string
  type: string
  effective_access: string
  chapter_no: number | null
  duration: number
  series_id: number | string | null
  series_title: string | null
  /** 在全合集阅读顺序（flat）中的下标，上一章/下一章跨系列衔接靠它 */
  flatIndex: number
}

export type SeriesGroup = {
  key: string
  series_id: number | string | null
  slug: string | null
  title: string | null
  subtitle: string
  sort: number
  isUngrouped: boolean
  chapters: TocChapter[]
}

export type GroupedToc = {
  groups: SeriesGroup[]
  /** 全合集阅读顺序：系列内按章序、系列间按系列序，未分组章按其原位置衔接 */
  flat: TocChapter[]
  hasSeries: boolean
}

function asArray(v: unknown): Raw[] {
  return Array.isArray(v) ? (v as Raw[]) : []
}

function num(v: unknown): number | null {
  const n = Number(v)
  return v === null || v === undefined || v === '' || Number.isNaN(n) ? null : n
}

/** 把一章的各种字段别名收口成 TocChapter，原字段全部保留（页面旧逻辑可继续用） */
export function normalizeTocChapter(raw: Raw, seriesHint?: Raw | null): TocChapter {
  const seriesObj = (raw.series && typeof raw.series === 'object' ? raw.series : null) as Raw | null
  const series_id =
    raw.series_id ?? raw.series_id ?? seriesObj?.id ?? seriesHint?.id ?? null
  const series_title =
    raw.series_title ?? raw.series_title ?? seriesObj?.title ?? seriesHint?.title ?? null
  return {
    ...raw,
    id: raw.id ?? raw.slug ?? raw.title,
    slug: raw.slug ?? undefined,
    title: String(raw.title ?? ''),
    type: String(raw.type ?? 'article'),
    effective_access: String(raw.effective_access ?? raw.effective_access ?? raw.access ?? 'free'),
    chapter_no: num(raw.chapter_no ?? raw.chapter_no ?? raw.position),
    duration: num(raw.duration) ?? 0,
    series_id: series_id === '' ? null : series_id,
    series_title: series_title ? String(series_title) : null,
    flatIndex: 0,
  }
}

function seriesListOf(raw: Raw): Raw[] {
  return asArray(raw.series ?? raw.seriesGroups ?? raw.groups)
}

function chaptersOf(raw: Raw): Raw[] {
  return asArray(raw.posts ?? raw.chapters ?? raw.items)
}

/**
 * 合集目录三级分组：合集（调用方）→ 系列组 → 章。
 * 平铺 posts 存在时以其顺序为阅读顺序（后端已按系列序+章序排好），
 * 组按首次出现排序；只有嵌套 series 时按 series.sort 展开。
 */
export function groupChaptersBySeries(input: Raw | Raw[] | null | undefined): GroupedToc {
  if (!input) return { groups: [], flat: [], hasSeries: false }
  const raw: Raw = Array.isArray(input) ? { posts: input } : input
  const seriesMeta = seriesListOf(raw)
  const metaById = new Map<string, Raw>()
  for (const s of seriesMeta) {
    if (s.id !== undefined && s.id !== null) metaById.set(String(s.id), s)
    if (s.slug) metaById.set(`slug:${s.slug}`, s)
  }

  let flat: TocChapter[] = []
  const flatRaw = chaptersOf(raw)
  if (flatRaw.length) {
    flat = flatRaw.map((c) => normalizeTocChapter(c))
  } else if (seriesMeta.length) {
    const ordered = [...seriesMeta].sort((a, b) => (num(a.sort) ?? 0) - (num(b.sort) ?? 0))
    for (const s of ordered) {
      for (const c of chaptersOf(s)) flat.push(normalizeTocChapter(c, s))
    }
    // 嵌套形态下未分组章可能挂在 ungrouped/rootPosts 上
    for (const c of asArray(raw.ungrouped ?? raw.rootPosts)) flat.push(normalizeTocChapter(c))
  }
  flat.forEach((c, i) => { c.flatIndex = i })

  const hasSeries = flat.some((c) => c.series_id !== null && c.series_id !== undefined)
    || seriesMeta.some((s) => chaptersOf(s).length > 0)
  if (!hasSeries) {
    const group: SeriesGroup = {
      key: 'ungrouped', series_id: null, slug: null, title: null, subtitle: '',
      sort: 0, isUngrouped: true, chapters: flat,
    }
    return { groups: flat.length ? [group] : [], flat, hasSeries: false }
  }

  const groups: SeriesGroup[] = []
  const byKey = new Map<string, SeriesGroup>()
  for (const c of flat) {
    const key = c.series_id === null || c.series_id === undefined ? 'ungrouped' : `series:${c.series_id}`
    let g = byKey.get(key)
    if (!g) {
      const meta = c.series_id != null ? metaById.get(String(c.series_id)) : undefined
      g = {
        key,
        series_id: c.series_id ?? null,
        slug: meta?.slug ?? null,
        title: c.series_id == null ? null : String(meta?.title ?? c.series_title ?? '系列'),
        subtitle: String(meta?.subtitle ?? meta?.summary ?? ''),
        sort: num(meta?.sort) ?? groups.length,
        isUngrouped: c.series_id == null,
        chapters: [],
      }
      byKey.set(key, g)
      groups.push(g)
    }
    if (!g.title && c.series_title) g.title = c.series_title
    g.chapters.push(c)
  }
  return { groups, flat, hasSeries: true }
}

/** 章号展示：系列内用 chapter_no（缺失则组内序号），未分组用全合集序号（旧行为） */
export function chapter_noLabel(group: SeriesGroup, chapter: TocChapter, indexInGroup: number): string {
  const n = group.isUngrouped
    ? chapter.flatIndex + 1
    : (chapter.chapter_no ?? indexInGroup + 1)
  return String(n).padStart(2, '0')
}

/**
 * 阅读页（/books）只有旧 wiki/tree 章节、没有 series 字段时，
 * 把 /api/collections/:slug 的系列归属映射回旧章节：
 * 先按 id 对齐；id 对不上时要求章数相等且标题逐位一致才按位置对齐，
 * 对不齐就原样返回（旧行为），绝不猜。
 */
export function applySeriesToChapters<T extends Raw>(chapters: T[], collection: Raw | null | undefined): (T & Raw)[] {
  if (!collection || !chapters.length) return chapters
  const { flat, hasSeries } = groupChaptersBySeries(collection)
  if (!hasSeries || !flat.length) return chapters

  const byId = new Map(flat.map((c) => [String(c.id), c]))
  const idHits = chapters.filter((c) => byId.has(String(c.id))).length
  if (idHits === chapters.length) {
    return chapters.map((c) => {
      const hit = byId.get(String(c.id))!
      return { ...c, series_id: hit.series_id, series_title: hit.series_title }
    })
  }
  // 标题队列对齐：章数相等且每个标题都能在合集目录里按出现顺序消费掉才用
  // （同名章如各系列「开篇」按顺序一一对应；对不齐回落旧行为，不猜）
  if (flat.length === chapters.length) {
    const queue = new Map<string, TocChapter[]>()
    for (const c of flat) {
      const list = queue.get(c.title) ?? []
      list.push(c)
      queue.set(c.title, list)
    }
    const assigned: (TocChapter | undefined)[] = chapters.map((c) => queue.get(String(c.title ?? ''))?.shift())
    if (assigned.every(Boolean)) {
      return chapters.map((c, i) => ({
        ...c, series_id: assigned[i]!.series_id, series_title: assigned[i]!.series_title,
      }))
    }
  }
  return chapters
}

/* ---------------- /tech 流水 ---------------- */

export type TechPost = Raw & {
  id: number | string
  slug?: string
  title: string
  summary: string
  type: string
  effective_access: string
  categorySlug: string | null
  category_name: string | null
  dateLabel: string
  minutes: number
  href: string
}

/** 列表接口形状兼容：数组 / {posts|items|data|list:[...]} / {total, posts} */
export function normalizePostList(raw: unknown): Raw[] {
  if (Array.isArray(raw)) return raw as Raw[]
  if (raw && typeof raw === 'object') {
    const r = raw as Raw
    for (const k of ['posts', 'items', 'data', 'list', 'results']) {
      if (Array.isArray(r[k])) return r[k] as Raw[]
    }
  }
  return []
}

export function postListTotal(raw: unknown): number {
  if (Array.isArray(raw)) return raw.length
  if (raw && typeof raw === 'object') {
    const r = raw as Raw
    const t = num(r.total ?? r.count ?? r.post_count)
    if (t !== null) return t
  }
  return normalizePostList(raw).length
}

export function categoryOfPost(raw: Raw): { slug: string | null; name: string | null } {
  const cat = raw.category && typeof raw.category === 'object' ? raw.category as Raw : null
  const slug = raw.category_slug ?? raw.categorySlug ?? cat?.slug
    ?? (typeof raw.category === 'string' ? raw.category : null)
    ?? (raw.category_id != null ? String(raw.category_id) : null)
  const name = raw.category_name ?? raw.category_name ?? cat?.name ?? cat?.title
    ?? (typeof raw.category === 'string' ? raw.category : null)
  return { slug: slug ? String(slug) : null, name: name ? String(name) : null }
}

function dateLabelOf(raw: Raw): string {
  const v = raw.published_at ?? raw.publishedAt ?? raw.created_at ?? raw.created_at ?? raw.date
  if (!v) return ''
  const d = new Date(String(v).replace(' ', 'T'))
  if (Number.isNaN(d.getTime())) return String(v).slice(0, 10)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function normalizeTechPost(raw: Raw): TechPost {
  const cat = categoryOfPost(raw)
  const chars = num(raw.chars) ?? 0
  const slug = raw.slug ? String(raw.slug) : undefined
  return {
    ...raw,
    id: raw.id ?? slug ?? raw.title,
    slug,
    title: String(raw.title ?? ''),
    summary: String(raw.summary ?? raw.excerpt ?? raw.description ?? raw.subtitle ?? ''),
    type: String(raw.type ?? 'article'),
    effective_access: String(raw.effective_access ?? raw.effective_access ?? raw.access ?? 'free'),
    categorySlug: cat.slug,
    category_name: cat.name,
    dateLabel: dateLabelOf(raw),
    minutes: num(raw.minutes) ?? (chars ? Math.max(1, Math.round(chars / 500)) : 0),
    href: `/tech/${encodeURIComponent(slug ?? String(raw.id ?? ''))}`,
  }
}

/** 分类列表兼容：/api/categories 数组或 {categories:[...]}，字段 name/title、slug/id */
export function normalizeCategories(raw: unknown): { slug: string; name: string }[] {
  const list = Array.isArray(raw)
    ? raw as Raw[]
    : asArray((raw as Raw | null)?.categories ?? (raw as Raw | null)?.items)
  const out: { slug: string; name: string }[] = []
  for (const c of list) {
    const slug = c.slug ?? c.id
    if (slug === undefined || slug === null || slug === '') continue
    out.push({ slug: String(slug), name: String(c.name ?? c.title ?? slug) })
  }
  return out
}
