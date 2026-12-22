import { existsSync } from 'node:fs'
import { resolve } from 'node:path'

/**
 * AIHOT 接入（https://aihot.news/api/v1，匿名只读，无需 Key）。
 *
 * 两套端点：
 *  - /api/v1/items         → 给程序同步用的 JSON（首页「精选」用这个）
 *  - /api/v1/hot-topics    → 当前多源热点榜（带来源数 / 信号数，比单条更有「大家在聊」的味道）
 *
 * 硬性要求：
 *  - 接口只发压缩内容，不带 Accept-Encoding 会 406 → Node fetch 默认带 gzip，没问题；
 *  - User-Agent 用 aihot-api/2.0.0；
 *  - 同一 IP 每分钟约 60 次会 429，按 Retry-After 退避；
 *  - 每小时 150 次是总上限，所以只做「启动补一次 + 手动刷新」，不做首屏现抓。
 */

const BASE = 'https://aihot.news'
const UA = 'aihot-api/2.0.0'
const TIMEOUT = 12_000

export type AihotItem = {
  id: string
  title: string
  summary: string
  reason: string
  /** 编辑写的正文/摘要（弹窗里显示）；没有就退回 summary */
  digest: string
  source: string
  category: string
  score: number
  url: string
  original: string
  published_at: string
}

export type AihotHot = {
  rank: number
  title: string
  url: string
  story: string
  /** 多源综述（弹窗里显示）；没故事时为摘要 */
  digest: string
  source: string
  source_count: number
  signal_count: number
  latest_at: string
}

export type AihotSnapshot = {
  fetched_at: string
  window: '24h' | '7d'
  mode: 'selected' | 'all'
  items: AihotItem[]
  hot: AihotHot[]
  /** 每个端点各自的失败原因；全部成功就是空对象 */
  errors: Record<string, string>
}

const CATEGORY_LABEL: Record<string, string> = {
  'ai-models': '模型',
  'ai-products': '产品',
  industry: '行业',
  paper: '论文',
  tip: '教程',
  opinion: '观点',
}

export function categoryLabel(c: string) {
  return CATEGORY_LABEL[c] ?? c
}

async function getJson<T>(path: string, attempt = 0): Promise<T> {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT)
  try {
    const res = await fetch(`${BASE}${path}`, {
      signal: ctrl.signal,
      headers: { 'user-agent': UA, accept: 'application/json' },
    })
    // 429：按 Retry-After 退一次，最多 2 次
    if (res.status === 429 && attempt < 2) {
      const wait = Math.min(30, Number(res.headers.get('retry-after')) || 5) * 1000
      await new Promise((r) => setTimeout(r, wait))
      return getJson<T>(path, attempt + 1)
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return (await res.json()) as T
  } finally {
    clearTimeout(timer)
  }
}

type ItemsRes = {
  items?: {
    id: string
    title: string
    summary?: string
    reason?: string
    digest?: string
    source?: { name?: string }
    links?: { aihot?: string; original?: string }
    publishedAt?: string
    discoveredAt?: string
    category?: string
    score?: number
  }[]
}

type HotRes = {
  items?: {
    rank?: number
    title?: string
    links?: { aihot?: string; original?: string; story?: string }
    digest?: string
    summary?: string
    source?: { name?: string }
    sourceCount?: number
    signalCount?: number
    latestAt?: string
  }[]
}

type StoryRes = {
  story?: {
    publicId?: string
    title?: string
    status?: string
    sourceCount?: number
    reportCount?: number
    firstReportAt?: string
    latestAt?: string
    latest?: string
    digest?: string
    links?: { aihot?: string }
  }
}

/** 按 story id 取多源综述；带 1 小时内存缓存，避免每次开弹窗都打 AIHOT（有 150 次/小时上限） */
const storyCache = new Map<string, { at: number; data: AihotHot }>()

export async function fetchStory(publicId: string): Promise<AihotHot | null> {
  // 兼容传完整 URL（https://aihot.news/story/<uuid>）或纯 id
  const id = publicId.match(/([0-9a-f-]{36})\s*$/)?.[1] ?? publicId.trim()
  const hit = storyCache.get(id)
  if (hit && Date.now() - hit.at < 3600_000) return hit.data
  const res = await getJson<StoryRes>(`/api/v1/stories/${encodeURIComponent(id)}`)
  const s = res.story
  if (!s?.title) return null
  const data: AihotHot = {
    rank: 0,
    title: s.title,
    url: s.links?.aihot ?? `https://aihot.news/story/${id}`,
    story: id,
    digest: (s.digest ?? s.latest ?? '').trim(),
    source: '',
    source_count: s.sourceCount ?? 0,
    signal_count: s.reportCount ?? 0,
    latest_at: s.latestAt ?? '',
  }
  storyCache.set(id, { at: Date.now(), data })
  return data
}

