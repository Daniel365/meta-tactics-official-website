import { randomUUID } from 'node:crypto'
import { useDb } from './db'

/**
 * 官网管理助手（P2）：3200 surface 复用助手事件契约，只读巡检/研判起步。
 * 与梦媒/网关同一契约（run + seq 事件可补拉、确认 CAS、trace_id）、
 * 不同 surface 与数据，不共享房间和数据。
 * 安全口径：后端定流程/权限；只读自动执行；写/高风险只生成提议，
 * 确认后由宿主页面执行，高风险永不预授权；插件工具只收 manifest
 * 声明（权限/风险/成本/审计）、默认关闭、拒绝代码字段、不执行任意代码。
 */
export type AssistantRisk = 'read' | 'low' | 'medium' | 'high'

export const WEBSITE_ASSISTANT_TOOLS = [
  { name: 'website.inspect', title: '只读巡检（书库/章节/入口/雷达聚合）', risk: 'read' as AssistantRisk, confirmRequired: false },
  { name: 'website.failures', title: '异常研判（隐藏内容/过期雷达/插件提议）', risk: 'read' as AssistantRisk, confirmRequired: false },
  { name: 'website.content_health', title: '内容健康研判', risk: 'read' as AssistantRisk, confirmRequired: false },
  { name: 'website.propose', title: '生成高风险操作提议（只提议不执行）', risk: 'high' as AssistantRisk, confirmRequired: true },
]

const HIGH_RISK_KEYWORDS = ['删除', '下线', '改价', '改权限', '清空', '批量修改', '发布全部', '重置']
const PLUGIN_PERMISSIONS = new Set([
  'website.inspect:read', 'website.failures:read', 'website.content:read', 'website.propose:write',
])
const BUILTIN_HANDLERS = new Set(['website.inspect', 'website.failures', 'website.content_health'])

export interface PluginToolManifest {
  id: string
  name: string
  description: string
  permissions: string[]
  risk: AssistantRisk
  costFen: number
  audit: boolean
  handler: string
}

export function validatePluginToolManifest(raw: any): PluginToolManifest {
  const bad = (m: string): never => { throw createError({ statusCode: 400, message: m }) }
  if (!raw || typeof raw !== 'object') bad('manifest 必须是对象')
  for (const k of ['code', 'script', 'exec', 'command', 'url', 'endpoint', 'webhook']) {
    if (raw[k] !== undefined) bad(`manifest 不允许字段 ${k}：插件工具只收声明，不执行任意代码/外部调用`)
  }
  const id = String(raw.id ?? '').trim()
  if (!/^[a-z0-9][a-z0-9._-]{2,63}$/.test(id)) bad('manifest.id 需为 3-64 位小写字母/数字/._-')
  const name = String(raw.name ?? '').trim()
  if (!name || name.length > 80) bad('manifest.name 必填且不超过 80 字')
  const permissions = Array.isArray(raw.permissions) ? raw.permissions.map(String) : []
  if (!permissions.length) bad('manifest.permissions 必填（声明权限）')
  for (const p of permissions) if (!PLUGIN_PERMISSIONS.has(p)) bad(`未声明的权限不允许：${p}`)
  const risk = String(raw.risk ?? 'read') as AssistantRisk
  if (!['read', 'low', 'medium', 'high'].includes(risk)) bad('manifest.risk 必须是 read/low/medium/high')
  if (risk !== 'read' && !permissions.includes('website.propose:write')) {
    bad('非只读插件工具必须声明 website.propose:write（只生成提议，不直写）')
  }
  const costFen = Math.max(0, Math.floor(Number(raw.costFen ?? raw.cost_fen ?? 0) || 0))
  if (costFen > 100_000) bad('manifest.costFen 超出上限')
  const handler = String(raw.handler ?? '').trim()
  if (handler && !BUILTIN_HANDLERS.has(handler)) {
    bad(`handler 只能指向内置只读工具（${[...BUILTIN_HANDLERS].join(' / ')}），不执行任意代码`)
  }
  if (risk === 'read' && !handler) bad('只读插件工具必须声明内置 handler')
  return {
    id, name, description: String(raw.description ?? '').slice(0, 500),
    permissions, risk, costFen, audit: raw.audit !== false, handler,
  }
}

