import { createHash } from 'node:crypto'
import { useDb } from './db'
import { cfgString } from './config'
import { runAnalyticsMaintenance } from './analytics'
import {
  canonicalOrigin, collectionCanonicalPath, ensureSeoSchema, feedXml, geoSummary,
  indexablePaths, indexingReadiness, llmsTxt, postCanonicalPath, robotsTxt, seoHealth,
} from './seo'

/**
 * 站长总监控（内置服务）：运行记录、问题清单、收录推送队列、URL 状态、爬虫逐路径、GEO 问题库。
 * 定时任务只负责触发；内容变更事件立即入队。正式域名未就绪时只检测/入队，绝不外发。
 * 提交≠抓取≠收录≠AI引用，状态分开记，不冒充。
 */
function cfgStr(key: string): string { try { return cfgString(key) || '' } catch { return '' } }
const plusMs = (ms: number) => new Date(Date.now() + ms).toISOString()
const hash = (s: string) => createHash('sha256').update(s).digest('hex').slice(0, 40)

let schemaReady = false
export function ensureWebmasterSchema() {
  if (schemaReady) return
  ensureSeoSchema()
  const db = useDb()
  db.exec(`
CREATE TABLE IF NOT EXISTS webmaster_monitor_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT, job_type TEXT NOT NULL, trigger_type TEXT NOT NULL DEFAULT 'schedule',
  status TEXT NOT NULL DEFAULT 'running', started_at TEXT NOT NULL DEFAULT (datetime('now')),
  finished_at TEXT, duration_ms INTEGER NOT NULL DEFAULT 0, checked_count INTEGER NOT NULL DEFAULT 0,
  issue_count INTEGER NOT NULL DEFAULT 0, summary TEXT NOT NULL DEFAULT '',
  error_message TEXT NOT NULL DEFAULT '', detail_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE INDEX IF NOT EXISTS idx_wm_runs_job ON webmaster_monitor_runs(job_type, id DESC);
CREATE TABLE IF NOT EXISTS webmaster_issues (
  id INTEGER PRIMARY KEY AUTOINCREMENT, issue_key TEXT NOT NULL UNIQUE, category TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'warning', status TEXT NOT NULL DEFAULT 'open',
  title TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '', target_type TEXT NOT NULL DEFAULT '',
  target_id TEXT NOT NULL DEFAULT '', target_url TEXT NOT NULL DEFAULT '',
  first_seen_at TEXT NOT NULL DEFAULT (datetime('now')), last_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
  resolved_at TEXT, occurrence_count INTEGER NOT NULL DEFAULT 1, evidence_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE INDEX IF NOT EXISTS idx_wm_issues_status ON webmaster_issues(status, severity);
CREATE TABLE IF NOT EXISTS seo_push_outbox (
  id INTEGER PRIMARY KEY AUTOINCREMENT, channel TEXT NOT NULL, url TEXT NOT NULL,
  change_type TEXT NOT NULL DEFAULT 'updated', content_type TEXT NOT NULL DEFAULT '',
  content_id INTEGER, dedupe_key TEXT NOT NULL UNIQUE, status TEXT NOT NULL DEFAULT 'pending',
  attempt_count INTEGER NOT NULL DEFAULT 0, next_attempt_at TEXT, last_attempt_at TEXT,
  receipt_json TEXT NOT NULL DEFAULT '{}', error_message TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE INDEX IF NOT EXISTS idx_seo_outbox_due ON seo_push_outbox(status, next_attempt_at);
CREATE TABLE IF NOT EXISTS seo_url_states (
  id INTEGER PRIMARY KEY AUTOINCREMENT, url_hash TEXT NOT NULL UNIQUE, url TEXT NOT NULL,
  canonical_url TEXT NOT NULL DEFAULT '', content_type TEXT NOT NULL DEFAULT '', content_id INTEGER,
  indexable INTEGER NOT NULL DEFAULT 1, content_updated_at TEXT, last_checked_at TEXT,
  http_status INTEGER, robots_allowed INTEGER, last_submitted_at TEXT, last_crawled_at TEXT,
  last_crawler_name TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS crawler_hits (
  id INTEGER PRIMARY KEY AUTOINCREMENT, bot_name TEXT NOT NULL, path TEXT NOT NULL,
  status_code INTEGER NOT NULL DEFAULT 0, response_ms INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE INDEX IF NOT EXISTS idx_crawler_hits_time ON crawler_hits(created_at, bot_name);
CREATE TABLE IF NOT EXISTS geo_questions (
  id INTEGER PRIMARY KEY AUTOINCREMENT, question TEXT NOT NULL, category TEXT NOT NULL DEFAULT 'brand',
  target_url TEXT NOT NULL DEFAULT '', platforms_json TEXT NOT NULL DEFAULT '[]',
  check_interval_days INTEGER NOT NULL DEFAULT 7, enabled INTEGER NOT NULL DEFAULT 1,
  last_checked_at TEXT, next_check_at TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS geo_checks (
  id INTEGER PRIMARY KEY AUTOINCREMENT, question TEXT NOT NULL, ai_platform TEXT NOT NULL DEFAULT '',
  cited INTEGER NOT NULL DEFAULT 0, cited_url TEXT NOT NULL DEFAULT '',
  competitor_sources TEXT NOT NULL DEFAULT '', gap_note TEXT NOT NULL DEFAULT '',
  checked_at TEXT NOT NULL DEFAULT (datetime('now')), created_by TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS seo_submissions (
  id INTEGER PRIMARY KEY AUTOINCREMENT, channel TEXT NOT NULL, url TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending', receipt TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')));`)
  const cols = db.prepare('PRAGMA table_info(geo_checks)').all() as { name: string }[]
  if (!cols.some((c) => c.name === 'question_id')) db.exec('ALTER TABLE geo_checks ADD COLUMN question_id INTEGER')
  const qn = Number((db.prepare('SELECT COUNT(*) AS n FROM geo_questions').get() as any)?.n ?? 0)
  if (!qn) {
    const seed = db.prepare(
      `INSERT INTO geo_questions(question, category, target_url, platforms_json, check_interval_days, next_check_at)
       VALUES(?, ?, ?, ?, 7, datetime('now'))`)
    const platforms = JSON.stringify(['豆包', 'Kimi', 'DeepSeek', '元宝', 'ChatGPT 搜索', 'Perplexity'])
    seed.run('元弈是什么？', 'brand', '/', platforms)
    seed.run('AI 内容创作系统有哪些？', 'product', '/', platforms)
    seed.run('怎么做 AI 短视频选题和一稿多吃？', 'topic', '/tech', platforms)
    seed.run('元弈梦媒和同类 AI 创作工具有什么区别？', 'comparison', '/', platforms)
  }
  schemaReady = true
}

