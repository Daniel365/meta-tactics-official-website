import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { cfgNumber, cfgString } from './config'

/**
 * 首页雷达：近 30 天的社区信号。
 *
 * 两个来源，都不需要 API key：
 *  1. 采集器（本文件）：Hacker News + GitHub + Reddit 公开 JSON，拿得到就用；
 *  2. last30days-skill（可选）：本机装了 skill 才会被调用，做深研摘要。
 *
 * 每个源单独记录状态（ok / unreachable / no-results），失败不等于「没人讨论」——
 * 前端会把「部分覆盖」明说，而不是假装安静。
 */

export type Trend = {
  id: number
  kind: string
  source: string
  title: string
  summary: string
  url: string
  score: number
  comments: number
  published_at: string
}

export type SourceStatus = Record<string, 'ok' | 'no-results' | 'unreachable' | 'timeout' | 'error'>

// 时间窗 / 超时 / UA / GitHub Token / last30days 路径等都在配置中心（trends.*），改完热生效；
// LAST30DAYS_SKILL、SSL_CERT_FILE 等旧 env 名保留为回落，见 config.ts 注册表。
function windowDays(): number {
  return cfgNumber('trends.window_days')
}

async function getJson<T>(url: string, extraHeaders: Record<string, string> = {}): Promise<T> {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), cfgNumber('trends.request_timeout_ms'))
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: { 'user-agent': cfgString('trends.user_agent'), accept: 'application/json', ...extraHeaders },
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return (await res.json()) as T
  } finally {
    clearTimeout(timer)
  }
}

function daysAgo(iso: string | number | undefined) {
  if (!iso) return ''
  const t = typeof iso === 'number' ? (iso > 1e12 ? iso : iso * 1000) : Date.parse(iso)
  if (!Number.isFinite(t)) return ''
  return new Date(t).toISOString()
}

function withinWindow(iso: string, days = windowDays()) {
  if (!iso) return true
  return Date.now() - Date.parse(iso) <= days * 86_400_000
}

/* ---------- Hacker News：Algolia 搜索，按热度 ---------- */
type HnHit = { objectID: string; title?: string; url?: string; points?: number; num_comments?: number; created_at?: string; story_text?: string }
async function collectHackerNews(query: string, days: number): Promise<Trend[]> {
  const since = Math.floor((Date.now() - days * 86_400_000) / 1000)
  const data = await getJson<{ hits: HnHit[] }>(
    `https://hn.algolia.com/api/v1/search?tags=story&query=${encodeURIComponent(query)}&numericFilters=created_at_i>${since},points>15&hitsPerPage=25`,
  )
  return (data.hits ?? [])
    .filter((h) => h.title && h.url)
    .map((h) => ({
      kind: 'link',
      source: 'HN',
      title: h.title!,
      summary: (h.story_text ?? '').replace(/<[^>]+>/g, '').slice(0, 220),
      url: h.url!,
      score: h.points ?? 0,
      comments: h.num_comments ?? 0,
      published_at: daysAgo(h.created_at),
    }))
}

/* ---------- GitHub：近 30 天新建且涨星快的仓库 ---------- */
type GhRepo = { full_name: string; html_url: string; description?: string; stargazers_count: number; created_at: string; topics?: string[] }
async function collectGitHub(query: string, days: number): Promise<Trend[]> {
  const since = new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10)
  // 只要「窗口内新建」的仓库，否则会搜到一堆几年前的老仓库；Token 可选，配了提高匿名限流额度
  const token = cfgString('trends.github_token')
  const data = await getJson<{ items: GhRepo[] }>(
    `https://api.github.com/search/repositories?q=${encodeURIComponent(`${query} created:>${since} stars:>10`)}&sort=stars&order=desc&per_page=15`,
    token ? { authorization: `Bearer ${token}` } : {},
  )
  return (data.items ?? []).map((r) => ({
    kind: 'repo',
    source: 'GitHub',
    title: r.full_name,
    summary: r.description ?? '',
    url: r.html_url,
    score: r.stargazers_count,
    comments: 0,
    published_at: daysAgo(r.created_at),
  }))
}