/**
 * 拉一份快照。两个端点独立失败，谁挂了就记在 errors 里，别让整块空白。
 */
export async function fetchAihot(opts: { window?: '24h' | '7d'; mode?: 'selected' | 'all' } = {}): Promise<AihotSnapshot> {
  const window = opts.window ?? '7d'
  const mode = opts.mode ?? 'selected'
  const errors: Record<string, string> = {}

  const [items, hot] = await Promise.all([
    getJson<ItemsRes>(`/api/v1/items?window=${window}&mode=${mode}&limit=30`).catch((e: any) => {
      errors.items = String(e?.message ?? e).slice(0, 120)
      return { items: [] } as ItemsRes
    }),
    getJson<HotRes>('/api/v1/hot-topics').catch((e: any) => {
      errors.hot = String(e?.message ?? e).slice(0, 120)
      return { items: [] } as HotRes
    }),
  ])

  return {
    fetched_at: new Date().toISOString(),
    window,
    mode,
    items: (items.items ?? [])
      .filter((i) => i.title && (i.links?.aihot || i.links?.original))
      .map((i) => ({
        id: i.id,
        title: i.title,
        summary: (i.summary ?? '').trim(),
        reason: (i.reason ?? '').trim(),
        digest: (i.digest ?? i.summary ?? '').trim(),
        source: i.source?.name ?? '',
        category: categoryLabel(i.category ?? ''),
        score: i.score ?? 0,
        url: i.links?.aihot ?? i.links?.original ?? '',
        original: i.links?.original ?? '',
        published_at: i.publishedAt ?? i.discoveredAt ?? '',
      })),
    hot: (hot.items ?? [])
      .filter((h) => h.title && (h.links?.aihot || h.links?.original))
      .map((h) => ({
        rank: h.rank ?? 0,
        title: h.title!,
        url: h.links?.aihot ?? h.links?.original ?? '',
        story: h.links?.story ?? '',
        digest: (h.digest ?? h.summary ?? '').trim(),
        source: h.source?.name ?? '',
        source_count: h.sourceCount ?? 0,
        signal_count: h.signalCount ?? 0,
        latest_at: h.latestAt ?? '',
      })),
    errors,
  }
}

const KEY = 'aihot_snapshot'

export function getAihot(db: ReturnType<typeof useDb>): AihotSnapshot | null {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(KEY) as { value: string } | undefined
  if (!row) return null
  try {
    return JSON.parse(row.value) as AihotSnapshot
  } catch {
    return null
  }
}

export function saveAihot(db: ReturnType<typeof useDb>, snap: AihotSnapshot) {
  db.prepare("INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(KEY, JSON.stringify(snap))
}

/** 本地装了 AIHOT Skill 就记一下（仅用于后台提示，不依赖它） */
export function aihotSkillInstalled() {
  return existsSync(resolve(process.env.HOME ?? '', '.agents/skills/aihot/SKILL.md'))
}

/**
 * 同步一份快照（定时任务与后台「刷新 AIHOT」共用）：
 * 两个端点各自失败都记在 errors 里，不抛错；两边全空且无缓存才算这次失败。
 * 缓存里的旧快照留着 —— 拉空了首页也不会突然空掉。
 */
export async function syncAihot(
  db: ReturnType<typeof useDb>,
  opts: { window?: '24h' | '7d'; mode?: 'selected' | 'all' } = {},
) {
  const snap = await fetchAihot(opts)
  const saved = snap.items.length > 0 || snap.hot.length > 0
  if (saved) saveAihot(db, snap)
  const bad = Object.keys(snap.errors)
  if (!saved && bad.length) {
    return { snap, message: `两个端点都没拿到数据：${bad.join(',')}`, status: 'error' as const }
  }
  return {
    snap,
    message: `${snap.hot.length} 热点 / ${snap.items.length} 精选${bad.length ? ` · 失败端点 ${bad.join(',')}` : ''}`,
  }
}

/**
 * 同步一份 AIHOT 快照（定时任务和后台「刷新 AIHOT」共用这一份逻辑）。
 * 两个端点任一挂掉都不抛错，只记在 errors 里；两边全空才算这次任务失败。
 */
export async function syncAihot(db: ReturnType<typeof useDb>, opts: { window?: '24h' | '7d'; mode?: 'selected' | 'all' } = {}) {
  const snap = await fetchAihot(opts)
  const saved = snap.items.length > 0 || snap.hot.length > 0
  if (saved) saveAihot(db, snap)
  const bad = Object.keys(snap.errors)
  const message = `${snap.hot.length} 热点 / ${snap.items.length} 精选${bad.length ? ` · 失败端点 ${bad.join(',')}` : ''}`
  return {
    snap,
    message,
    result: (bad.length === 2 && !saved
      ? { status: 'error' as const, message: `两个端点都没拿到数据：${bad.join(',')}` }
      : { message }) satisfies { status?: 'ok' | 'error', message: string },
  }
}