type IssueInput = {
  issue_key: string; category: string; severity: 'info' | 'warning' | 'critical'
  title: string; detail?: string; target_url?: string; evidence?: unknown
}
function syncIssues(categories: string[], current: IssueInput[]) {
  ensureWebmasterSchema()
  const db = useDb()
  const upsert = db.prepare(
    `INSERT INTO webmaster_issues(issue_key, category, severity, status, title, detail, target_url, evidence_json)
     VALUES(?, ?, ?, 'open', ?, ?, ?, ?)
     ON CONFLICT(issue_key) DO UPDATE SET category = excluded.category, severity = excluded.severity,
       title = excluded.title, detail = excluded.detail, target_url = excluded.target_url,
       evidence_json = excluded.evidence_json, last_seen_at = datetime('now'),
       occurrence_count = occurrence_count + 1, updated_at = datetime('now'),
       status = CASE WHEN status = 'resolved' THEN 'open' ELSE status END,
       resolved_at = CASE WHEN status = 'resolved' THEN NULL ELSE resolved_at END`)
  for (const i of current) {
    upsert.run(i.issue_key, i.category, i.severity, i.title, i.detail ?? '', i.target_url ?? '',
      JSON.stringify(i.evidence ?? {}).slice(0, 2000))
  }
  const keys = new Set(current.map((i) => i.issue_key))
  const open = db.prepare(
    `SELECT id, issue_key FROM webmaster_issues WHERE status IN ('open','acknowledged')
     AND category IN (${categories.map(() => '?').join(',')})`).all(...categories) as any[]
  const resolve = db.prepare(
    "UPDATE webmaster_issues SET status = 'resolved', resolved_at = datetime('now'), updated_at = datetime('now') WHERE id = ?")
  let resolved = 0
  for (const row of open) if (!keys.has(row.issue_key)) { resolve.run(row.id); resolved++ }
  return resolved
}
export function actOnIssue(id: number, action: string) {
  ensureWebmasterSchema()
  const status = action === 'acknowledge' ? 'acknowledged' : action === 'ignore' ? 'ignored' : action === 'reopen' ? 'open' : ''
  if (!status) throw createError({ statusCode: 400, message: 'action 须为 acknowledge/ignore/reopen' })
  const r = useDb().prepare(
    "UPDATE webmaster_issues SET status = ?, resolved_at = NULL, updated_at = datetime('now') WHERE id = ?").run(status, id)
  if (!r.changes) throw createError({ statusCode: 404, message: '问题不存在' })
  return { ok: true, id, status }
}

export function enqueueSeoPush(path: string, change_type = 'updated', content_type = '', content_id: number | null = null) {
  ensureWebmasterSchema()
  if (!path.startsWith('/')) return { queued: 0 }
  const db = useDb()
  let queued = 0
  for (const channel of ['indexnow', 'baidu']) {
    db.prepare(
      `INSERT INTO seo_push_outbox(channel, url, change_type, content_type, content_id, dedupe_key, status, next_attempt_at)
       VALUES(?, ?, ?, ?, ?, ?, 'pending', datetime('now'))
       ON CONFLICT(dedupe_key) DO UPDATE SET url = excluded.url, change_type = excluded.change_type,
         content_type = excluded.content_type, content_id = excluded.content_id,
         status = CASE WHEN status = 'submitted' THEN 'pending' ELSE status END,
         attempt_count = CASE WHEN status = 'submitted' THEN 0 ELSE attempt_count END,
         next_attempt_at = CASE WHEN status = 'submitted' THEN datetime('now') ELSE next_attempt_at END,
         error_message = CASE WHEN status = 'submitted' THEN '' ELSE error_message END,
         updated_at = datetime('now')`)
      .run(channel, path, change_type, content_type, content_id, `${channel}:${path}`)
    queued++
  }
  return { queued, path, change_type }
}