/* ---------- Reddit：公开 JSON，被拦就如实标 unreachable ---------- */
type RdPost = { data: { title: string; permalink: string; ups: number; num_comments: number; created_utc: number; selftext?: string; subreddit: string } }
async function collectReddit(query: string, days: number): Promise<Trend[]> {
  const data = await getJson<{ data: { children: RdPost[] } }>(
    `https://www.reddit.com/search.json?q=${encodeURIComponent(query)}&t=month&sort=top&limit=20`,
  )
  return (data.data?.children ?? [])
    .map((c) => c.data)
    .filter((p) => withinWindow(daysAgo(p.created_utc), days) && p.ups >= 20)
    .map((p) => ({
      kind: 'post',
      source: 'Reddit',
      title: p.title,
      summary: `${p.subreddit} · ${(p.selftext ?? '').slice(0, 200)}`,
      url: `https://www.reddit.com${p.permalink}`,
      score: p.ups,
      comments: p.num_comments,
      published_at: daysAgo(p.created_utc),
    }))
}

/**
 * 抓一轮。query 为空时用默认主题词（写死一组和这个站相关的中英混合词）。
 * 每个源独立 try，结果按 (score + comments*2) 排序。
 */
export async function collectTrends(query: string): Promise<{ items: Trend[]; status: SourceStatus }> {
  const q = query.trim()
  const status: SourceStatus = {}
  const days = windowDays()
  const jobs: [string, () => Promise<Trend[]>][] = [
    ['hackernews', () => collectHackerNews(q, days)],
    ['github', () => collectGitHub(q, days)],
    ['reddit', () => collectReddit(q, days)],
  ]
  const out: Trend[] = []
  await Promise.all(
    jobs.map(async ([name, fn]) => {
      try {
        const items = await fn()
        status[name] = items.length ? 'ok' : 'no-results'
        out.push(...items)
      } catch (e: any) {
        status[name] = e?.name === 'AbortError' ? 'timeout' : 'unreachable'
      }
    }),
  )
  // 每个源内部排序，再按源轮转交错：避免 GitHub 的几十万星把 HN 挤没
  const bySource = new Map<string, Trend[]>()
  for (const t of out) {
    const arr = bySource.get(t.source) ?? []
    arr.push(t)
    bySource.set(t.source, arr)
  }
  for (const arr of bySource.values()) arr.sort((a, b) => b.score + b.comments * 2 - (a.score + a.comments * 2))
  // 每个源最多进 6 条，再按轮转交错：首页读起来才是「多源混排」
  const PER_SOURCE = 6
  const lists = [...bySource.values()].map((l) => l.slice(0, PER_SOURCE))
  const ranked: Trend[] = []
  for (let i = 0; ranked.length < 24; i++) {
    let any = false
    for (const l of lists) {
      if (l[i]) {
        ranked.push(l[i])
        any = true
        if (ranked.length >= 24) break
      }
    }
    if (!any) break
  }
  return { items: ranked, status }
}

/** 写库：同 (url, source) 覆盖，旧的保留（雷达看的是累积的近 30 天） */
export function saveTrends(db: ReturnType<typeof useDb>, items: Trend[]) {
  const stmt = db.prepare(
    `INSERT INTO trends(kind, source, title, summary, url, score, comments, published_at)
     VALUES(?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(url, source) DO UPDATE SET
       title = excluded.title, summary = excluded.summary, score = excluded.score,
       comments = excluded.comments, published_at = excluded.published_at,
       collected_at = datetime('now')`,
  )
  const tx = db.transaction?.bind(db)
  const run = () => {
    for (const t of items) stmt.run(t.kind, t.source, t.title, t.summary, t.url, t.score, t.comments, t.published_at)
  }
  tx ? tx(run) : run()
}

