import { useDb } from './db'
import { cfgBool, cfgString } from './config'
import { ensureContentSchema } from './content'

/**
 * SEO/GEO 唯一出口（O2）：canonical、robots、sitemap、RSS、llms、JSON-LD 数据源。
 * 付费正文永不进公开 HTML/API/结构化数据/llms；只给标题/摘要/目录/试读标记。
 * 正式域名未定前 canonical_origin 为空时回落请求 origin / mail.site_origin，不散播临时域名到提交。
 */

function cfgStr(key: string, fallback = ''): string { try { return cfgString(key) || fallback } catch { return fallback } }
function cfgFlag(key: string, fallback: boolean): boolean { try { return cfgBool(key) } catch { return fallback } }

export function ensureSeoSchema() {
  ensureContentSchema()
  const db = useDb()
  const addCol = (table: string, col: string, ddl: string) => {
    const cols = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]
    if (cols.length && !cols.some((c) => c.name === col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${ddl}`)
  }
  for (const table of ['posts', 'collections']) {
    addCol(table, 'seo_title', "seo_title TEXT NOT NULL DEFAULT ''")
    addCol(table, 'seo_description', "seo_description TEXT NOT NULL DEFAULT ''")
    addCol(table, 'social_image', "social_image TEXT NOT NULL DEFAULT ''")
    addCol(table, 'canonical_path', "canonical_path TEXT NOT NULL DEFAULT ''")
    addCol(table, 'author_id', 'author_id INTEGER')
    addCol(table, 'published_at', 'published_at TEXT')
    addCol(table, 'indexable', 'indexable INTEGER NOT NULL DEFAULT 1')
  }
  addCol('collections', 'summary', "summary TEXT NOT NULL DEFAULT ''")
  addCol('posts', 'tags', "tags TEXT NOT NULL DEFAULT ''")
  db.exec(`
CREATE TABLE IF NOT EXISTS authors (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  bio TEXT NOT NULL DEFAULT '',
  avatar_url TEXT NOT NULL DEFAULT '',
  homepage_url TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS url_redirects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  old_path TEXT NOT NULL UNIQUE,
  new_path TEXT NOT NULL,
  status_code INTEGER NOT NULL DEFAULT 301,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
INSERT OR IGNORE INTO authors(slug, display_name, bio) VALUES('daniel', 'Daniel', '元弈站长，记录 AI 内容创作、产品与增长实践。');
`)
}

export function canonicalOrigin(requestOrigin = ''): string {
  const configured = cfgStr('site.canonical_origin').replace(/\/$/, '')
  if (configured) return configured
  const mailOrigin = cfgStr('mail.site_origin').replace(/\/$/, '')
  if (mailOrigin) return mailOrigin
  return requestOrigin.replace(/\/$/, '') || 'http://localhost:3200'
}
export function absoluteUrl(path: string, requestOrigin = ''): string {
  const p = path.startsWith('/') ? path : `/${path}`
  return `${canonicalOrigin(requestOrigin)}${p}`
}

export function collectionCanonicalPath(c: {
  slug: string; board: string; canonical_path?: string; access?: string; price?: number
}): string {
  if (c.canonical_path) return c.canonical_path
  if (c.board === 'paid' || c.access === 'paid' || Number(c.price || 0) > 0) return `/paid/${c.slug}`
  return c.board === 'tech' ? '/tech' : `/wiki/${c.slug}`
}
export function postCanonicalPath(p: {
  slug: string; board: string; canonical_path?: string; collection_slug?: string | null; collection_access?: string | null
}): string {
  if (p.canonical_path) return p.canonical_path
  if (p.board === 'tech') return `/tech/${p.slug}`
  if ((p.board === 'paid' || p.collection_access === 'paid') && p.collection_slug) return `/paid/${p.collection_slug}`
  if (p.collection_slug) return `/wiki/${p.collection_slug}`
  return `/wiki`
}

const xmlEscape = (s: unknown) => String(s ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&apos;')

const PRIVATE_PATHS = ['/admin', '/api/', '/account', '/login', '/register', '/forgot-password', '/paid/mine', '/*?*']

export function robotsTxt(requestOrigin = ''): string {
  const origin = canonicalOrigin(requestOrigin)
  const lines = ['User-agent: *', 'Allow: /', ...PRIVATE_PATHS.map((p) => `Disallow: ${p}`), '']
  // 搜索型 AI 爬虫默认放行（想被引用）；专属分组不叠加 * 规则，私有路径须重复声明
  for (const bot of ['OAI-SearchBot', 'PerplexityBot', 'Claude-SearchBot']) {
    lines.push(`User-agent: ${bot}`, 'Allow: /', ...PRIVATE_PATHS.map((p) => `Disallow: ${p}`), '')
  }
  const trainingAllowed = cfgFlag('seo.ai_training_crawlers_allowed', false)
  for (const bot of ['GPTBot', 'Google-Extended', 'CCBot', 'ClaudeBot']) {
    lines.push(`User-agent: ${bot}`, trainingAllowed ? 'Allow: /' : 'Disallow: /', '')
  }
  lines.push(`Sitemap: ${origin}/sitemap.xml`, '')
  return lines.join('\n')
}

type SitemapEntry = { path: string; lastmod?: string | null }
function sitemapXml(entries: SitemapEntry[], requestOrigin = ''): string {
  const urls = entries.map((e) => {
    const lastmod = e.lastmod ? `<lastmod>${xmlEscape(String(e.lastmod).slice(0, 10))}</lastmod>` : ''
    return `<url><loc>${xmlEscape(absoluteUrl(e.path, requestOrigin))}</loc>${lastmod}</url>`
  }).join('')
  return `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls}</urlset>`
}

export function sitemapIndexXml(requestOrigin = ''): string {
  const origin = canonicalOrigin(requestOrigin)
  const files = ['pages', 'collections', 'posts']
  const items = files.map((f) => `<sitemap><loc>${xmlEscape(`${origin}/sitemaps/${f}.xml`)}</loc></sitemap>`).join('')
  return `<?xml version="1.0" encoding="UTF-8"?><sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${items}</sitemapindex>`
}

export function sitemapSectionXml(section: string, requestOrigin = ''): string {
  ensureSeoSchema()
  const db = useDb()
  if (section === 'pages') {
    return sitemapXml([
      { path: '/' }, { path: '/wiki' }, { path: '/tech' }, { path: '/paid' },
      { path: '/about' }, { path: '/author/daniel' },
    ], requestOrigin)
  }
  if (section === 'collections') {
    const rows = db.prepare(
      `SELECT slug, board, canonical_path, access, price, updated_at FROM collections
       WHERE status = 'published' AND COALESCE(indexable, 1) = 1 ORDER BY sort, id`,
    ).all() as any[]
    const seen = new Set<string>()
    const entries: SitemapEntry[] = []
    for (const r of rows) {
      const path = collectionCanonicalPath(r)
      if (seen.has(path)) continue
      seen.add(path)
      entries.push({ path, lastmod: r.updated_at })
    }
    return sitemapXml(entries, requestOrigin)
  }
  const rows = db.prepare(
    `SELECT p.slug, p.board, p.canonical_path, p.updated_at, c.slug AS collection_slug, c.access AS collection_access
     FROM posts p LEFT JOIN collections c ON c.id = p.collection_id
     WHERE p.status = 'published' AND COALESCE(p.indexable, 1) = 1
       AND (p.collection_id IS NULL OR c.status = 'published')
     ORDER BY p.updated_at DESC LIMIT 5000`,
  ).all() as any[]
  const seen = new Set<string>()
  const entries: SitemapEntry[] = []
  for (const r of rows) {
    const path = postCanonicalPath(r)
    if (seen.has(path)) continue
    seen.add(path)
    entries.push({ path, lastmod: r.updated_at })
  }
  return sitemapXml(entries, requestOrigin)
}

export function feedXml(requestOrigin = ''): string {
  ensureSeoSchema()
  const origin = canonicalOrigin(requestOrigin)
  const rows = useDb().prepare(
    `SELECT slug, title, summary, seo_description, updated_at, published_at, created_at
     FROM posts WHERE status = 'published' AND board = 'tech' AND COALESCE(indexable, 1) = 1
       AND access = 'free' AND COALESCE(price, 0) = 0
     ORDER BY COALESCE(published_at, created_at) DESC LIMIT 50`,
  ).all() as any[]
  const items = rows.map((r) => `<item><title>${xmlEscape(r.title)}</title><link>${xmlEscape(`${origin}/tech/${r.slug}`)}</link><guid>${xmlEscape(`${origin}/tech/${r.slug}`)}</guid><description>${xmlEscape(r.seo_description || r.summary || '')}</description><pubDate>${new Date(r.published_at || r.created_at).toUTCString()}</pubDate></item>`).join('')
  return `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>元弈技术分享</title><link>${xmlEscape(origin)}/tech</link><description>元弈技术分享与实践记录</description>${items}</channel></rss>`
}

export function llmsTxt(requestOrigin = ''): string {
  ensureSeoSchema()
  const origin = canonicalOrigin(requestOrigin)
  const collections = useDb().prepare(
    `SELECT slug, title, subtitle, summary, board, canonical_path, access, price FROM collections
     WHERE status = 'published' AND COALESCE(indexable, 1) = 1
       AND access = 'free' AND COALESCE(price, 0) = 0
     ORDER BY sort, id LIMIT 100`,
  ).all() as any[]
  const posts = useDb().prepare(
    `SELECT p.slug, p.title, p.summary, p.board, p.canonical_path, c.slug AS collection_slug
     FROM posts p LEFT JOIN collections c ON c.id = p.collection_id
     WHERE p.status = 'published' AND COALESCE(p.indexable, 1) = 1 AND p.access = 'free'
       AND COALESCE(p.price, 0) = 0
       AND (p.collection_id IS NULL OR (c.status = 'published' AND c.access = 'free'))
     ORDER BY p.updated_at DESC LIMIT 100`,
  ).all() as any[]
  const lines = [
    '# 元弈官网', '',
    '> 元弈：AI 内容创作、知识库、技术分享与知识付费。以下只列公开页与免费内容，付费正文不在此开放。', '',
    '## 入口',
    `- [首页](${origin}/)`,
    `- [知识库](${origin}/wiki)`,
    `- [技术分享](${origin}/tech)`,
    `- [知识付费](${origin}/paid)`,
    `- [关于](${origin}/about)`, '',
    '## 合集',
    ...collections.map((c) => `- [${c.title}](${origin}${collectionCanonicalPath(c)})${c.summary || c.subtitle ? `：${c.summary || c.subtitle}` : ''}`),
    '', '## 免费文章',
    ...posts.map((p) => `- [${p.title}](${origin}${postCanonicalPath(p)})${p.summary ? `：${p.summary}` : ''}`),
    '',
  ]
  return lines.join('\n')
}

export function seoHealth() {
  ensureSeoSchema()
  const db = useDb()
  const count = (sql: string) => Number((db.prepare(sql).get() as any)?.n ?? 0)
  return {
    collections_total: count("SELECT COUNT(*) AS n FROM collections WHERE status = 'published'"),
    posts_total: count("SELECT COUNT(*) AS n FROM posts WHERE status = 'published'"),
    posts_missing_summary: count("SELECT COUNT(*) AS n FROM posts WHERE status = 'published' AND (summary = '' AND seo_description = '')"),
    posts_missing_cover: count("SELECT COUNT(*) AS n FROM posts WHERE status = 'published' AND cover = '' AND social_image = ''"),
    posts_missing_author: count('SELECT COUNT(*) AS n FROM posts WHERE status = \'published\' AND author_id IS NULL'),
    collections_missing_summary: count("SELECT COUNT(*) AS n FROM collections WHERE status = 'published' AND summary = '' AND subtitle = ''"),
    duplicate_post_titles: db.prepare(
      "SELECT title, COUNT(*) AS n FROM posts WHERE status = 'published' GROUP BY title HAVING n > 1 ORDER BY n DESC LIMIT 20",
    ).all(),
    orphan_posts: count("SELECT COUNT(*) AS n FROM posts WHERE status = 'published' AND collection_id IS NULL AND board != 'tech'"),
    redirects_total: count('SELECT COUNT(*) AS n FROM url_redirects'),
    canonical_origin: canonicalOrigin(),
    canonical_origin_configured: !!cfgStr('site.canonical_origin'),
    ai_training_crawlers_allowed: cfgFlag('seo.ai_training_crawlers_allowed', false),
    indexing: indexingReadiness(),
    geo: geoSummary(),
    submissions: recentSubmissions(),
  }
}

export function recordRedirect(old_path: string, new_path: string, status_code = 301) {
  ensureSeoSchema()
  if (!old_path.startsWith('/') || !new_path.startsWith('/') || old_path === new_path) return
  const db = useDb()
  // 链压平 A→B→C 变 A→C；新路径被内容复用时删掉以它为旧址的记录防环
  db.prepare('UPDATE url_redirects SET new_path = ? WHERE new_path = ?').run(new_path, old_path)
  db.prepare('DELETE FROM url_redirects WHERE old_path = ?').run(new_path)
  db.prepare(
    `INSERT INTO url_redirects(old_path, new_path, status_code) VALUES(?, ?, ?)
     ON CONFLICT(old_path) DO UPDATE SET new_path = excluded.new_path, status_code = excluded.status_code`,
  ).run(old_path, new_path, status_code)
}
export function findRedirect(path: string) {
  ensureSeoSchema()
  return useDb().prepare('SELECT old_path, new_path, status_code FROM url_redirects WHERE old_path = ?').get(path) as
    | { old_path: string; new_path: string; status_code: number } | undefined
}

/** 收录就绪检测：提交≠抓取≠收录≠AI引用；无正式公网域名时只检测、绝不外发提交。 */
function ensureGeoTables() {
  ensureSeoSchema()
  useDb().exec(`
CREATE TABLE IF NOT EXISTS geo_checks (
  id INTEGER PRIMARY KEY AUTOINCREMENT, question TEXT NOT NULL,
  ai_platform TEXT NOT NULL DEFAULT '', cited INTEGER NOT NULL DEFAULT 0,
  cited_url TEXT NOT NULL DEFAULT '', competitor_sources TEXT NOT NULL DEFAULT '',
  gap_note TEXT NOT NULL DEFAULT '', checked_at TEXT NOT NULL DEFAULT (datetime('now')),
  created_by TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS seo_submissions (
  id INTEGER PRIMARY KEY AUTOINCREMENT, channel TEXT NOT NULL,
  url TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'pending',
  receipt TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now'))
);`)
}

export function indexablePaths(): string[] {
  ensureSeoSchema()
  const db = useDb()
  const paths = ['/', '/wiki', '/tech', '/paid', '/about', '/author/daniel']
  const collections = db.prepare(
    `SELECT slug, board, canonical_path, access, price FROM collections
     WHERE status = 'published' AND COALESCE(indexable, 1) = 1 ORDER BY sort, id`,
  ).all() as any[]
  for (const r of collections) paths.push(collectionCanonicalPath(r))
  const posts = db.prepare(
    `SELECT p.slug, p.board, p.canonical_path, c.slug AS collection_slug, c.access AS collection_access
     FROM posts p LEFT JOIN collections c ON c.id = p.collection_id
     WHERE p.status = 'published' AND COALESCE(p.indexable, 1) = 1
       AND (p.collection_id IS NULL OR c.status = 'published')
     ORDER BY p.updated_at DESC LIMIT 5000`,
  ).all() as any[]
  for (const r of posts) paths.push(postCanonicalPath(r))
  return [...new Set(paths)]
}

function publicOrigin() {
  const configured = cfgStr('site.canonical_origin').replace(/\/$/, '')
  if (!configured) return { origin: '', ready: false, reason: '未在后台配置正式站点域名' }
  try {
    const u = new URL(configured)
    const host = u.hostname.toLowerCase()
    const privateHost = host === 'localhost' || host.endsWith('.local')
      || /^127\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host)
      || /^172\.(1[6-9]|2\d|3[01])\./.test(host) || host === '::1'
    if (u.protocol !== 'https:') return { origin: configured, ready: false, reason: '正式域名须使用 https' }
    if (privateHost) return { origin: configured, ready: false, reason: '当前是本机/内网地址，搜索引擎抓不到' }
    return { origin: configured, ready: true, reason: '' }
  } catch { return { origin: configured, ready: false, reason: '正式站点域名格式不正确' } }
}

export function indexingReadiness() {
  const pub = publicOrigin()
  const origin = pub.origin || canonicalOrigin()
  const paths = indexablePaths()
  const item = (key: string, label: string, ready: boolean, detail: string) =>
    ({ key, label, status: ready ? 'ready' : 'blocked', detail })
  return {
    ready_to_submit: pub.ready,
    canonical_origin: origin,
    canonical_origin_configured: !!cfgStr('site.canonical_origin'),
    blocked_reason: pub.ready ? '' : pub.reason,
    indexable_url_count: paths.length,
    sitemap_url: `${origin}/sitemap.xml`,
    baidu_sitemap_urls: ['pages', 'collections', 'posts'].map((s) => `${origin}/sitemaps/${s}.xml`),
    robots_url: `${origin}/robots.txt`,
    llms_url: `${origin}/llms.txt`,
    checklist: [
      item('domain', '正式公网域名 + HTTPS', pub.ready, pub.ready ? origin : pub.reason),
      item('sitemap', 'sitemap 可提交清单', paths.length > 0, `${paths.length} 个可收录 URL（只含已发布、可索引、canonical 页）`),
      item('robots', 'robots 放行公开页与搜索型 AI 爬虫', true, '后台/账号/接口已禁抓；OAI-SearchBot、PerplexityBot 默认放行'),
      item('baidu_verification', '百度站长验证值', !!cfgStr('seo.baidu_site_verification'), cfgStr('seo.baidu_site_verification') ? '已配置，域名上线后在百度平台验证' : '未配置（后台站点设置填写）'),
      item('google_verification', 'Google 站长验证值', !!cfgStr('seo.google_site_verification'), cfgStr('seo.google_site_verification') ? '已配置，域名上线后在 Search Console 验证' : '未配置（也可用 DNS 验证）'),
      item('bing_verification', 'Bing 站长验证值', !!cfgStr('seo.bing_site_verification'), cfgStr('seo.bing_site_verification') ? '已配置，域名上线后在 Bing 平台验证' : '未配置（可从 Google 导入）'),
      item('indexnow_key', 'IndexNow Key', !!cfgStr('seo.indexnow_key'), cfgStr('seo.indexnow_key') ? '已配置，可在域名上线后推送 Bing 等' : '未配置（后台站点设置填写）'),
      item('baidu_push_token', '百度普通收录推送 Token', !!cfgStr('seo.baidu_push_token'), cfgStr('seo.baidu_push_token') ? '已配置，可在域名上线后 API 推送' : '未配置（百度验证站点后获取）'),
    ],
    channels: {
      baidu: { verification_configured: !!cfgStr('seo.baidu_site_verification'), push_token_configured: !!cfgStr('seo.baidu_push_token'), sitemap_urls: ['pages', 'collections', 'posts'].map((s) => `${origin}/sitemaps/${s}.xml`) },
      google: { verification_configured: !!cfgStr('seo.google_site_verification'), sitemap_url: `${origin}/sitemap.xml`, note: '普通页面不用 Indexing API，靠 sitemap + 内链 + URL Inspection' },
      bing: { verification_configured: !!cfgStr('seo.bing_site_verification'), sitemap_url: `${origin}/sitemap.xml` },
      indexnow: { key_configured: !!cfgStr('seo.indexnow_key'), key_location: `${origin}/indexnow-key.txt`, note: '只通知 Bing 等参与引擎，不含 Google/百度' },
    },
  }
}

export function geoSummary() {
  ensureGeoTables()
  const db = useDb()
  const row = db.prepare(
    `SELECT COUNT(*) AS total, SUM(cited) AS cited, MAX(checked_at) AS last_checked_at FROM geo_checks`,
  ).get() as any
  const total = Number(row?.total ?? 0)
  const cited = Number(row?.cited ?? 0)
  const hasSessions = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='analytics_sessions'").get()
  const bots = hasSessions ? db.prepare(
    `SELECT bot_name, COUNT(*) AS sessions FROM analytics_sessions
     WHERE is_bot = 1 AND started_at > datetime('now', '-30 days')
     GROUP BY bot_name ORDER BY sessions DESC LIMIT 12`,
  ).all() : []
  return {
    checks_total: total, cited_total: cited,
    citation_rate: total ? Math.round((cited / total) * 1000) / 10 : null,
    last_checked_at: row?.last_checked_at ?? null,
    bot_sessions_30d: bots,
    note: '引用率来自固定问题人工抽查；爬虫会话来自第一方分析。无正式域名时引用必然为零，不代表内容质量。',
  }
}

function recentSubmissions() {
  ensureGeoTables()
  return useDb().prepare(
    'SELECT id, channel, url, status, receipt, created_at FROM seo_submissions ORDER BY id DESC LIMIT 20',
  ).all()
}

function recordSubmission(channel: string, status: string, receipt: unknown) {
  ensureGeoTables()
  const text = (typeof receipt === 'string' ? receipt : JSON.stringify(receipt)).slice(0, 1000)
  const r = useDb().prepare('INSERT INTO seo_submissions(channel, url, status, receipt) VALUES(?, ?, ?, ?)')
    .run(channel, '', status, text)
  return Number(r.lastInsertRowid)
}

/** 正式提交：域名未就绪直接 blocked 不外发；Google/Bing 只回人工提交清单。 */
export async function submitIndexing(channel: string) {
  const readiness = indexingReadiness()
  if (!readiness.ready_to_submit) {
    return { ok: false, blocked: true, channel, reason: readiness.blocked_reason, readiness }
  }
  const origin = readiness.canonical_origin
  const urls = indexablePaths().map((p) => `${origin}${p}`)
  if (channel === 'google' || channel === 'bing') {
    const receipt = { sitemap_url: readiness.sitemap_url, url_count: urls.length, action: channel === 'google' ? '在 Search Console 提交 sitemap，核心页用 URL Inspection 请求编入索引' : '在 Bing Webmaster Tools 提交 sitemap，并启用 IndexNow' }
    const id = recordSubmission(channel, 'manual_required', receipt)
    return { ok: true, blocked: false, channel, status: 'manual_required', submission_id: id, ...receipt }
  }
  if (channel === 'indexnow') {
    const key = cfgStr('seo.indexnow_key')
    if (!key) return { ok: false, blocked: true, channel, reason: '未配置 IndexNow Key', readiness }
    const host = new URL(origin).hostname
    const res = await fetch('https://api.indexnow.org/indexnow', {
      method: 'POST', headers: { 'content-type': 'application/json; charset=utf-8' },
      body: JSON.stringify({ host, key, keyLocation: `${origin}/indexnow-key.txt`, urlList: urls.slice(0, 10000) }),
      signal: AbortSignal.timeout(15000),
    })
    const status = res.status === 200 || res.status === 202 ? 'submitted' : 'failed'
    const receipt = { http_status: res.status, url_count: Math.min(urls.length, 10000), note: '200/202 只表示已收到，不代表已抓取或收录' }
    const id = recordSubmission(channel, status, receipt)
    return { ok: status === 'submitted', blocked: false, channel, status, submission_id: id, ...receipt }
  }
  if (channel === 'baidu') {
    const token = cfgStr('seo.baidu_push_token')
    if (!token) return { ok: false, blocked: true, channel, reason: '未配置百度普通收录推送 Token', readiness }
    const host = new URL(origin).hostname
    const res = await fetch(`https://data.zz.baidu.com/urls?site=${encodeURIComponent(host)}&token=${encodeURIComponent(token)}`, {
      method: 'POST', headers: { 'content-type': 'text/plain' },
      body: urls.slice(0, 2000).join('\n'), signal: AbortSignal.timeout(15000),
    })
    const text = (await res.text()).slice(0, 500)
    const status = res.ok ? 'submitted' : 'failed'
    const receipt = { http_status: res.status, url_count: Math.min(urls.length, 2000), response: text, note: '推送成功只缩短发现时间，不保证收录' }
    const id = recordSubmission(channel, status, receipt)
    return { ok: status === 'submitted', blocked: false, channel, status, submission_id: id, ...receipt }
  }
  return { ok: false, blocked: true, channel, reason: '未知渠道', readiness }
}