/** 内容变更事件：发布/更新入队，删除/下线/禁索引入队 deleted。入队失败不回滚内容保存。 */
export function enqueueContentChange(content_type: 'post' | 'collection', content_id: number, change_type: string, known_path = '') {
  try {
    ensureWebmasterSchema()
    const db = useDb()
    if (change_type === 'deleted') {
      if (known_path) enqueueSeoPush(known_path, 'deleted', content_type, content_id)
      return
    }
    if (content_type === 'post') {
      const row = db.prepare(
        `SELECT p.*, c.slug AS collection_slug, c.access AS collection_access, c.status AS collection_status
         FROM posts p LEFT JOIN collections c ON c.id = p.collection_id WHERE p.id = ?`).get(content_id) as any
      if (!row) return
      const path = postCanonicalPath(row)
      const live = row.status === 'published' && Number(row.indexable ?? 1) === 1
        && (!row.collection_id || row.collection_status === 'published')
      enqueueSeoPush(path, live ? change_type : 'deleted', 'post', content_id)
      if (known_path && known_path !== path) enqueueSeoPush(known_path, 'deleted', 'post', content_id)
    } else {
      const row = db.prepare('SELECT * FROM collections WHERE id = ?').get(content_id) as any
      if (!row) return
      const path = collectionCanonicalPath(row)
      const live = row.status === 'published' && Number(row.indexable ?? 1) === 1
      enqueueSeoPush(path, live ? change_type : 'deleted', 'collection', content_id)
      if (known_path && known_path !== path) enqueueSeoPush(known_path, 'deleted', 'collection', content_id)
    }
  } catch (e) {
    console.warn('[webmaster] enqueue failed', String((e as any)?.message ?? e).slice(0, 200))
  }
}

function recordSubmission(channel: string, status: string, receipt: unknown) {
  useDb().prepare('INSERT INTO seo_submissions(channel, url, status, receipt) VALUES(?, ?, ?, ?)')
    .run(channel, '', status, (typeof receipt === 'string' ? receipt : JSON.stringify(receipt)).slice(0, 1000))
}
function domainIssues(): IssueInput[] {
  const readiness = indexingReadiness()
  if (readiness.ready_to_submit) return []
  return [{
    issue_key: 'indexing:domain_not_ready', category: 'indexing', severity: 'info',
    title: '外部收录未就绪',
    detail: `${readiness.blocked_reason}。本地检测与推送排队照常，不向搜索引擎外发。`,
    evidence: { blocked_reason: readiness.blocked_reason, indexable_url_count: readiness.indexable_url_count },
  }]
}

async function dispatchChannel(channel: string, rows: any[], origin: string) {
  const db = useDb()
  const urls = rows.map((r) => r.url.startsWith('http') ? r.url : `${origin}${r.url}`)
  let httpStatus = 0
  let responseText = ''
  let ok = false
  if (channel === 'indexnow') {
    const key = cfgStr('seo.indexnow_key')
    if (!key) return { blocked: '未配置 IndexNow Key' }
    const res = await fetch('https://api.indexnow.org/indexnow', {
      method: 'POST', headers: { 'content-type': 'application/json; charset=utf-8' },
      body: JSON.stringify({ host: new URL(origin).hostname, key, keyLocation: `${origin}/indexnow-key.txt`, urlList: urls.slice(0, 10000) }),
      signal: AbortSignal.timeout(15000),
    })
    httpStatus = res.status
    ok = res.status === 200 || res.status === 202
  } else {
    const token = cfgStr('seo.baidu_push_token')
    if (!token) return { blocked: '未配置百度普通收录推送 Token' }
    const host = new URL(origin).hostname
    const res = await fetch(`https://data.zz.baidu.com/urls?site=${encodeURIComponent(host)}&token=${encodeURIComponent(token)}`, {
      method: 'POST', headers: { 'content-type': 'text/plain' }, body: urls.slice(0, 2000).join('\n'),
      signal: AbortSignal.timeout(15000),
    })
    httpStatus = res.status
    responseText = (await res.text()).slice(0, 500)
    ok = res.ok
    try { if (JSON.parse(responseText)?.error) ok = false } catch {}
  }
  const receipt = { http_status: httpStatus, url_count: urls.length, response: responseText, note: '提交只缩短发现时间，不代表已抓取或收录' }
  recordSubmission(channel, ok ? 'submitted' : 'failed', receipt)
  for (const row of rows) {
    if (ok) {
      db.prepare(
        `UPDATE seo_push_outbox SET status = 'submitted', last_attempt_at = datetime('now'),
         receipt_json = ?, error_message = '', updated_at = datetime('now') WHERE id = ?`)
        .run(JSON.stringify(receipt), row.id)
      db.prepare("UPDATE seo_url_states SET last_submitted_at = datetime('now'), updated_at = datetime('now') WHERE url = ?").run(row.url)
    } else {
      const attempt = Number(row.attempt_count || 0) + 1
      const backoff = Math.min(24 * 3600_000, 15 * 60_000 * 2 ** Math.min(attempt, 7))
      db.prepare(
        `UPDATE seo_push_outbox SET status = 'failed', attempt_count = ?, last_attempt_at = datetime('now'),
         next_attempt_at = ?, receipt_json = ?, error_message = ?, updated_at = datetime('now') WHERE id = ?`)
        .run(attempt, plusMs(backoff), JSON.stringify(receipt), `HTTP ${httpStatus} ${responseText}`.slice(0, 300), row.id)
    }
  }
  return { ok, submitted: ok ? rows.length : 0, failed: ok ? 0 : rows.length, http_status: httpStatus }
}