const uid = (p: string) => `${p}_${randomUUID().replace(/-/g, '')}`
const now = () => new Date().toISOString()

function ensureTables() {
  useDb().exec(`
    CREATE TABLE IF NOT EXISTS assistant_runs (
      id TEXT PRIMARY KEY, surface TEXT NOT NULL, owner_id TEXT NOT NULL,
      goal TEXT DEFAULT '', status TEXT DEFAULT 'running', trace_id TEXT,
      created_at TEXT, updated_at TEXT);
    CREATE TABLE IF NOT EXISTS assistant_events (
      id TEXT PRIMARY KEY, run_id TEXT NOT NULL, seq INTEGER NOT NULL,
      type TEXT NOT NULL, payload_json TEXT DEFAULT '{}', created_at TEXT,
      UNIQUE(run_id, seq));
    CREATE INDEX IF NOT EXISTS idx_web_assistant_events ON assistant_events(run_id, seq);
    CREATE TABLE IF NOT EXISTS assistant_confirmations (
      id TEXT PRIMARY KEY, run_id TEXT, surface TEXT NOT NULL, owner_id TEXT NOT NULL,
      type TEXT NOT NULL, title TEXT DEFAULT '', payload_json TEXT DEFAULT '{}',
      status TEXT DEFAULT 'pending', version INTEGER DEFAULT 1,
      decided_by TEXT DEFAULT '', decided_at TEXT, created_at TEXT);
    CREATE TABLE IF NOT EXISTS assistant_plugin_tools (
      id TEXT PRIMARY KEY, surface TEXT NOT NULL, owner_id TEXT NOT NULL,
      manifest_json TEXT NOT NULL, enabled INTEGER DEFAULT 0,
      created_at TEXT, updated_at TEXT);
    CREATE TABLE IF NOT EXISTS assistant_audit (
      id TEXT PRIMARY KEY, actor TEXT, action TEXT, target TEXT, detail TEXT, created_at TEXT);
  `)
}

function count(sql: string, ...args: any[]): number {
  try {
    const r = useDb().prepare(sql).get(...args) as { n: number } | undefined
    return Number(r?.n ?? 0)
  } catch { return 0 }
}

function audit(actor: string, action: string, target: string, detail = '') {
  try {
    useDb().prepare('INSERT INTO assistant_audit (id,actor,action,target,detail,created_at) VALUES (?,?,?,?,?,?)')
      .run(uid('au'), actor, action, target, detail.slice(0, 500), now())
  } catch { /* 审计失败不拖垮主流程，但主流程已在调用处明示 */ }
}

export function assistantInspect() {
  ensureTables()
  return {
    surface: 'website-admin',
    generated_at: now(),
    aggregates: {
      books: count('SELECT COUNT(*) AS n FROM books'),
      books_published: count('SELECT COUNT(*) AS n FROM books WHERE published = 1'),
      chapters: count('SELECT COUNT(*) AS n FROM chapters'),
      chapters_empty: count("SELECT COUNT(*) AS n FROM chapters WHERE trim(md) = ''"),
      modules_live: count("SELECT COUNT(*) AS n FROM modules WHERE status = 'live'"),
      modules_hidden: count("SELECT COUNT(*) AS n FROM modules WHERE status = 'hidden'"),
      trends: count('SELECT COUNT(*) AS n FROM trends WHERE hidden = 0'),
      trends_hidden: count('SELECT COUNT(*) AS n FROM trends WHERE hidden = 1'),
      plugin_proposals_pending: count(
        "SELECT COUNT(*) AS n FROM admin_plugin_proposals WHERE status = 'pending'"),
      assistant_runs: count('SELECT COUNT(*) AS n FROM assistant_runs'),
    },
  }
}

export function assistantFailures() {
  const a = assistantInspect().aggregates
  const findings: string[] = []
  if (a.chapters_empty > 0) findings.push(`${a.chapters_empty} 个章节正文为空，建议补内容或下线`)
  if (a.plugin_proposals_pending > 0) findings.push(`${a.plugin_proposals_pending} 条插件提议待确认`)
  if (a.modules_hidden > 0) findings.push(`${a.modules_hidden} 个首页入口处于隐藏状态`)
  if (!findings.length) findings.push('内容与插件提议无显著异常')
  return { surface: 'website-admin', aggregates: a, findings }
}