/** 把「抓一轮 + 写库 + 记 meta」收在一处：后台刷新接口和定时任务共用 */
export async function syncTrends(db: ReturnType<typeof useDb>, query: string) {
  const q = query.trim() || trendsQuery(db)
  const { items, status } = await collectTrends(q)
  saveTrends(db, items)
  const meta = { query: q, collected_at: new Date().toISOString(), status }
  setSetting('trends_meta', meta)
  const ok = Object.values(status).filter((v) => v === 'ok').length
  return { items, status, meta, count: items.length, ok, total: Object.keys(status).length }
}

/* ---------- last30days-skill（可选桥接） ---------- */

export function last30daysPath() {
  const configured = cfgString('trends.deep_skill_path')
  return configured.startsWith('~/')
    ? resolve(process.env.HOME ?? '', configured.slice(2))
    : resolve(process.cwd(), configured)
}

export function last30daysInstalled() {
  return existsSync(resolve(last30daysPath(), 'scripts/last30days.py'))
}

/** 当前主题词：后台上次抓取用的那个，没抓过就用配置中心默认词 */
export function trendsQuery(db: ReturnType<typeof useDb>): string {
  const fallback = cfgString('trends.default_query')
  const raw = db.prepare("SELECT value FROM settings WHERE key = 'trends_meta'").get() as { value: string } | undefined
  if (!raw) return fallback
  try {
    const q = String((JSON.parse(raw.value) as { query?: string }).query ?? '').trim()
    return q || fallback
  } catch {
    return fallback
  }
}

/**
 * 调 skill 的引擎拿 JSON。skill 的 Python 在本机没配证书时会 SSL 失败，
 * 这里显式给 SSL_CERT_FILE（配置中心 trends.ssl_cert_file，env 同名回落），超时同样走配置中心。
 */
export function runLast30days(topic: string, emit: 'json' | 'compact' = 'json'): Promise<string> {
  const dir = last30daysPath()
  const sslCertFile = cfgString('trends.ssl_cert_file')
  return new Promise((ok, fail) => {
    execFile(
      'python3',
      ['scripts/last30days.py', '--quick', `--emit=${emit}`, '--auto-resolve', topic],
      {
        cwd: dir,
        timeout: cfgNumber('trends.digest_timeout_ms'),
        maxBuffer: 8 * 1024 * 1024,
        env: {
          ...process.env,
          ...(sslCertFile ? { SSL_CERT_FILE: sslCertFile } : {}),
          PYTHONIOENCODING: 'utf-8',
        },
      },
      (err, stdout, stderr) => {
        if (err && !stdout) return fail(Object.assign(err, { stderr: String(stderr).slice(-600) }))
        ok(String(stdout))
      },
    )
  })
}

/* ---------- 深研简报：把 last30days 的 clusters 变成首页能读的一段话 ---------- */

export type DigestCluster = {
  title: string
  summary: string
  sources: string[]
  score: number
  comments: number
  url: string
}

export type Digest = {
  engine: 'last30days'
  topic: string
  generated_at: string
  window_days: number
  clusters: DigestCluster[]
  status: SourceStatus
}

type L30Result = {
  cluster?: number
  source?: string
  title?: string
  summary?: string
  url?: string
  published_at?: string
  engagement?: { points?: number; comments?: number; likes?: number }
}