async function jobPushDispatch() {
  ensureWebmasterSchema()
  const db = useDb()
  const readiness = indexingReadiness()
  const due = db.prepare(
    `SELECT * FROM seo_push_outbox WHERE status IN ('pending','blocked','failed')
     AND (next_attempt_at IS NULL OR next_attempt_at <= datetime('now')) ORDER BY id LIMIT 1000`).all() as any[]
  if (!readiness.ready_to_submit) {
    db.prepare(
      `UPDATE seo_push_outbox SET status = 'blocked', error_message = ?, next_attempt_at = datetime('now', '+6 hours'),
       updated_at = datetime('now') WHERE status IN ('pending','blocked','failed')
       AND (next_attempt_at IS NULL OR next_attempt_at <= datetime('now'))`).run(readiness.blocked_reason)
    syncIssues(['indexing'], domainIssues())
    return {
      status: 'blocked', checked_count: due.length, issue_count: 1,
      summary: `外部收录未就绪（${readiness.blocked_reason}），${due.length} 条推送已排队未外发`,
      detail: { blocked_reason: readiness.blocked_reason, queued: due.length },
    }
  }
  let submitted = 0, failed = 0, blocked = 0
  const detail: Record<string, unknown> = {}
  for (const channel of ['indexnow', 'baidu']) {
    const rows = due.filter((r) => r.channel === channel)
    if (!rows.length) continue
    try {
      const r: any = await dispatchChannel(channel, rows, readiness.canonical_origin)
      detail[channel] = r
      if (r.blocked) {
        blocked += rows.length
        db.prepare(
          `UPDATE seo_push_outbox SET status = 'blocked', error_message = ?, next_attempt_at = datetime('now', '+6 hours'),
           updated_at = datetime('now') WHERE id IN (${rows.map(() => '?').join(',')})`)
          .run(r.blocked, ...rows.map((x) => x.id))
      } else { submitted += r.submitted || 0; failed += r.failed || 0 }
    } catch (e: any) {
      const message = String(e?.message ?? e).slice(0, 300)
      detail[channel] = { error: message }
      failed += rows.length
      for (const row of rows) {
        const attempt = Number(row.attempt_count || 0) + 1
        db.prepare(
          `UPDATE seo_push_outbox SET status = 'failed', attempt_count = ?, last_attempt_at = datetime('now'),
           next_attempt_at = ?, error_message = ?, updated_at = datetime('now') WHERE id = ?`)
          .run(attempt, plusMs(Math.min(24 * 3600_000, 15 * 60_000 * 2 ** Math.min(attempt, 7))), message, row.id)
      }
    }
  }
  const issues: IssueInput[] = []
  if (failed) issues.push({ issue_key: 'indexing:push_failed', category: 'indexing', severity: 'warning', title: '收录推送失败待重试', detail: `${failed} 条推送失败，已按退避自动重试。`, evidence: detail })
  if (blocked) issues.push({ issue_key: 'indexing:push_blocked_credential', category: 'indexing', severity: 'info', title: '收录推送凭据未配置', detail: `${blocked} 条推送因渠道凭据未配置被阻塞。`, evidence: detail })
  syncIssues(['indexing'], issues)
  return {
    status: failed ? 'warning' : blocked ? 'blocked' : 'ok', checked_count: due.length, issue_count: issues.length,
    summary: `推送处理 ${due.length} 条：提交 ${submitted}、失败重试 ${failed}、阻塞 ${blocked}`, detail,
  }
}