export function assistantContentHealth() {
  const a = assistantInspect().aggregates
  const ratio = a.chapters > 0 ? Number((1 - a.chapters_empty / a.chapters).toFixed(3)) : null
  return {
    books: a.books, chapters: a.chapters, empty_chapters: a.chapters_empty,
    completeness_ratio: ratio,
    verdict: ratio === null ? '暂无章节' : ratio >= 0.95 ? '内容完整度良好' : '存在空章节需处理',
  }
}

function emit(runId: string, type: string, payload: any) {
  const seq = count('SELECT COALESCE(MAX(seq),0)+1 AS n FROM assistant_events WHERE run_id = ?', runId)
  useDb().prepare(
    'INSERT INTO assistant_events (id,run_id,seq,type,payload_json,created_at) VALUES (?,?,?,?,?,?)',
  ).run(uid('ae'), runId, seq, type, JSON.stringify(payload ?? {}), now())
  return seq
}

function runReadTool(name: string) {
  if (name === 'website.inspect') return assistantInspect()
  if (name === 'website.failures') return assistantFailures()
  if (name === 'website.content_health') return assistantContentHealth()
  throw createError({ statusCode: 400, message: `工具不在 website-admin 注册表内：${name}` })
}

function confirmationView(id: string) {
  const c = useDb().prepare('SELECT * FROM assistant_confirmations WHERE id = ?').get(id) as any
  if (!c) return null
  return {
    id: c.id, run_id: c.run_id, type: c.type, title: c.title,
    payload: JSON.parse(c.payload_json || '{}'), status: c.status,
    version: c.version, decided_by: c.decided_by, decided_at: c.decided_at, preauth: false,
  }
}

export function assistantGetRun(ownerId: string, runId: string) {
  ensureTables()
  const r = useDb().prepare(
    'SELECT * FROM assistant_runs WHERE id = ? AND surface = ? AND owner_id = ?',
  ).get(runId, 'website-admin', ownerId) as any
  if (!r) throw createError({ statusCode: 404, message: 'run 不存在或不属于当前管理员' })
  const confirmations = (useDb().prepare(
    'SELECT id FROM assistant_confirmations WHERE run_id = ? ORDER BY created_at',
  ).all(runId) as any[]).map((c) => confirmationView(c.id))
  return {
    id: r.id, surface: r.surface, goal: r.goal, status: r.status, trace_id: r.trace_id,
    created_at: r.created_at, updated_at: r.updated_at, confirmations,
  }
}

export function assistantCreateRun(ownerId: string, body: any = {}) {
  ensureTables()
  const goal = String(body?.goal ?? body?.message ?? '').trim()
  if (!goal) throw createError({ statusCode: 400, message: 'goal 必填' })
  const requested: string[] = Array.isArray(body?.steps)
    ? body.steps.map((s: any) => String(s?.tool ?? s ?? '')) : []
  for (const t of requested) {
    if (!WEBSITE_ASSISTANT_TOOLS.some((x) => x.name === t)) {
      throw createError({ statusCode: 400, message: `工具不在 website-admin 注册表内或越权：${t}` })
    }
  }
  const highRisk = HIGH_RISK_KEYWORDS.some((k) => goal.includes(k))
    || requested.includes('website.propose')
  const runId = uid('ar')
  const traceId = uid('tr')
  useDb().prepare(
    'INSERT INTO assistant_runs (id,surface,owner_id,goal,status,trace_id,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)',
  ).run(runId, 'website-admin', ownerId, goal.slice(0, 500),
    highRisk ? 'awaiting_approval' : 'running', traceId, now(), now())
  emit(runId, 'run.started', { goal, trace_id: traceId, high_risk: highRisk })

  if (highRisk) {
    const cid = uid('ac')
    useDb().prepare(
      `INSERT INTO assistant_confirmations
       (id,run_id,surface,owner_id,type,title,payload_json,status,version,created_at)
       VALUES (?,?,?,?,?,?,?,?,1,?)`,
    ).run(cid, runId, 'website-admin', ownerId, 'high_risk_proposal',
      '高风险操作提议（确认后由宿主页面执行，助手不直写）',
      JSON.stringify({ goal, preauth: false, execute_by: 'host_page' }), 'pending', now())
    emit(runId, 'confirmation.requested', { confirmation_id: cid, preauth: false })
    audit(ownerId, 'assistant.propose', runId, goal)
    return { run: assistantGetRun(ownerId, runId), confirmation: confirmationView(cid) }
  }

  const tools = requested.length ? requested
    : goal.includes('异常') || goal.includes('失败') ? ['website.failures']
    : goal.includes('内容') || goal.includes('章节') ? ['website.content_health', 'website.inspect']
    : ['website.inspect']
  const results: Record<string, any> = {}
  for (const t of tools) {
    results[t] = runReadTool(t)
    emit(runId, 'step.completed', { tool: t, risk: 'read' })
  }
  useDb().prepare("UPDATE assistant_runs SET status='completed', updated_at=? WHERE id=?").run(now(), runId)
  emit(runId, 'run.completed', { tools })
  return { run: assistantGetRun(ownerId, runId), results }
}