/** 把引擎的原始 JSON 整理成首页用的结构（每个焦点取热度最高的那条做落地链接）。 */
export function shapeDigest(topic: string, data: any): Digest {
  const results: L30Result[] = data.results ?? []
  const eng = (r: L30Result) => (r.engagement?.points ?? r.engagement?.likes ?? 0) + (r.engagement?.comments ?? 0) * 2
  const rawClusters: any[] = data.clusters ?? []
  // clusters[i] 的成员 = results 里 cluster === i 的那些；cluster 缺失时退化成「一条一簇」
  const byIndex = new Map<number, L30Result[]>()
  results.forEach((r, i) => {
    const k = typeof r.cluster === 'number' ? r.cluster : -1 - i
    byIndex.set(k, [...(byIndex.get(k) ?? []), r])
  })

  const built: DigestCluster[] = rawClusters.map((c, idx) => {
    const members = byIndex.get(idx) ?? []
    const top = [...members].sort((a, b) => eng(b) - eng(a))[0]
    const sources = new Set<string>(c.sources ?? [])
    members.forEach((r) => r.source && sources.add(r.source))
    return {
      title: String(c.title ?? top?.title ?? ''),
      summary: String(c.summary ?? top?.summary ?? '').replace(/\s+/g, ' ').slice(0, 180),
      sources: [...sources].map(prettySource),
      score: Number(c.engagement_total ?? members.reduce((a, r) => a + eng(r), 0)) || 0,
      comments: members.reduce((a, r) => a + (r.engagement?.comments ?? 0), 0),
      url: top?.url ?? '',
    }
  })

  // 没有 clusters 数组时（旧版引擎），直接把 results 当条目
  if (!built.length) {
    for (const r of [...results].sort((a, b) => eng(b) - eng(a))) {
      if (!r.title || !r.url) continue
      built.push({
        title: r.title,
        summary: (r.summary ?? '').replace(/\s+/g, ' ').slice(0, 180),
        sources: [prettySource(r.source ?? '')],
        score: eng(r),
        comments: r.engagement?.comments ?? 0,
        url: r.url,
      })
    }
  }
  const clusters = built.filter((c) => c.title && c.url).sort((a, b) => b.score - a.score).slice(0, 6)

  const status: SourceStatus = {}
  for (const [k, v] of Object.entries(data.source_status ?? {})) {
    status[k] = (['ok', 'no-results', 'unreachable', 'timeout', 'error'] as string[]).includes(String(v))
      ? (v as SourceStatus[string])
      : v === 'ok'
        ? 'ok'
        : 'unreachable'
  }

  return {
    engine: 'last30days',
    topic,
    generated_at: data.generated_at ?? new Date().toISOString(),
    window_days: Number(data.window_days) || windowDays(),
    clusters: clusters.slice(0, 6),
    status,
  }
}

/** 跑一次引擎并整理。 */
export async function collectDigest(topic: string): Promise<Digest> {
  const raw = await runLast30days(topic, 'json')
  const at = raw.indexOf('{')
  if (at < 0) throw new Error('last30days 输出不是合法 JSON')
  return shapeDigest(topic, JSON.parse(raw.slice(at)))
}

function prettySource(s: string) {
  const map: Record<string, string> = {
    hackernews: 'HN',
    hn: 'HN',
    github: 'GitHub',
    reddit: 'Reddit',
    web: 'Web',
    grounding: 'Web',
    jobs: 'Jobs',
  }
  return map[s.toLowerCase()] ?? s
}

const DIGEST_KEY = 'trends_digest'

export function getDigest(db: ReturnType<typeof useDb>): Digest | null {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(DIGEST_KEY) as { value: string } | undefined
  if (!row) return null
  try {
    return JSON.parse(row.value) as Digest
  } catch {
    return null
  }
}

export function saveDigest(db: ReturnType<typeof useDb>, d: Digest) {
  db.prepare("INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(
    DIGEST_KEY,
    JSON.stringify(d),
  )
}

/**
 * 跑一次深研并落库：digest（首页「跨平台深研」读它）+ L30 条目（雷达列表里带 kind='digest'）。
 * 后台「深研」接口（last30days.post.ts）和定时任务 digest 共用这一份。
 */
export async function syncDigest(db: ReturnType<typeof useDb>, topic: string): Promise<{ digest: Digest; data: any }> {
  const raw = await runLast30days(topic, 'json')
  const at = raw.indexOf('{')
  if (at < 0) throw new Error('last30days 输出不是合法 JSON')
  const data = JSON.parse(raw.slice(at))
  const digest = shapeDigest(topic, data)
  // 空简报不落库：上一次的首页简报不能被一次没聚出焦点的运行覆盖成空
  if (digest.clusters.length) saveDigest(db, digest)
  const l30: Trend[] = digest.clusters.map((c) => ({
    kind: 'digest',
    source: 'L30',
    title: c.title,
    summary: c.summary,
    url: c.url,
    score: c.score,
    comments: c.comments,
    published_at: digest.generated_at,
  }))
  if (l30.length) saveTrends(db, l30)
  return { digest, data }
}