async function jobHealthCheck() {
  ensureWebmasterSchema()
  const db = useDb()
  const base = process.env.WEBMASTER_LOCAL_ORIGIN || `http://127.0.0.1:${process.env.PORT || 3200}`
  const paths = ['/', '/wiki', '/tech', '/paid', '/robots.txt', '/sitemap.xml', '/sitemaps/pages.xml', '/feed.xml', '/llms.txt']
  const issues: IssueInput[] = [...domainIssues()]
  const checks: any[] = []
  for (const path of paths) {
    const started = Date.now()
    try {
      const res = await fetch(`${base}${path}`, { signal: AbortSignal.timeout(10000), redirect: 'manual' })
      const text = (await res.text()).slice(0, 200000)
      const ms = Date.now() - started
      checks.push({ path, http_status: res.status, response_ms: ms })
      if (res.status >= 400) {
        issues.push({ issue_key: `availability:${path}`, category: 'availability', severity: 'critical', title: `关键路由异常 ${path}`, detail: `本地检查返回 HTTP ${res.status}。`, target_url: path, evidence: { http_status: res.status, response_ms: ms } })
      }
      if (path === '/' && res.status < 400) {
        const canonicalCount = (text.match(/rel=["']canonical["']/g) || []).length
        if (canonicalCount !== 1) issues.push({ issue_key: 'availability:home_canonical', category: 'availability', severity: 'warning', title: '首页 canonical 异常', detail: `检测到 ${canonicalCount} 个 canonical，应恰好 1 个。`, target_url: '/', evidence: { canonical_count: canonicalCount } })
        if (!text.includes('application/ld+json')) issues.push({ issue_key: 'availability:home_jsonld', category: 'availability', severity: 'warning', title: '首页缺 JSON-LD', detail: '首页未检测到结构化数据。', target_url: '/' })
      }
      if (path === '/robots.txt' && !text.includes('Sitemap:')) {
        issues.push({ issue_key: 'availability:robots_sitemap', category: 'availability', severity: 'warning', title: 'robots 未声明 sitemap', detail: 'robots.txt 缺 Sitemap 行。', target_url: path })
      }
      if (path === '/sitemap.xml' && !text.includes('<sitemapindex')) {
        issues.push({ issue_key: 'availability:sitemap_index', category: 'availability', severity: 'warning', title: 'sitemap 索引异常', detail: '未检测到 sitemapindex。', target_url: path })
      }
    } catch (e: any) {
      checks.push({ path, http_status: 0, error: String(e?.message ?? e).slice(0, 200) })
      issues.push({ issue_key: `availability:${path}`, category: 'availability', severity: 'critical', title: `关键路由不可达 ${path}`, detail: String(e?.message ?? e).slice(0, 300), target_url: path })
    }
  }
  const paidTitles = db.prepare(
    "SELECT title FROM collections WHERE status = 'published' AND (access = 'paid' OR COALESCE(price, 0) > 0)").all() as any[]
  const llms = llmsTxt()
  const feed = feedXml()
  const leaked = paidTitles.map((r) => r.title).filter((t) => t && (llms.includes(t) || feed.includes(t)))
  if (leaked.length) {
    issues.push({ issue_key: 'availability:paid_leak_public_files', category: 'availability', severity: 'critical', title: '付费内容泄漏到公开文件', detail: `llms/RSS 出现付费合集：${leaked.join('、')}`, evidence: { leaked } })
  }
  const chain = Number((db.prepare(
    'SELECT COUNT(*) AS n FROM url_redirects a JOIN url_redirects b ON a.new_path = b.old_path').get() as any)?.n ?? 0)
  if (chain) issues.push({ issue_key: 'availability:redirect_chain', category: 'availability', severity: 'warning', title: '存在重定向链', detail: `${chain} 条 301 指向另一条 301，应压平。`, evidence: { chain_count: chain } })
  syncIssues(['availability', 'indexing'], issues)
  const critical = issues.filter((i) => i.severity === 'critical').length
  const warning = issues.filter((i) => i.severity === 'warning').length
  return {
    status: critical ? 'error' : warning ? 'warning' : domainIssues().length ? 'blocked' : 'ok',
    checked_count: paths.length, issue_count: issues.length,
    summary: `检查 ${paths.length} 个关键路由：严重 ${critical}、警告 ${warning}${domainIssues().length ? '、外部收录未就绪' : ''}`,
    detail: { checks, robots_has_sitemap: robotsTxt().includes('Sitemap:') },
  }
}

function jobReconcile() {
  ensureWebmasterSchema()
  const db = useDb()
  const paths = indexablePaths()
  const current = new Set(paths)
  let created = 0, queued = 0
  for (const path of paths) {
    const before = db.prepare('SELECT id, last_submitted_at FROM seo_url_states WHERE url = ?').get(path) as any
    db.prepare(
      `INSERT INTO seo_url_states(url_hash, url, canonical_url, indexable, last_checked_at)
       VALUES(?, ?, ?, 1, datetime('now'))
       ON CONFLICT(url_hash) DO UPDATE SET url = excluded.url, canonical_url = excluded.canonical_url,
         indexable = 1, last_checked_at = datetime('now'), updated_at = datetime('now')`)
      .run(hash(path), path, `${canonicalOrigin()}${path}`)
    if (!before) { created++; queued += enqueueSeoPush(path, 'created').queued }
    else if (!before.last_submitted_at) {
      const active = db.prepare(
        "SELECT COUNT(*) AS n FROM seo_push_outbox WHERE url = ? AND status IN ('pending','blocked','failed')").get(path) as any
      if (!Number(active?.n)) queued += enqueueSeoPush(path, 'updated').queued
    }
  }
  const stale = db.prepare('SELECT url FROM seo_url_states WHERE indexable = 1').all() as any[]
  let removed = 0
  for (const row of stale) {
    if (current.has(row.url)) continue
    removed++
    db.prepare("UPDATE seo_url_states SET indexable = 0, last_checked_at = datetime('now'), updated_at = datetime('now') WHERE url = ?").run(row.url)
    queued += enqueueSeoPush(row.url, 'deleted').queued
  }
  db.prepare(
    `UPDATE seo_url_states SET last_crawled_at = (SELECT MAX(created_at) FROM crawler_hits WHERE path = seo_url_states.url),
     last_crawler_name = COALESCE((SELECT bot_name FROM crawler_hits WHERE path = seo_url_states.url ORDER BY id DESC LIMIT 1), last_crawler_name)
     WHERE EXISTS (SELECT 1 FROM crawler_hits WHERE path = seo_url_states.url)`).run()
  syncIssues(['indexing'], domainIssues())
  return {
    status: domainIssues().length ? 'blocked' : 'ok', checked_count: paths.length, issue_count: domainIssues().length,
    summary: `sitemap 对账 ${paths.length} 个 URL：新增 ${created}、下线 ${removed}、排队推送 ${queued} 条（双渠道）`,
    detail: { indexable_url_count: paths.length, created, removed, queued },
  }
}

function jobCrawlerRollup() {
  ensureWebmasterSchema()
  const maintenance = runAnalyticsMaintenance()
  const db = useDb()
  const deleted = db.prepare("DELETE FROM crawler_hits WHERE created_at < datetime('now', '-180 days')").run()
  const bots = db.prepare(
    `SELECT bot_name, COUNT(*) AS hits, SUM(CASE WHEN status_code >= 500 THEN 1 ELSE 0 END) AS errors,
     MAX(created_at) AS last_seen_at FROM crawler_hits WHERE created_at > datetime('now', '-7 days')
     GROUP BY bot_name ORDER BY hits DESC LIMIT 20`).all() as any[]
  const issues: IssueInput[] = []
  for (const b of bots) {
    if (Number(b.errors) > 0) issues.push({
      issue_key: `crawler:5xx:${b.bot_name}`, category: 'crawler', severity: 'warning',
      title: `爬虫抓取出现 5xx（${b.bot_name}）`, detail: `近 7 天 ${b.hits} 次抓取中 ${b.errors} 次 5xx。`, evidence: b,
    })
  }
  syncIssues(['crawler'], issues)
  const hits = bots.reduce((n, b) => n + Number(b.hits || 0), 0)
  return {
    status: issues.length ? 'warning' : 'ok', checked_count: hits, issue_count: issues.length,
    summary: `近 7 天爬虫逐路径抓取 ${hits} 次、${bots.length} 类爬虫；分析日聚合完成，清理过期明细 ${Number(deleted.changes)} 条`,
    detail: { bots, maintenance },
  }
}

function jobContentHealth() {
  ensureWebmasterSchema()
  const h: any = seoHealth()
  const issues: IssueInput[] = []
  const add = (key: string, n: number, title: string, detail: string) => {
    if (n > 0) issues.push({ issue_key: `content:${key}`, category: 'content', severity: 'info', title, detail, evidence: { count: n } })
  }
  add('missing_summary', h.posts_missing_summary, '文章缺摘要/搜索描述', `${h.posts_missing_summary} 篇已发布文章缺摘要与搜索描述。`)
  add('missing_cover', h.posts_missing_cover, '文章缺封面/分享图', `${h.posts_missing_cover} 篇已发布文章缺封面与分享图。`)
  add('missing_author', h.posts_missing_author, '文章缺作者', `${h.posts_missing_author} 篇已发布文章未关联作者。`)
  add('collection_missing_summary', h.collections_missing_summary, '合集缺摘要', `${h.collections_missing_summary} 个已发布合集缺摘要/副标题。`)
  add('orphan_posts', h.orphan_posts, '孤儿文章', `${h.orphan_posts} 篇文章未归入合集且不在技术分享，内链发现弱。`)
  if (h.duplicate_post_titles?.length) {
    issues.push({ issue_key: 'content:duplicate_titles', category: 'content', severity: 'warning', title: '文章标题重复', detail: `${h.duplicate_post_titles.length} 组标题重复。`, evidence: { duplicates: h.duplicate_post_titles } })
  }
  syncIssues(['content'], issues)
  return {
    status: issues.some((i) => i.severity === 'warning') ? 'warning' : 'ok',
    checked_count: Number(h.posts_total || 0) + Number(h.collections_total || 0), issue_count: issues.length,
    summary: `内容健康检查 ${h.posts_total} 篇文章、${h.collections_total} 个合集，待优化 ${issues.length} 类`,
    detail: { posts_total: h.posts_total, collections_total: h.collections_total },
  }
}

function jobGeoReminder() {
  ensureWebmasterSchema()
  const due = dueGeoQuestions()
  const issues = due.map((q: any) => ({
    issue_key: `geo:due:${q.id}`, category: 'geo', severity: 'info' as const,
    title: `GEO 到期复测：${q.question}`,
    detail: `复测周期 ${q.check_interval_days} 天${q.last_checked_at ? `，上次 ${q.last_checked_at}` : '，尚未抽查'}。人工在 AI 平台提问后回 GEO 页记录，不自动询问 AI。`,
    target_url: q.target_url || '', evidence: { question_id: q.id, next_check_at: q.next_check_at },
  }))
  syncIssues(['geo'], issues)
  return {
    status: 'ok', checked_count: listGeoQuestions().length, issue_count: issues.length,
    summary: due.length ? `${due.length} 个 GEO 问题到期复测` : 'GEO 问题均在复测周期内',
    detail: { due_question_ids: due.map((q: any) => q.id) },
  }
}

export const WEBMASTER_JOBS = [
  'webmaster_health_check', 'seo_push_dispatch', 'seo_reconcile',
  'crawler_rollup', 'content_health_check', 'geo_check_reminder',
] as const

export async function runWebmasterJob(job_type: string, trigger_type = 'schedule') {
  ensureWebmasterSchema()
  if (!(WEBMASTER_JOBS as readonly string[]).includes(job_type)) {
    throw createError({ statusCode: 400, message: `未知站长任务：${job_type}` })
  }
  const db = useDb()
  const started = Date.now()
  const r = db.prepare(
    "INSERT INTO webmaster_monitor_runs(job_type, trigger_type, status) VALUES(?, ?, 'running')").run(job_type, trigger_type)
  const run_id = Number(r.lastInsertRowid)
  try {
    const result: any = job_type === 'webmaster_health_check' ? await jobHealthCheck()
      : job_type === 'seo_push_dispatch' ? await jobPushDispatch()
      : job_type === 'seo_reconcile' ? jobReconcile()
      : job_type === 'crawler_rollup' ? jobCrawlerRollup()
      : job_type === 'content_health_check' ? jobContentHealth()
      : jobGeoReminder()
    db.prepare(
      `UPDATE webmaster_monitor_runs SET status = ?, finished_at = datetime('now'), duration_ms = ?,
       checked_count = ?, issue_count = ?, summary = ?, detail_json = ? WHERE id = ?`)
      .run(result.status, Date.now() - started, result.checked_count ?? 0, result.issue_count ?? 0,
        result.summary ?? '', JSON.stringify(result.detail ?? {}).slice(0, 4000), run_id)
    return { run_id, job_type, ...result }
  } catch (e: any) {
    const message = String(e?.message ?? e).slice(0, 500)
    db.prepare(
      `UPDATE webmaster_monitor_runs SET status = 'error', finished_at = datetime('now'), duration_ms = ?,
       summary = ?, error_message = ? WHERE id = ?`)
      .run(Date.now() - started, `任务失败：${message}`, message, run_id)
    throw e
  }
}

export function recordCrawlerHit(bot_name: string, path: string, status_code: number, response_ms: number) {
  try {
    ensureWebmasterSchema()
    useDb().prepare('INSERT INTO crawler_hits(bot_name, path, status_code, response_ms) VALUES(?, ?, ?, ?)')
      .run(bot_name.slice(0, 60), path.slice(0, 300), status_code, Math.max(0, Math.round(response_ms)))
  } catch {}
}

export function listGeoQuestions() {
  ensureWebmasterSchema()
  return (useDb().prepare('SELECT * FROM geo_questions ORDER BY enabled DESC, id').all() as any[])
    .map((q) => ({ ...q, platforms: JSON.parse(q.platforms_json || '[]') }))
}
export function dueGeoQuestions() {
  ensureWebmasterSchema()
  return (useDb().prepare(
    `SELECT * FROM geo_questions WHERE enabled = 1
     AND (next_check_at IS NULL OR next_check_at <= datetime('now')) ORDER BY next_check_at, id`).all() as any[])
    .map((q) => ({ ...q, platforms: JSON.parse(q.platforms_json || '[]') }))
}
export function createGeoQuestion(body: any) {
  ensureWebmasterSchema()
  const question = String(body?.question ?? '').trim().slice(0, 300)
  if (!question) throw createError({ statusCode: 400, message: '问题不能为空' })
  const interval = Math.min(90, Math.max(1, Math.floor(Number(body?.check_interval_days) || 7)))
  const platforms = Array.isArray(body?.platforms)
    ? body.platforms.map((p: unknown) => String(p).slice(0, 40)).slice(0, 12) : []
  const r = useDb().prepare(
    `INSERT INTO geo_questions(question, category, target_url, platforms_json, check_interval_days, next_check_at)
     VALUES(?, ?, ?, ?, ?, datetime('now'))`)
    .run(question, String(body?.category ?? 'topic').slice(0, 40),
      String(body?.target_url ?? '').slice(0, 300), JSON.stringify(platforms), interval)
  return { ok: true, id: Number(r.lastInsertRowid) }
}
export function actOnGeoQuestion(id: number, action: string) {
  ensureWebmasterSchema()
  const db = useDb()
  if (action === 'delete') {
    const r = db.prepare('DELETE FROM geo_questions WHERE id = ?').run(id)
    if (!r.changes) throw createError({ statusCode: 404, message: '问题不存在' })
    return { ok: true, id, deleted: true }
  }
  if (action === 'enable' || action === 'disable') {
    const r = db.prepare("UPDATE geo_questions SET enabled = ?, updated_at = datetime('now') WHERE id = ?")
      .run(action === 'enable' ? 1 : 0, id)
    if (!r.changes) throw createError({ statusCode: 404, message: '问题不存在' })
    return { ok: true, id, enabled: action === 'enable' }
  }
  throw createError({ statusCode: 400, message: 'action 须为 enable/disable/delete' })
}
export function recordGeoCheck(body: any, created_by: string) {
  ensureWebmasterSchema()
  const db = useDb()
  const question_id = Number(body?.question_id) || null
  let question = String(body?.question ?? '').trim().slice(0, 300)
  let q: any = null
  if (question_id) {
    q = db.prepare('SELECT * FROM geo_questions WHERE id = ?').get(question_id)
    if (!q) throw createError({ statusCode: 404, message: 'GEO 问题不存在' })
    if (!question) question = q.question
  }
  if (!question) throw createError({ statusCode: 400, message: '问题不能为空' })
  const r = db.prepare(
    `INSERT INTO geo_checks(question_id, question, ai_platform, cited, cited_url, competitor_sources, gap_note, created_by)
     VALUES(?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(question_id, question, String(body?.ai_platform ?? '').slice(0, 60), body?.cited ? 1 : 0,
      String(body?.cited_url ?? '').slice(0, 500), String(body?.competitor_sources ?? '').slice(0, 500),
      String(body?.gap_note ?? '').slice(0, 500), created_by)
  if (q) {
    db.prepare(
      `UPDATE geo_questions SET last_checked_at = datetime('now'),
       next_check_at = datetime('now', '+' || ? || ' days'), updated_at = datetime('now') WHERE id = ?`)
      .run(q.check_interval_days, q.id)
    db.prepare(
      "UPDATE webmaster_issues SET status = 'resolved', resolved_at = datetime('now'), updated_at = datetime('now') WHERE issue_key = ? AND status IN ('open','acknowledged')")
      .run(`geo:due:${q.id}`)
  }
  return { ok: true, id: Number(r.lastInsertRowid), question_id }
}

export function webmasterOverview() {
  ensureWebmasterSchema()
  const db = useDb()
  const readiness = indexingReadiness()
  const issues = db.prepare(
    `SELECT * FROM webmaster_issues WHERE status IN ('open','acknowledged')
     ORDER BY CASE severity WHEN 'critical' THEN 0 WHEN 'warning' THEN 1 ELSE 2 END, last_seen_at DESC LIMIT 50`).all() as any[]
  const critical = issues.filter((i) => i.severity === 'critical').length
  const warning = issues.filter((i) => i.severity === 'warning').length
  const url_summary = db.prepare(
    `SELECT COUNT(*) AS total, SUM(indexable) AS indexable,
     SUM(CASE WHEN last_submitted_at IS NOT NULL THEN 1 ELSE 0 END) AS submitted,
     SUM(CASE WHEN last_crawled_at IS NOT NULL THEN 1 ELSE 0 END) AS crawled FROM seo_url_states`).get() as any
  return {
    total_status: critical ? 'critical' : warning ? 'warning' : !readiness.ready_to_submit ? 'blocked' : 'ok',
    total_status_label: critical ? '有严重问题' : warning ? '有警告' : !readiness.ready_to_submit ? '外部收录未就绪' : '正常',
    readiness,
    issue_counts: { critical, warning, info: issues.filter((i) => i.severity === 'info').length, open_total: issues.length },
    issues: issues.map((i) => ({ ...i, evidence: JSON.parse(i.evidence_json || '{}') })),
    runs: db.prepare('SELECT * FROM webmaster_monitor_runs ORDER BY id DESC LIMIT 20').all(),
    outbox_summary: db.prepare(
      'SELECT channel, status, COUNT(*) AS n FROM seo_push_outbox GROUP BY channel, status ORDER BY channel, status').all(),
    outbox_recent: db.prepare('SELECT * FROM seo_push_outbox ORDER BY updated_at DESC, id DESC LIMIT 20').all(),
    url_summary: {
      total: Number(url_summary?.total ?? 0), indexable: Number(url_summary?.indexable ?? 0),
      submitted: Number(url_summary?.submitted ?? 0), crawled: Number(url_summary?.crawled ?? 0),
    },
    crawler: {
      by_bot_7d: db.prepare(
        `SELECT bot_name, COUNT(*) AS hits, SUM(CASE WHEN status_code >= 400 THEN 1 ELSE 0 END) AS errors,
         MAX(created_at) AS last_seen_at FROM crawler_hits WHERE created_at > datetime('now', '-7 days')
         GROUP BY bot_name ORDER BY hits DESC LIMIT 20`).all(),
      recent: db.prepare('SELECT * FROM crawler_hits ORDER BY id DESC LIMIT 20').all(),
      note: '爬虫按 User-Agent 分类只作运营统计，UA 可伪造；与人类访客分开算。',
    },
    geo: { ...geoSummary(), questions: listGeoQuestions(), due_count: dueGeoQuestions().length },
    search_performance: {
      connected: false,
      note: '百度/Google/Bing 搜索表现需正式域名验证后接入；未接前不抓搜索结果页冒充数据。',
    },
  }
}