export function assistantListRuns(ownerId: string) {
  ensureTables()
  return (useDb().prepare(
    'SELECT * FROM assistant_runs WHERE surface = ? AND owner_id = ? ORDER BY created_at DESC LIMIT 50',
  ).all('website-admin', ownerId) as any[])
    .map((r) => ({ id: r.id, goal: r.goal, status: r.status, trace_id: r.trace_id, created_at: r.created_at }))
}

export function assistantEventsSince(ownerId: string, runId: string, sinceSeq = 0) {
  assistantGetRun(ownerId, runId)
  return (useDb().prepare(
    'SELECT seq,type,payload_json,created_at FROM assistant_events WHERE run_id = ? AND seq > ? ORDER BY seq',
  ).all(runId, Math.max(0, Math.floor(sinceSeq) || 0)) as any[])
    .map((e) => ({ seq: e.seq, type: e.type, payload: JSON.parse(e.payload_json || '{}'), created_at: e.created_at }))
}

export function assistantDecideConfirmation(ownerId: string, confirmationId: string, body: any = {}) {
  ensureTables()
  const approved = body?.approved === true
  const version = Math.floor(Number(body?.version) || 0)
  const r = useDb().prepare(
    `UPDATE assistant_confirmations
     SET status = ?, decided_by = ?, decided_at = ?, version = version + 1
     WHERE id = ? AND surface = ? AND owner_id = ? AND status = 'pending'
       AND (? = 0 OR version = ?)`,
  ).run(approved ? 'approved' : 'rejected', ownerId, now(), confirmationId,
    'website-admin', ownerId, version, version) as any
  if (!r.changes) {
    throw createError({ statusCode: 409, message: '确认卡已被处理或版本已变化（CAS 先到先得）' })
  }
  const view = confirmationView(confirmationId)!
  if (view.run_id) {
    emit(view.run_id, 'confirmation.decided', { confirmation_id: confirmationId, approved })
    useDb().prepare('UPDATE assistant_runs SET status = ?, updated_at = ? WHERE id = ?')
      .run(approved ? 'proposal_approved' : 'cancelled', now(), view.run_id)
  }
  audit(ownerId, 'assistant.confirmation.decide', confirmationId, approved ? 'approved' : 'rejected')
  return {
    confirmation: view, executed: false,
    note: approved
      ? '提议已批准；助手不直接执行高风险写，请在对应宿主页面完成执行并回读'
      : '提议已拒绝，未执行任何写操作',
  }
}

export function assistantRegisterPluginTool(ownerId: string, rawManifest: any) {
  ensureTables()
  const manifest = validatePluginToolManifest(rawManifest)
  const exists = useDb().prepare('SELECT id FROM assistant_plugin_tools WHERE id = ?').get(manifest.id)
  if (exists) throw createError({ statusCode: 409, message: `插件工具已注册：${manifest.id}` })
  useDb().prepare(
    'INSERT INTO assistant_plugin_tools (id,surface,owner_id,manifest_json,enabled,created_at,updated_at) VALUES (?,?,?,?,0,?,?)',
  ).run(manifest.id, 'website-admin', ownerId, JSON.stringify(manifest), now(), now())
  audit(ownerId, 'assistant.plugin_tool.register', manifest.id)
  return { ...manifest, enabled: false, note: '默认关闭；启用需显式确认权限' }
}

