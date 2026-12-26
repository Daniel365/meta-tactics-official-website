import { createHash } from 'node:crypto'
import type { H3Event } from 'h3'
import { useDb } from './db'
import { cfgBool, cfgNumber } from './config'
import { currentGuest, currentUser, ensureIdentitySchema, rateLimit, clientIpHash } from './identity'

/**
 * 访客分析（§2.5）：临时访客即临时用户，回答来了多少人/从哪来/对什么感兴趣/在哪停留久。
 * 第一方事件、活跃停留、规则分群+兴趣分；不做指纹、不推断敏感属性、不记正文/完整 IP。
 * 爬虫不计人类访客；DNT/拒绝分析不记行为事件。
 */

export const ANALYTICS_EVENTS = [
  'page_view', 'page_engage', 'content_click', 'search', 'bookmark_add', 'bookmark_remove',
  'paywall_view', 'purchase_click', 'auth_start', 'auth_success', 'cashier_open', 'cashier_paid',
] as const

const BOT_RE = /(bot|crawler|spider|slurp|bingpreview|facebookexternalhit|twitterbot|linkedinbot|whatsapp|telegrambot|gptbot|oai-searchbot|chatgpt-user|perplexitybot|claudebot|claude-searchbot|google-extended|ccbot|bytespider|baiduspider|sogou|yandex|duckduckbot|applebot|semrush|ahrefs)/i
export function botName(ua: string): string | null {
  const m = ua.match(BOT_RE)
  return m ? m[1].toLowerCase() : null
}
function deviceType(ua: string): string {
  if (/ipad|tablet/i.test(ua)) return 'tablet'
  if (/mobile|iphone|android/i.test(ua)) return 'mobile'
  return 'desktop'
}
function browserFamily(ua: string): string {
  if (/edg\//i.test(ua)) return 'edge'
  if (/chrome\//i.test(ua)) return 'chrome'
  if (/safari\//i.test(ua)) return 'safari'
  if (/firefox\//i.test(ua)) return 'firefox'
  return 'other'
}
function osFamily(ua: string): string {
  if (/windows/i.test(ua)) return 'windows'
  if (/mac os|macintosh/i.test(ua)) return 'macos'
  if (/iphone|ipad|ios/i.test(ua)) return 'ios'
  if (/android/i.test(ua)) return 'android'
  if (/linux/i.test(ua)) return 'linux'
  return 'other'
}
function cfgFlag(key: string, fallback: boolean): boolean { try { return cfgBool(key) } catch { return fallback } }
function cfgNum(key: string, fallback: number): number { try { const v = cfgNumber(key); return v > 0 ? v : fallback } catch { return fallback } }

export function ensureAnalyticsSchema() {
  ensureIdentitySchema()
  useDb().exec(`
CREATE TABLE IF NOT EXISTS analytics_sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  guest_id INTEGER,
  user_id INTEGER,
  started_at TEXT NOT NULL DEFAULT (datetime('now')),
  ended_at TEXT,
  entry_path TEXT NOT NULL DEFAULT '',
  exit_path TEXT NOT NULL DEFAULT '',
  referrer_domain TEXT NOT NULL DEFAULT '',
  utm_source TEXT NOT NULL DEFAULT '',
  utm_medium TEXT NOT NULL DEFAULT '',
  utm_campaign TEXT NOT NULL DEFAULT '',
  device_type TEXT NOT NULL DEFAULT '',
  browser_family TEXT NOT NULL DEFAULT '',
  os_family TEXT NOT NULL DEFAULT '',
  is_bot INTEGER NOT NULL DEFAULT 0,
  bot_name TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_analytics_sessions_guest ON analytics_sessions(guest_id, started_at);
CREATE TABLE IF NOT EXISTS analytics_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id INTEGER,
  guest_id INTEGER,
  user_id INTEGER,
  event_type TEXT NOT NULL,
  path TEXT NOT NULL DEFAULT '',
  board TEXT NOT NULL DEFAULT '',
  collection_id INTEGER,
  series_id INTEGER,
  post_id INTEGER,
  entry_source TEXT NOT NULL DEFAULT '',
  intent_type TEXT NOT NULL DEFAULT '',
  active_seconds INTEGER NOT NULL DEFAULT 0,
  max_scroll_depth REAL NOT NULL DEFAULT 0,
  reading_progress REAL NOT NULL DEFAULT 0,
  keyword_normalized TEXT NOT NULL DEFAULT '',
  result_count INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_analytics_events_time ON analytics_events(created_at, event_type);
CREATE INDEX IF NOT EXISTS idx_analytics_events_post ON analytics_events(post_id, created_at);
CREATE INDEX IF NOT EXISTS idx_analytics_events_guest ON analytics_events(guest_id, created_at);
CREATE TABLE IF NOT EXISTS visitor_profiles (
  guest_id INTEGER,
  user_id INTEGER,
  first_seen_at TEXT,
  last_seen_at TEXT,
  visit_count INTEGER NOT NULL DEFAULT 0,
  total_active_seconds INTEGER NOT NULL DEFAULT 0,
  top_interests TEXT NOT NULL DEFAULT '[]',
  segment_tags TEXT NOT NULL DEFAULT '[]',
  funnel_stage TEXT NOT NULL DEFAULT 'visitor',
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_visitor_profiles_guest ON visitor_profiles(guest_id) WHERE guest_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_visitor_profiles_user ON visitor_profiles(user_id) WHERE user_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS content_daily_stats (
  stat_date TEXT NOT NULL,
  post_id INTEGER,
  collection_id INTEGER,
  page_views INTEGER NOT NULL DEFAULT 0,
  unique_guests INTEGER NOT NULL DEFAULT 0,
  avg_active_seconds REAL NOT NULL DEFAULT 0,
  completion_rate REAL NOT NULL DEFAULT 0,
  bookmark_count INTEGER NOT NULL DEFAULT 0,
  paywall_views INTEGER NOT NULL DEFAULT 0,
  purchase_clicks INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (stat_date, post_id, collection_id)
);
CREATE TABLE IF NOT EXISTS geo_checks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  question TEXT NOT NULL,
  ai_platform TEXT NOT NULL DEFAULT '',
  cited INTEGER NOT NULL DEFAULT 0,
  cited_url TEXT NOT NULL DEFAULT '',
  competitor_sources TEXT NOT NULL DEFAULT '',
  gap_note TEXT NOT NULL DEFAULT '',
  checked_at TEXT NOT NULL DEFAULT (datetime('now')),
  created_by TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS seo_submissions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  channel TEXT NOT NULL,
  url TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  receipt TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`)
}

const cleanPath = (v: unknown) => {
  const s = String(v ?? '').slice(0, 300)
  return s.startsWith('/') && !s.startsWith('//') ? s.split('?')[0] : '/'
}
const cleanStr = (v: unknown, max = 120) => String(v ?? '').trim().slice(0, max)
const cleanInt = (v: unknown) => {
  const n = Number(v)
  return Number.isInteger(n) && n > 0 ? n : null
}
const clamp = (v: unknown, min: number, max: number) => {
  const n = Number(v)
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : min
}

function resolveAnalyticsSession(event: H3Event, guestId: number | null, userId: number | null, first: any) {
  const db = useDb()
  const ua = getHeader(event, 'user-agent') || ''
  const bot = botName(ua)
  const existing = db.prepare(
    `SELECT id FROM analytics_sessions
     WHERE ((? IS NOT NULL AND guest_id = ?) OR (? IS NOT NULL AND user_id = ?))
       AND started_at > datetime('now', '-30 minutes')
       AND (ended_at IS NULL OR ended_at > datetime('now', '-30 minutes'))
     ORDER BY id DESC LIMIT 1`,
  ).get(guestId, guestId, userId, userId) as { id: number } | undefined
  if (existing) {
    db.prepare("UPDATE analytics_sessions SET ended_at = datetime('now'), exit_path = ?, user_id = COALESCE(user_id, ?) WHERE id = ?")
      .run(cleanPath(first?.path), userId, existing.id)
    return existing.id
  }
  let referrer_domain = ''
  try { referrer_domain = first?.referrer ? new URL(String(first.referrer)).hostname.slice(0, 120) : '' } catch {}
  const r = db.prepare(
    `INSERT INTO analytics_sessions(guest_id, user_id, entry_path, exit_path, referrer_domain,
       utm_source, utm_medium, utm_campaign, device_type, browser_family, os_family, is_bot, bot_name)
     VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    guestId, userId, cleanPath(first?.path), cleanPath(first?.path), referrer_domain,
    cleanStr(first?.utm_source, 80), cleanStr(first?.utm_medium, 80), cleanStr(first?.utm_campaign, 80),
    deviceType(ua), browserFamily(ua), osFamily(ua), bot ? 1 : 0, bot ?? '',
  )
  return Number(r.lastInsertRowid)
}

export function recordAnalyticsEvents(event: H3Event, body: any) {
  ensureAnalyticsSchema()
  if (!cfgFlag('analytics.enabled', true)) return { ok: true, recorded: 0, reason: 'disabled' }
  if (getHeader(event, 'dnt') === '1' || body?.analytics_opt_out === true) {
    return { ok: true, recorded: 0, reason: 'opt_out' }
  }
  rateLimit(`analytics:${clientIpHash(event)}`, 600, 10)
  const ua = getHeader(event, 'user-agent') || ''
  const bot = botName(ua)
  const user = currentUser(event)
  // 爬虫不签发访客、不计人类访客；只记会话供 SEO/GEO 抓取统计
  const guest = bot ? null : currentGuest(event, true)
  const guestId = guest?.id ?? null
  const userId = user?.id ?? null
  const events = Array.isArray(body?.events) ? body.events.slice(0, 50) : []
  if (!events.length) return { ok: true, recorded: 0 }
  const sessionId = resolveAnalyticsSession(event, guestId, userId, events[0])
  const insert = useDb().prepare(
    `INSERT INTO analytics_events(session_id, guest_id, user_id, event_type, path, board,
       collection_id, series_id, post_id, entry_source, intent_type, active_seconds,
       max_scroll_depth, reading_progress, keyword_normalized, result_count)
     VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
  let recorded = 0
  for (const e of events) {
    const event_type = cleanStr(e?.event_type, 40)
    if (!(ANALYTICS_EVENTS as readonly string[]).includes(event_type)) continue
    insert.run(
      sessionId, guestId, userId, event_type, cleanPath(e?.path), cleanStr(e?.board, 20),
      cleanInt(e?.collection_id), cleanInt(e?.series_id), cleanInt(e?.post_id),
      cleanStr(e?.entry_source, 60), cleanStr(e?.intent_type, 60),
      Math.round(clamp(e?.active_seconds, 0, 3600)),
      clamp(e?.max_scroll_depth, 0, 1), clamp(e?.reading_progress, 0, 1),
      cleanStr(e?.keyword_normalized, 60).toLowerCase(),
      e?.result_count == null ? null : Math.max(0, Math.floor(Number(e.result_count) || 0)),
    )
    recorded++
  }
  if (guestId || userId) refreshVisitorProfile(guestId, userId)
  return { ok: true, recorded, is_bot: !!bot }
}

/** 规则分群 + 兴趣分（可解释，不推断敏感属性）。 */
export function refreshVisitorProfile(guestId: number | null, userId: number | null) {
  ensureAnalyticsSchema()
  const db = useDb()
  const where = userId ? 'user_id = ?' : 'guest_id = ?'
  const key = userId ?? guestId
  if (!key) return
  const agg = db.prepare(
    `SELECT MIN(created_at) AS first_seen_at, MAX(created_at) AS last_seen_at,
       COALESCE(SUM(active_seconds), 0) AS total_active_seconds,
       SUM(CASE WHEN event_type = 'paywall_view' THEN 1 ELSE 0 END) AS paywall_views,
       SUM(CASE WHEN event_type = 'purchase_click' THEN 1 ELSE 0 END) AS purchase_clicks,
       SUM(CASE WHEN event_type = 'bookmark_add' THEN 1 ELSE 0 END) AS bookmarks,
       SUM(CASE WHEN event_type = 'page_engage' AND reading_progress >= 0.9 THEN 1 ELSE 0 END) AS completions,
       SUM(CASE WHEN path LIKE '/tech%' THEN 1 ELSE 0 END) AS tech_views,
       SUM(CASE WHEN path LIKE '/paid%' THEN 1 ELSE 0 END) AS paid_views
     FROM analytics_events WHERE ${where}`,
  ).get(key) as any
  const sessions = db.prepare(
    `SELECT COUNT(*) AS n, MAX(referrer_domain) AS referrer_domain FROM analytics_sessions WHERE ${where} AND is_bot = 0`,
  ).get(key) as any
  const interests = db.prepare(
    `SELECT COALESCE(c.title, p.title, e.path) AS label, COUNT(*) AS score
     FROM analytics_events e
     LEFT JOIN posts p ON p.id = e.post_id
     LEFT JOIN collections c ON c.id = COALESCE(e.collection_id, p.collection_id)
     WHERE e.${where} AND e.event_type IN ('bookmark_add','paywall_view','purchase_click','content_click')
     GROUP BY label ORDER BY score DESC LIMIT 8`,
  ).all(key) as any[]
  const tags: string[] = []
  tags.push(Number(sessions?.n ?? 0) > 1 ? 'returning_visitor' : 'new_visitor')
  const ref = String(sessions?.referrer_domain ?? '')
  if (/baidu|google|bing|sogou/.test(ref)) tags.push('search_visitor')
  else if (/perplexity|chatgpt|openai|kimi|deepseek|doubao/.test(ref)) tags.push('ai_search_visitor')
  else if (ref) tags.push('referral_visitor')
  else tags.push('direct_visitor')
  if (Number(agg?.tech_views ?? 0) >= 3) tags.push('tech_reader')
  if (Number(agg?.paid_views ?? 0) >= 2 || Number(agg?.paywall_views ?? 0) >= 1) tags.push('paid_intent')
  if (Number(agg?.bookmarks ?? 0) >= 2) tags.push('collector')
  if (Number(agg?.completions ?? 0) >= 2) tags.push('finisher')
  if (Number(agg?.paywall_views ?? 0) >= 2 && Number(agg?.purchase_clicks ?? 0) === 0) tags.push('paywall_hesitant')
  if (userId) tags.push('registered_user')
  const funnel_stage = Number(agg?.purchase_clicks ?? 0) > 0 ? 'purchase_click'
    : Number(agg?.paywall_views ?? 0) > 0 ? 'paywall_view'
    : userId ? 'registered' : 'visitor'
  const values = [
    guestId, userId, agg?.first_seen_at ?? null, agg?.last_seen_at ?? null,
    Number(sessions?.n ?? 0), Number(agg?.total_active_seconds ?? 0),
    JSON.stringify(interests.map((i) => ({ label: i.label, score: i.score }))),
    JSON.stringify(tags), funnel_stage,
  ]
  if (userId) {
    db.prepare(
      `INSERT INTO visitor_profiles(guest_id, user_id, first_seen_at, last_seen_at, visit_count,
         total_active_seconds, top_interests, segment_tags, funnel_stage, updated_at)
       VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
       ON CONFLICT(user_id) WHERE user_id IS NOT NULL DO UPDATE SET
         first_seen_at = excluded.first_seen_at, last_seen_at = excluded.last_seen_at,
         visit_count = excluded.visit_count, total_active_seconds = excluded.total_active_seconds,
         top_interests = excluded.top_interests, segment_tags = excluded.segment_tags,
         funnel_stage = excluded.funnel_stage, updated_at = datetime('now')`,
    ).run(...values)
  } else {
    db.prepare(
      `INSERT INTO visitor_profiles(guest_id, user_id, first_seen_at, last_seen_at, visit_count,
         total_active_seconds, top_interests, segment_tags, funnel_stage, updated_at)
       VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
       ON CONFLICT(guest_id) WHERE guest_id IS NOT NULL DO UPDATE SET
         first_seen_at = excluded.first_seen_at, last_seen_at = excluded.last_seen_at,
         visit_count = excluded.visit_count, total_active_seconds = excluded.total_active_seconds,
         top_interests = excluded.top_interests, segment_tags = excluded.segment_tags,
         funnel_stage = excluded.funnel_stage, updated_at = datetime('now')`,
    ).run(...values)
  }
}

export function analyticsOverview(days = 7) {
  ensureAnalyticsSchema()
  const db = useDb()
  const since = `-${Math.min(90, Math.max(1, days))} days`
  const totals = db.prepare(
    `SELECT COUNT(DISTINCT COALESCE(guest_id, -user_id)) AS visitors, COUNT(*) AS sessions,
       SUM(CASE WHEN is_bot = 1 THEN 1 ELSE 0 END) AS bot_sessions
     FROM analytics_sessions WHERE started_at > datetime('now', ?)`,
  ).get(since) as any
  const human = db.prepare(
    `SELECT COUNT(*) AS sessions, COUNT(DISTINCT COALESCE(guest_id, -user_id)) AS visitors
     FROM analytics_sessions WHERE is_bot = 0 AND started_at > datetime('now', ?)`,
  ).get(since) as any
  const returning = db.prepare(
    `SELECT COUNT(*) AS n FROM visitor_profiles WHERE visit_count > 1 AND last_seen_at > datetime('now', ?)`,
  ).get(since) as any
  const engage = db.prepare(
    `SELECT COALESCE(AVG(active_seconds), 0) AS avg_active_seconds, COALESCE(SUM(active_seconds), 0) AS total_active_seconds
     FROM analytics_events WHERE event_type = 'page_engage' AND created_at > datetime('now', ?)`,
  ).get(since) as any
  const funnelRows = db.prepare(
    `SELECT event_type, COUNT(*) AS n, COUNT(DISTINCT COALESCE(guest_id, -user_id)) AS visitors
     FROM analytics_events WHERE created_at > datetime('now', ?) GROUP BY event_type`,
  ).all(since) as any[]
  const sources = db.prepare(
    `SELECT CASE WHEN referrer_domain = '' THEN 'direct' ELSE referrer_domain END AS source, COUNT(*) AS sessions
     FROM analytics_sessions WHERE is_bot = 0 AND started_at > datetime('now', ?)
     GROUP BY source ORDER BY sessions DESC LIMIT 12`,
  ).all(since)
  const daily = db.prepare(
    `SELECT date(started_at) AS stat_date, COUNT(*) AS sessions,
       COUNT(DISTINCT COALESCE(guest_id, -user_id)) AS visitors
     FROM analytics_sessions WHERE is_bot = 0 AND started_at > datetime('now', ?)
     GROUP BY stat_date ORDER BY stat_date`,
  ).all(since)
  return {
    days, visitors: Number(human?.visitors ?? 0), sessions: Number(human?.sessions ?? 0),
    bot_sessions: Number(totals?.bot_sessions ?? 0),
    returning_visitors: Number(returning?.n ?? 0),
    avg_active_seconds: Math.round(Number(engage?.avg_active_seconds ?? 0)),
    total_active_seconds: Number(engage?.total_active_seconds ?? 0),
    funnel: Object.fromEntries(funnelRows.map((r) => [r.event_type, { events: r.n, visitors: r.visitors }])),
    sources, daily,
  }
}

export function analyticsContent(days = 30) {
  ensureAnalyticsSchema()
  const since = `-${Math.min(90, Math.max(1, days))} days`
  const content = useDb().prepare(
    `SELECT e.post_id, p.title, p.slug, p.board, e.collection_id,
       SUM(CASE WHEN e.event_type = 'page_view' THEN 1 ELSE 0 END) AS page_views,
       COUNT(DISTINCT COALESCE(e.guest_id, -e.user_id)) AS unique_visitors,
       COALESCE(AVG(CASE WHEN e.event_type = 'page_engage' THEN e.active_seconds END), 0) AS avg_active_seconds,
       COALESCE(AVG(CASE WHEN e.event_type = 'page_engage' THEN e.reading_progress END), 0) AS avg_reading_progress,
       SUM(CASE WHEN e.event_type = 'bookmark_add' THEN 1 ELSE 0 END) AS bookmark_count,
       SUM(CASE WHEN e.event_type = 'paywall_view' THEN 1 ELSE 0 END) AS paywall_views,
       SUM(CASE WHEN e.event_type = 'purchase_click' THEN 1 ELSE 0 END) AS purchase_clicks
     FROM analytics_events e LEFT JOIN posts p ON p.id = e.post_id
     WHERE e.created_at > datetime('now', ?) AND (e.post_id IS NOT NULL OR e.path != '/')
     GROUP BY e.post_id, e.path ORDER BY page_views DESC, avg_active_seconds DESC LIMIT 50`,
  ).all(since)
  const searches = useDb().prepare(
    `SELECT keyword_normalized, COUNT(*) AS searches, COALESCE(AVG(result_count), 0) AS avg_result_count
     FROM analytics_events WHERE event_type = 'search' AND keyword_normalized != ''
       AND created_at > datetime('now', ?)
     GROUP BY keyword_normalized ORDER BY searches DESC LIMIT 30`,
  ).all(since)
  const no_result_searches = (searches as any[]).filter((s) => Number(s.avg_result_count) === 0)
  return { days, content, searches, no_result_searches }
}

export function analyticsSegments() {
  ensureAnalyticsSchema()
  const profiles = useDb().prepare(
    'SELECT guest_id, user_id, visit_count, total_active_seconds, top_interests, segment_tags, funnel_stage, last_seen_at FROM visitor_profiles ORDER BY last_seen_at DESC LIMIT 200',
  ).all() as any[]
  const segment_counts: Record<string, number> = {}
  const interest_counts: Record<string, number> = {}
  for (const p of profiles) {
    for (const tag of JSON.parse(p.segment_tags || '[]')) segment_counts[tag] = (segment_counts[tag] ?? 0) + 1
    for (const item of JSON.parse(p.top_interests || '[]')) {
      if (item?.label) interest_counts[item.label] = (interest_counts[item.label] ?? 0) + Number(item.score || 1)
    }
  }
  return {
    segment_counts,
    top_interests: Object.entries(interest_counts).sort((a, b) => b[1] - a[1]).slice(0, 20)
      .map(([label, score]) => ({ label, score })),
    profiles: profiles.slice(0, 50).map((p) => ({
      ...p, top_interests: JSON.parse(p.top_interests || '[]'), segment_tags: JSON.parse(p.segment_tags || '[]'),
    })),
  }
}

/** 日聚合 + 明细保留清理（调度器调用）。 */
export function runAnalyticsMaintenance() {
  ensureAnalyticsSchema()
  const db = useDb()
  db.prepare(
    `INSERT OR REPLACE INTO content_daily_stats(stat_date, post_id, collection_id, page_views,
       unique_guests, avg_active_seconds, completion_rate, bookmark_count, paywall_views, purchase_clicks)
     SELECT date(created_at), post_id, collection_id,
       SUM(CASE WHEN event_type = 'page_view' THEN 1 ELSE 0 END),
       COUNT(DISTINCT COALESCE(guest_id, -user_id)),
       COALESCE(AVG(CASE WHEN event_type = 'page_engage' THEN active_seconds END), 0),
       COALESCE(AVG(CASE WHEN event_type = 'page_engage' THEN reading_progress END), 0),
       SUM(CASE WHEN event_type = 'bookmark_add' THEN 1 ELSE 0 END),
       SUM(CASE WHEN event_type = 'paywall_view' THEN 1 ELSE 0 END),
       SUM(CASE WHEN event_type = 'purchase_click' THEN 1 ELSE 0 END)
     FROM analytics_events WHERE created_at > datetime('now', '-2 days')
     GROUP BY date(created_at), post_id, collection_id`,
  ).run()
  const keepDays = cfgNum('analytics.retention_days', 180)
  const deleted = db.prepare("DELETE FROM analytics_events WHERE created_at < datetime('now', ?)").run(`-${keepDays} days`)
  return { ok: true, deleted_events: Number(deleted.changes), retention_days: keepDays }
}

export const hashForAnalytics = (s: string) => createHash('sha256').update(s).digest('hex').slice(0, 32)