export function assistantListPluginTools() {
  ensureTables()
  return (useDb().prepare(
    'SELECT * FROM assistant_plugin_tools WHERE surface = ? ORDER BY created_at',
  ).all('website-admin') as any[])
    .map((r) => ({ ...JSON.parse(r.manifest_json), enabled: !!r.enabled, owner_id: r.owner_id }))
}

export function assistantSetPluginToolEnabled(ownerId: string, id: string, body: any = {}) {
  ensureTables()
  const row = useDb().prepare(
    'SELECT * FROM assistant_plugin_tools WHERE id = ? AND surface = ?',
  ).get(id, 'website-admin') as any
  if (!row) throw createError({ statusCode: 404, message: '插件工具不存在' })
  const enabled = body?.enabled === true
  if (enabled && body?.confirmPermissions !== true) {
    throw createError({ statusCode: 400, message: '启用插件工具需显式确认其声明权限（confirmPermissions=true）' })
  }
  useDb().prepare('UPDATE assistant_plugin_tools SET enabled = ?, updated_at = ? WHERE id = ?')
    .run(enabled ? 1 : 0, now(), id)
  audit(ownerId, enabled ? 'assistant.plugin_tool.enable' : 'assistant.plugin_tool.disable', id)
  return { id, enabled, decided_by: ownerId }
}

export function assistantInvokePluginTool(ownerId: string, id: string, args: any = {}) {
  ensureTables()
  const row = useDb().prepare(
    'SELECT * FROM assistant_plugin_tools WHERE id = ? AND surface = ?',
  ).get(id, 'website-admin') as any
  if (!row) throw createError({ statusCode: 404, message: '插件工具不存在' })
  if (!row.enabled) throw createError({ statusCode: 403, message: '插件工具默认关闭，未启用不能调用' })
  const manifest = JSON.parse(row.manifest_json) as PluginToolManifest
  if (manifest.risk !== 'read') {
    const run = assistantCreateRun(ownerId, {
      goal: `插件工具 ${manifest.id} 提议：${String(args?.goal ?? manifest.name)}`,
      steps: [{ tool: 'website.propose' }],
    })
    return { status: 'awaiting_confirmation', executed: false, ...run }
  }
  const result = runReadTool(manifest.handler)
  if (manifest.audit) audit(ownerId, 'assistant.plugin_tool.invoke', id)
  return { status: 'completed', executed: true, handler: manifest.handler, cost_fen: manifest.costFen, result }
}

export function assistantTraceStatus(ownerId: string, runId?: string) {
  ensureTables()
  const base: any = {
    surface: 'website-admin',
    redis_adapter: { enabled: false, note: '默认关；单实例不启用，多实例评估后再开启' },
    event_contract: 'assistant_events(run_id, seq) 单调递增，断线按 since 补拉',
  }
  if (runId) {
    const run = assistantGetRun(ownerId, runId)
    const events = assistantEventsSince(ownerId, runId, 0)
    const seqs = events.map((e) => e.seq)
    base.run = {
      id: run.id, trace_id: run.trace_id, status: run.status,
      event_count: events.length,
      seq_contiguous: seqs.every((s, i) => s === i + 1),
      last_seq: seqs.length ? seqs[seqs.length - 1] : 0,
    }
  }
  return base
}

export function assistantContext(ownerId: string) {
  ensureTables()
  return {
    principal: { surface: 'website-admin', id: ownerId },
    tools: WEBSITE_ASSISTANT_TOOLS,
    inspect: assistantInspect(),
    plugin_tools: assistantListPluginTools(),
    policy: { high_risk_preauth: false, write_mode: 'propose_only', plugin_default_enabled: false },
  }
}

/** 定时只读巡检（调度注册表调用）：只聚合研判，不写业务 */
export function assistantPatrol() {
  const r = assistantFailures()
  return {
    status: 'ok' as const,
    message: r.findings.join('；'),
    detail: r,
  }
}
