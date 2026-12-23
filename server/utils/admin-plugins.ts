import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { useDb } from './db'

/**
 * 官网管理端插件生态（一期）。
 *
 * 定版口径（2026-12-23）：
 * - 管理插件只认自家提供（George / 元弈）：内置清单 + 通过 GitHub 安装自家仓库的 manifest；
 * - 插件页统一列表，一行一个：图标 / 名称 / 说明 / 版本 / 连接状态 / 开关 / 配置；
 * - 扩展点五种：菜单页 / 看板卡 / 行操作 / 批量动作 / 定时任务；
 * - manifest 声明 surface:"admin"、hosts:["official-admin"]、permissions、slots、writeMode:"propose"；
 * - 只读默认；低风险动作由宿主直接执行并审计，高风险动作只生成提议，管理员确认后
 *   仍由宿主决定是否执行（一期未开放高风险写执行器，确认不等于已执行，明示）；
 * - 密钥不经插件：配置 schema 禁止 password / sensitive 字段，本地桥探测不带任何鉴权头；
 * - GitHub 安装只拉 manifest.json 做声明式接入，永不下载或执行插件代码；
 *   没有宿主执行器的已装插件只展示清单与状态，不假装能跑。
 *
 * 未初始化保护：本模块所有表都在管理员鉴权通过后才建（接口层 requireAdmin），
 * 定时任务在官网未初始化时直接跳过——加插件代码不会初始化官网、不创建管理员。
 */

export type AdminPluginSlot = 'menu-page' | 'dashboard-card' | 'row-action' | 'batch-action' | 'schedule'
export type PluginConnection = 'connected' | 'degraded' | 'disconnected' | 'not-applicable' | 'disabled'
export type PluginRisk = 'low' | 'high'

export type PluginSetting = {
  key: string
  label: string
  type: 'string' | 'number' | 'boolean'
  default: string | number | boolean
  help?: string
  min?: number
  max?: number
}

export type PluginAction = {
  id: string
  label: string
  risk: PluginRisk
  description: string
}

export type AdminPluginManifest = {
  id: string
  name: string
  version: string
  description: string
  author: string
  provider: string
  icon: string
  surface: 'admin'
  hosts: string[]
  permissions: string[]
  slots: AdminPluginSlot[]
  writeMode: 'propose'
  settings: PluginSetting[]
  actions: PluginAction[]
}

export const SLOT_CATALOG: { id: AdminPluginSlot; label: string; description: string }[] = [
  { id: 'menu-page', label: '菜单页', description: '插件自己的完整页面，挂在侧栏「插件」入口下统一列表展开。' },
  { id: 'dashboard-card', label: '看板卡', description: '插件页顶部汇总卡：启用数、连接状态、待确认提议。' },
  { id: 'row-action', label: '行操作', description: '统一列表每行尾部的检测 / 配置 / 动作入口。' },
  { id: 'batch-action', label: '批量动作', description: '对全部已启用且适用插件批量执行低风险检测。' },
  { id: 'schedule', label: '定时任务', description: '挂到官网调度器定时跑，结果进插件状态与审计（默认关闭，管理员开启）。' },
]

const SLOT_IDS = new Set<string>(SLOT_CATALOG.map((s) => s.id))

/** GitHub 安装只认自家账号；管理员手动安装仍须先预览 manifest 与权限再确认。 */
export const GITHUB_OWNER_ALLOWLIST = ['Daniel365']

const BUILTIN: AdminPluginManifest[] = [
  {
    id: 'ops-inspection',
    name: '运维巡检助手',
    version: '0.1.0',
    description: '只读巡检元弈各服务端口：对照根目录 PORTS.md 与 scripts/lib/projects.mjs 是否同步，并逐端口探活。发现登记不一致只生成提议，不改任何文件。',
    author: '元弈',
    provider: 'George / 元弈',
    icon: 'radar',
    surface: 'admin',
    hosts: ['official-admin'],
    permissions: ['ports:read', 'registry:read', 'schedule:read'],
    slots: ['menu-page', 'dashboard-card', 'row-action', 'batch-action', 'schedule'],
    writeMode: 'propose',
    settings: [
      { key: 'timeoutMs', label: '单端口探活超时（毫秒）', type: 'number', default: 900, min: 200, max: 5000 },
      { key: 'includeExternal', label: '包含外部登记端口（magpie）', type: 'boolean', default: true, help: '外部端口只探活登记状态，永不启停。' },
    ],
    actions: [
      { id: 'run-inspection', label: '立即巡检', risk: 'low', description: '只读探活并刷新状态，宿主直接执行并审计。' },
      { id: 'port-registry-sync', label: '同步端口登记', risk: 'high', description: '修改 PORTS.md / projects.mjs 属高风险写，只能提议，管理员确认后人工或由宿主执行器处理。' },
    ],
  },
  {
    id: 'anomaly-review',
    name: '异常研判助手',
    version: '0.1.0',
    description: '接本地 Agent 桥做只读研判入口。一期只做真实连接检测（探桥端点 /v1/models，不带密钥、不发送审计数据）；桥未连接时明示，不假装研判。',
    author: '元弈',
    provider: 'George / 元弈',
    icon: 'bot',
    surface: 'admin',
    hosts: ['official-admin'],
    permissions: ['bridge:probe', 'audit:read'],
    slots: ['menu-page', 'dashboard-card', 'row-action', 'batch-action'],
    writeMode: 'propose',
    settings: [
      { key: 'bridgeHost', label: '本地桥地址（仅回环）', type: 'string', default: '127.0.0.1', help: '只允许 127.0.0.1 / localhost / ::1，防止把探测打到外部。' },
      { key: 'bridgePort', label: '本地桥端口', type: 'number', default: 18472, min: 1, max: 65535 },
      { key: 'timeoutMs', label: '探测超时（毫秒）', type: 'number', default: 1500, min: 200, max: 5000 },
    ],
    actions: [
      { id: 'probe-bridge', label: '检测本地桥', risk: 'low', description: '只读探测桥端点，宿主直接执行并审计。' },
      { id: 'anomaly-follow-up', label: '异常处置', risk: 'high', description: '研判后的处置动作属高风险写，只能提议确认。' },
    ],
  },
  {
    id: 'points-anomaly',
    name: '积分异常检测',
    version: '0.1.0',
    description: '扫积分账本找重复扣 / 误扣并提议退分清单。官网没有用户、订单与积分账本，此插件在官网端不适用，状态会如实显示原因。',
    author: '元弈',
    provider: 'George / 元弈',
    icon: 'coins',
    surface: 'admin',
    hosts: ['official-admin'],
    permissions: ['ledger:read'],
    slots: ['menu-page', 'dashboard-card', 'row-action', 'batch-action'],
    writeMode: 'propose',
    settings: [
      { key: 'duplicateWindowHours', label: '重复扣检测窗口（小时）', type: 'number', default: 24, min: 1, max: 720, help: '官网无账本时仅保留配置，不产生检测结果。' },
    ],
    actions: [
      { id: 'scan-ledger', label: '扫描账本', risk: 'low', description: '只读扫描；官网无账本时返回不适用。' },
      { id: 'points-refund-review', label: '退分提议', risk: 'high', description: '退分属高风险写，只能提议，管理员确认后由宿主按账本重算执行。' },
    ],
  },
]

const DEFAULT_ENABLED: Record<string, boolean> = {
  'ops-inspection': true,
  'anomaly-review': true,
  'points-anomaly': true, // 默认启用以便直接显示「不适用」原因；检测只读且不产生结果
}

function manifestSha(m: AdminPluginManifest): string {
  return createHash('sha256').update(JSON.stringify(m)).digest('hex')
}

/* ------------------------------------------------------------------ 存储 */

function ensureTables() {
  useDb().exec(`
    CREATE TABLE IF NOT EXISTS admin_plugin_state (
      plugin_id TEXT PRIMARY KEY,
      enabled INTEGER NOT NULL DEFAULT 0,
      config_json TEXT NOT NULL DEFAULT '{}',
      last_run_at TEXT,
      last_status TEXT,
      last_summary TEXT NOT NULL DEFAULT '',
      last_detail_json TEXT,
      updated_at TEXT DEFAULT (datetime('now')),
      updated_by TEXT NOT NULL DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS admin_plugin_installed (
      id TEXT PRIMARY KEY,
      manifest_json TEXT NOT NULL,
      manifest_sha256 TEXT NOT NULL,
      source_url TEXT NOT NULL,
      repo TEXT NOT NULL,
      ref TEXT NOT NULL,
      path TEXT NOT NULL,
      installed_at TEXT DEFAULT (datetime('now')),
      installed_by TEXT NOT NULL DEFAULT '',
      updated_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS admin_plugin_proposals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      plugin_id TEXT NOT NULL,
      action TEXT NOT NULL,
      title TEXT NOT NULL,
      detail_json TEXT NOT NULL DEFAULT '{}',
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','confirmed','rejected')),
      execution_note TEXT NOT NULL DEFAULT '',
      created_at TEXT DEFAULT (datetime('now')),
      created_by TEXT NOT NULL DEFAULT '',
      decided_at TEXT,
      decided_by TEXT
    );
    CREATE TABLE IF NOT EXISTS admin_plugin_audit (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      plugin_id TEXT NOT NULL DEFAULT '',
      actor TEXT NOT NULL DEFAULT '',
      event TEXT NOT NULL,
      detail_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT DEFAULT (datetime('now'))
    );
  `)
}

export function auditPlugin(pluginId: string, actor: string, event: string, detail: unknown = {}) {
  ensureTables()
  useDb()
    .prepare('INSERT INTO admin_plugin_audit(plugin_id, actor, event, detail_json) VALUES(?, ?, ?, ?)')
    .run(pluginId, actor, event, JSON.stringify(detail ?? {}).slice(0, 4000))
}

type InstalledRow = {
  id: string
  manifest_json: string
  manifest_sha256: string
  source_url: string
  repo: string
  ref: string
  path: string
  installed_at: string
  installed_by: string
  updated_at: string
}

function installedRows(): InstalledRow[] {
  ensureTables()
  return useDb().prepare('SELECT * FROM admin_plugin_installed ORDER BY installed_at, id').all() as InstalledRow[]
}

export type PluginSource = 'builtin' | 'github'

export function allManifests(): { manifest: AdminPluginManifest; source: PluginSource; sha256: string; sourceUrl?: string; repo?: string; ref?: string; path?: string }[] {
  const out = BUILTIN.map((manifest) => ({ manifest, source: 'builtin' as PluginSource, sha256: manifestSha(manifest) }))
  for (const row of installedRows()) {
    try {
      const manifest = validateManifest(JSON.parse(row.manifest_json))
      out.push({ manifest, source: 'github', sha256: row.manifest_sha256, sourceUrl: row.source_url, repo: row.repo, ref: row.ref, path: row.path })
    } catch {
      // 库里 manifest 损坏时不拖垮整个列表，也不展示该条（不在列表读取时写审计，避免刷屏）
    }
  }
  return out
}

export function findManifest(id: string) {
  return allManifests().find((x) => x.manifest.id === id)
}

type StateRow = {
  plugin_id: string
  enabled: number
  config_json: string
  last_run_at: string | null
  last_status: string | null
  last_summary: string
  last_detail_json: string | null
  updated_at: string
  updated_by: string
}

function stateRow(id: string): StateRow | undefined {
  ensureTables()
  return useDb().prepare('SELECT * FROM admin_plugin_state WHERE plugin_id = ?').get(id) as StateRow | undefined
}

function defaultConfig(m: AdminPluginManifest): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {}
  for (const s of m.settings) out[s.key] = s.default
  return out
}

function configOf(m: AdminPluginManifest): Record<string, string | number | boolean> {
  const base = defaultConfig(m)
  const row = stateRow(m.id)
  if (!row) return base
  try {
    const saved = JSON.parse(row.config_json || '{}')
    for (const s of m.settings) {
      if (saved && typeof saved === 'object' && s.key in saved) base[s.key] = saved[s.key]
    }
  } catch {}
  return base
}

function enabledOf(m: AdminPluginManifest, source: PluginSource): boolean {
  const row = stateRow(m.id)
  if (row) return row.enabled === 1
  // 内置首批按默认开关；GitHub 装入的插件默认关闭，管理员确认后再启用
  return source === 'builtin' ? DEFAULT_ENABLED[m.id] === true : false
}

function upsertState(id: string, patch: Partial<{ enabled: boolean; config: Record<string, unknown>; lastRunAt: string; lastStatus: string; lastSummary: string; lastDetail: unknown }>, actor: string) {
  ensureTables()
  const cur = stateRow(id)
  const entry = findManifest(id)
  const enabled = patch.enabled !== undefined ? patch.enabled : cur ? cur.enabled === 1 : entry ? enabledOf(entry.manifest, entry.source) : false
  const config = patch.config !== undefined ? patch.config : cur ? JSON.parse(cur.config_json || '{}') : entry ? defaultConfig(entry.manifest) : {}
  useDb()
    .prepare(
      `INSERT INTO admin_plugin_state(plugin_id, enabled, config_json, last_run_at, last_status, last_summary, last_detail_json, updated_at, updated_by)
       VALUES(?, ?, ?, ?, ?, ?, ?, datetime('now'), ?)
       ON CONFLICT(plugin_id) DO UPDATE SET
         enabled = excluded.enabled,
         config_json = excluded.config_json,
         last_run_at = COALESCE(excluded.last_run_at, admin_plugin_state.last_run_at),
         last_status = COALESCE(excluded.last_status, admin_plugin_state.last_status),
         last_summary = CASE WHEN excluded.last_status IS NULL THEN admin_plugin_state.last_summary ELSE excluded.last_summary END,
         last_detail_json = COALESCE(excluded.last_detail_json, admin_plugin_state.last_detail_json),
         updated_at = datetime('now'),
         updated_by = excluded.updated_by`,
    )
    .run(
      id,
      enabled ? 1 : 0,
      JSON.stringify(config),
      patch.lastRunAt ?? null,
      patch.lastStatus ?? null,
      patch.lastSummary ?? '',
      patch.lastDetail !== undefined ? JSON.stringify(patch.lastDetail).slice(0, 20000) : null,
      actor,
    )
}

/* ------------------------------------------------------------------ 校验 */

function bad(message: string): never {
  throw createError({ statusCode: 400, message })
}

export function validateManifest(raw: unknown): AdminPluginManifest {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) bad('manifest 必须是 JSON 对象')
  const m = raw as Record<string, any>
  const str = (k: string, max = 300) => {
    const v = typeof m[k] === 'string' ? m[k].trim() : ''
    if (!v || v.length > max) bad(`manifest.${k} 缺失或过长`)
    return v
  }
  const id = str('id', 64)
  if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) bad('manifest.id 只能是小写字母、数字与连字符')
  if (m.surface !== 'admin') bad('manifest.surface 必须是 "admin"（管理端插件）')
  const hosts = Array.isArray(m.hosts) ? m.hosts.filter((x: unknown) => typeof x === 'string') : []
  if (!hosts.includes('official-admin')) bad('manifest.hosts 必须包含 "official-admin" 才能装到官网管理端')
  if (m.writeMode !== 'propose') bad('manifest.writeMode 必须是 "propose"：插件永不直写，低风险动作由宿主执行并审计')
  const provider = str('provider', 80)
  if (!/元弈|George/i.test(provider)) bad('只认自家提供：manifest.provider 必须是 George / 元弈')
  const permissions = Array.isArray(m.permissions) ? m.permissions : []
  for (const p of permissions) {
    if (typeof p !== 'string' || !/^[a-z][a-z0-9-]*:(read|write|probe)$/.test(p)) bad(`权限声明不合法：${String(p)}`)
  }
  const slotsRaw = Array.isArray(m.slots) ? m.slots : []
  const slots: AdminPluginSlot[] = []
  for (const s of slotsRaw) {
    const base = typeof s === 'string' ? s.split(':')[0] : ''
    if (!SLOT_IDS.has(base)) bad(`扩展点不合法：${String(s)}（只支持菜单页/看板卡/行操作/批量动作/定时任务）`)
    if (!slots.includes(base as AdminPluginSlot)) slots.push(base as AdminPluginSlot)
  }
  if (!slots.length) bad('manifest.slots 至少声明一个扩展点')
  const settingsRaw = Array.isArray(m.settings) ? m.settings : []
  const settings: PluginSetting[] = settingsRaw.map((s: any) => {
    if (!s || typeof s !== 'object') bad('manifest.settings 条目不合法')
    if (s.type === 'password' || s.sensitive === true) bad('密钥不经插件：配置 schema 禁止 password / sensitive 字段')
    if (!['string', 'number', 'boolean'].includes(s.type)) bad(`配置类型不支持：${String(s.type)}`)
    if (typeof s.key !== 'string' || !/^[a-zA-Z][a-zA-Z0-9_]*$/.test(s.key)) bad('配置 key 不合法')
    if (/key|secret|token|password/i.test(s.key)) bad('密钥不经插件：配置 key 不得是密钥类字段')
    return {
      key: s.key,
      label: typeof s.label === 'string' && s.label ? s.label.slice(0, 80) : s.key,
      type: s.type,
      default: s.default ?? (s.type === 'number' ? 0 : s.type === 'boolean' ? false : ''),
      help: typeof s.help === 'string' ? s.help.slice(0, 200) : undefined,
      min: typeof s.min === 'number' ? s.min : undefined,
      max: typeof s.max === 'number' ? s.max : undefined,
    }
  })
  const actionsRaw = Array.isArray(m.actions) ? m.actions : []
  const actions: PluginAction[] = actionsRaw.map((a: any) => {
    if (!a || typeof a !== 'object') bad('manifest.actions 条目不合法')
    if (typeof a.id !== 'string' || !/^[a-z0-9][a-z0-9-]*$/.test(a.id)) bad('动作 id 不合法')
    if (a.risk !== 'low' && a.risk !== 'high') bad('动作 risk 必须是 low（宿主直写审计）或 high（提议确认）')
    return {
      id: a.id,
      label: typeof a.label === 'string' && a.label ? a.label.slice(0, 60) : a.id,
      risk: a.risk,
      description: typeof a.description === 'string' ? a.description.slice(0, 300) : '',
    }
  })
  return {
    id,
    name: str('name', 60),
    version: str('version', 32),
    description: str('description', 600),
    author: typeof m.author === 'string' && m.author.trim() ? m.author.trim().slice(0, 60) : provider,
    provider,
    icon: typeof m.icon === 'string' && /^[a-z0-9-]+$/.test(m.icon) ? m.icon : 'puzzle',
    surface: 'admin',
    hosts,
    permissions,
    slots,
    writeMode: 'propose',
    settings,
    actions,
  }
}

export function validateConfig(m: AdminPluginManifest, input: unknown): Record<string, string | number | boolean> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) bad('配置必须是对象')
  const src = input as Record<string, unknown>
  const out = defaultConfig(m)
  for (const s of m.settings) {
    if (!(s.key in src)) continue
    const v = src[s.key]
    if (s.type === 'boolean') {
      if (typeof v !== 'boolean') bad(`「${s.label}」必须是开关值`)
      out[s.key] = v
    } else if (s.type === 'number') {
      const n = typeof v === 'number' ? v : Number(v)
      if (!Number.isFinite(n)) bad(`「${s.label}」必须是数字`)
      if (s.min !== undefined && n < s.min) bad(`「${s.label}」不能小于 ${s.min}`)
      if (s.max !== undefined && n > s.max) bad(`「${s.label}」不能大于 ${s.max}`)
      out[s.key] = n
    } else {
      if (typeof v !== 'string' || v.length > 200) bad(`「${s.label}」必须是 200 字以内文本`)
      out[s.key] = v.trim()
    }
  }
  // 本地桥地址只许回环：探测不带密钥，但也不能把宿主变成 SSRF 跳板
  if (m.id === 'anomaly-review' && typeof out.bridgeHost === 'string') {
    if (!['127.0.0.1', 'localhost', '::1'].includes(out.bridgeHost)) bad('本地桥地址只允许回环（127.0.0.1 / localhost / ::1）')
  }
  return out
}

/* ------------------------------------------------------------------ 检查 */

export type PluginCheck = {
  connection: PluginConnection
  summary: string
  detail: Record<string, unknown>
}

type PortEntry = { id: string; port: number; title: string; external: boolean }

function workspaceRoot(): string {
  const candidates = [process.env.META_TACTICS_ROOT, resolve(process.cwd(), '..'), process.cwd()].filter(Boolean) as string[]
  for (const c of candidates) {
    if (existsSync(resolve(c, 'PORTS.md'))) return c
  }
  return candidates[0] ?? process.cwd()
}

function parsePortsMd(text: string): PortEntry[] {
  const out: PortEntry[] = []
  for (const line of text.split('\n')) {
    const cells = line.split('|').map((c) => c.trim()).filter(Boolean)
    if (cells.length < 3) continue
    const port = Number(cells[1])
    if (!Number.isInteger(port) || port < 1 || port > 65535) continue
    if (!/^[a-z0-9][a-z0-9:-]*$/i.test(cells[0])) continue
    out.push({ id: cells[0], port, title: cells[2], external: cells[0].startsWith('magpie:') })
  }
  return out
}

function parseProjectsMjs(text: string): PortEntry[] {
  const out: PortEntry[] = []
  const re = /\{\s*id:\s*'([^']+)',[^}]*?port:\s*(\d+)(?:,[^}]*?title:\s*'([^']*)')?/g
  let match: RegExpExecArray | null
  while ((match = re.exec(text))) {
    out.push({ id: match[1], port: Number(match[2]), title: match[3] ?? match[1], external: match[1].startsWith('magpie:') })
  }
  return out
}

async function probePort(port: number, timeoutMs: number): Promise<{ listening: boolean; httpStatus: number | null; ms: number }> {
  const started = Date.now()
  try {
    const res = await fetch(`http://127.0.0.1:${port}/`, {
      method: 'GET',
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
    })
    // 只探活不读正文，避免把各服务首页内容拉进插件结果
    try { await res.body?.cancel() } catch {}
    return { listening: true, httpStatus: res.status, ms: Date.now() - started }
  } catch {
    return { listening: false, httpStatus: null, ms: Date.now() - started }
  }
}

async function checkOps(config: Record<string, string | number | boolean>): Promise<PluginCheck> {
  const root = workspaceRoot()
  const portsPath = resolve(root, 'PORTS.md')
  const projectsPath = resolve(root, 'scripts/lib/projects.mjs')
  const timeoutMs = typeof config.timeoutMs === 'number' ? config.timeoutMs : 900
  const includeExternal = config.includeExternal !== false
  if (!existsSync(portsPath) || !existsSync(projectsPath)) {
    return {
      connection: 'disconnected',
      summary: '找不到根目录端口登记（PORTS.md / scripts/lib/projects.mjs），无法做同步巡检。',
      detail: { registryFound: false },
    }
  }
  const fromMd = parsePortsMd(readFileSync(portsPath, 'utf8'))
  const fromMjs = parseProjectsMjs(readFileSync(projectsPath, 'utf8'))
  const mdMap = new Map(fromMd.map((e) => [e.id, e]))
  const mjsMap = new Map(fromMjs.map((e) => [e.id, e]))
  const mismatches: { id: string; portsMd: number | null; projectsMjs: number | null }[] = []
  for (const id of new Set([...mdMap.keys(), ...mjsMap.keys()])) {
    const a = mdMap.get(id)?.port ?? null
    const b = mjsMap.get(id)?.port ?? null
    if (a !== b) mismatches.push({ id, portsMd: a, projectsMjs: b })
  }
  const entries = fromMd.filter((e) => includeExternal || !e.external)
  const ports = await Promise.all(
    entries.map(async (e) => ({ ...e, ...(await probePort(e.port, timeoutMs)), inSync: (mjsMap.get(e.id)?.port ?? null) === e.port })),
  )
  const listening = ports.filter((p) => p.listening).length
  const connection: PluginConnection = mismatches.length ? 'degraded' : listening === ports.length ? 'connected' : listening > 0 ? 'degraded' : 'disconnected'
  const summary = mismatches.length
    ? `端口登记不一致 ${mismatches.length} 处（已生成提议，未改文件）；${listening}/${ports.length} 个端口在监听。`
    : `端口登记两处同步；${listening}/${ports.length} 个端口在监听${listening < ports.length ? '，未监听的见明细（手动任务/未启动属正常）' : ''}。`
  return { connection, summary, detail: { registryFound: true, mismatches, ports } }
}

async function checkAnomaly(config: Record<string, string | number | boolean>): Promise<PluginCheck> {
  const host = typeof config.bridgeHost === 'string' ? config.bridgeHost : '127.0.0.1'
  const port = typeof config.bridgePort === 'number' ? config.bridgePort : 18472
  const timeoutMs = typeof config.timeoutMs === 'number' ? config.timeoutMs : 1500
  const endpoint = `http://${host === '::1' ? '[::1]' : host}:${port}/v1/models`
  try {
    // 密钥不经插件：探测不带 Authorization、不发送任何审计/业务数据
    const res = await fetch(endpoint, { method: 'GET', signal: AbortSignal.timeout(timeoutMs) })
    let models: number | null = null
    if (res.ok) {
      try {
        const body = (await res.json()) as { data?: unknown[] }
        models = Array.isArray(body?.data) ? body.data.length : null
      } catch {}
    } else {
      try { await res.body?.cancel() } catch {}
    }
    if (!res.ok) {
      return {
        connection: 'degraded',
        summary: `本地桥端点有响应但返回 HTTP ${res.status}，研判不可用。`,
        detail: { endpoint, httpStatus: res.status, models },
      }
    }
    return {
      connection: 'connected',
      summary: `本地 Agent 桥已连接${models !== null ? `，可用模型 ${models} 个` : ''}。一期只做连接检测与只读研判入口，未发送审计数据。`,
      detail: { endpoint, httpStatus: res.status, models },
    }
  } catch {
    return {
      connection: 'disconnected',
      summary: `本地 Agent 桥未连接（${endpoint} 不可达）。请先在本机启动桥接进程；未连接时不做研判、不假装有结论。`,
      detail: { endpoint, httpStatus: null, models: null },
    }
  }
}

function checkPoints(): PluginCheck {
  ensureTables()
  const tables = (useDb().prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((r) => r.name)
  const ledgerTables = tables.filter((t) => /ledger|points|credit|wallet|order/i.test(t))
  if (!ledgerTables.length) {
    return {
      connection: 'not-applicable',
      summary: '不适用：官网没有用户、订单与积分账本（已核对本站数据库表），积分异常检测应在元弈梦媒后台运行。',
      detail: { ledgerTables, checkedTableCount: tables.length },
    }
  }
  return {
    connection: 'degraded',
    summary: `检测到疑似账本表（${ledgerTables.join('、')}），但官网一期未开放账本扫描执行器。`,
    detail: { ledgerTables, checkedTableCount: tables.length },
  }
}

export async function checkPlugin(m: AdminPluginManifest, source: PluginSource): Promise<PluginCheck> {
  const config = configOf(m)
  if (m.id === 'ops-inspection') return checkOps(config)
  if (m.id === 'anomaly-review') return checkAnomaly(config)
  if (m.id === 'points-anomaly') return checkPoints()
  return {
    connection: 'disconnected',
    summary: source === 'github'
      ? '已通过 GitHub 声明式接入，但宿主未提供该插件的执行器：一期不执行插件代码，只展示清单、权限与状态。'
      : '宿主未提供该插件的执行器。',
    detail: { declarativeOnly: true },
  }
}

/* ------------------------------------------------------------------ 提议 */

export function createProposal(pluginId: string, action: string, title: string, detail: unknown, actor: string) {
  ensureTables()
  const pending = useDb()
    .prepare("SELECT id FROM admin_plugin_proposals WHERE plugin_id = ? AND action = ? AND status = 'pending' ORDER BY id DESC LIMIT 1")
    .get(pluginId, action) as { id: number } | undefined
  if (pending) {
    useDb()
      .prepare('UPDATE admin_plugin_proposals SET title = ?, detail_json = ? WHERE id = ?')
      .run(title.slice(0, 200), JSON.stringify(detail ?? {}).slice(0, 8000), pending.id)
    auditPlugin(pluginId, actor, 'proposal-updated', { proposalId: pending.id, action })
    return pending.id
  }
  const r = useDb()
    .prepare('INSERT INTO admin_plugin_proposals(plugin_id, action, title, detail_json, created_by) VALUES(?, ?, ?, ?, ?)')
    .run(pluginId, action, title.slice(0, 200), JSON.stringify(detail ?? {}).slice(0, 8000), actor)
  const id = Number(r.lastInsertRowid)
  auditPlugin(pluginId, actor, 'proposal-created', { proposalId: id, action, title })
  return id
}

export function decideProposal(proposalId: number, decision: 'confirmed' | 'rejected', actor: string) {
  ensureTables()
  const row = useDb().prepare('SELECT * FROM admin_plugin_proposals WHERE id = ?').get(proposalId) as
    | { id: number; plugin_id: string; action: string; status: string }
    | undefined
  if (!row) throw createError({ statusCode: 404, message: '提议不存在' })
  if (row.status !== 'pending') throw createError({ statusCode: 409, message: '该提议已处理，不能重复决定' })
  const note =
    decision === 'confirmed'
      ? '管理员已确认。一期宿主未开放高风险写执行器，未自动执行；请按提议明细人工处理，处理结果另行留痕。'
      : '管理员已驳回，未执行任何写操作。'
  useDb()
    .prepare("UPDATE admin_plugin_proposals SET status = ?, execution_note = ?, decided_at = datetime('now'), decided_by = ? WHERE id = ?")
    .run(decision, note, actor, proposalId)
  auditPlugin(row.plugin_id, actor, decision === 'confirmed' ? 'proposal-confirmed' : 'proposal-rejected', {
    proposalId,
    action: row.action,
    executed: false,
  })
  return { id: proposalId, status: decision, executionNote: note }
}

function listProposals() {
  ensureTables()
  const rows = useDb().prepare('SELECT * FROM admin_plugin_proposals ORDER BY id DESC LIMIT 30').all() as any[]
  return rows.map((r) => ({
    id: r.id,
    pluginId: r.plugin_id,
    action: r.action,
    title: r.title,
    detail: safeJson(r.detail_json),
    status: r.status,
    executionNote: r.execution_note,
    createdAt: r.created_at,
    createdBy: r.created_by,
    decidedAt: r.decided_at,
    decidedBy: r.decided_by,
  }))
}

function listAudit() {
  ensureTables()
  const rows = useDb().prepare('SELECT * FROM admin_plugin_audit ORDER BY id DESC LIMIT 30').all() as any[]
  return rows.map((r) => ({
    id: r.id,
    pluginId: r.plugin_id,
    actor: r.actor,
    event: r.event,
    detail: safeJson(r.detail_json),
    createdAt: r.created_at,
  }))
}

function safeJson(text: unknown): unknown {
  try {
    return JSON.parse(typeof text === 'string' ? text : '{}')
  } catch {
    return {}
  }
}

/* ------------------------------------------------------------------ 列表 / 运行 */

export async function listAdminPlugins() {
  ensureTables()
  const entries = allManifests()
  const plugins = await Promise.all(
    entries.map(async ({ manifest: m, source, sha256, sourceUrl, repo, ref, path }) => {
      const enabled = enabledOf(m, source)
      const row = stateRow(m.id)
      const check: PluginCheck = enabled
        ? await checkPlugin(m, source)
        : { connection: 'disabled', summary: '已停用，开启后才做连接检测。', detail: {} }
      return {
        ...m,
        source,
        sha256,
        sourceUrl: sourceUrl ?? null,
        repo: repo ?? null,
        ref: ref ?? null,
        path: path ?? null,
        enabled,
        config: configOf(m),
        connection: check.connection,
        connectionSummary: check.summary,
        checkDetail: check.detail,
        lastRunAt: row?.last_run_at ?? null,
        lastStatus: row?.last_status ?? null,
        lastSummary: row?.last_summary ?? '',
        lastDetail: row?.last_detail_json ? safeJson(row.last_detail_json) : null,
      }
    }),
  )
  return {
    checkedAt: new Date().toISOString(),
    policy: {
      surface: 'admin',
      host: 'official-admin',
      trustedOnly: '只认自家提供（George / 元弈）：内置清单 + GitHub 自家仓库 manifest，安装前预览权限与哈希并确认。',
      writeMode: '只读默认；低风险动作宿主直写并审计，高风险动作提议确认，插件永不直写。',
      secretPolicy: '密钥不经插件：配置禁止密钥字段，探测不带鉴权头，需要调用时走宿主。',
      codePolicy: 'GitHub 安装只拉 manifest 做声明式接入，不下载、不执行插件代码。',
      githubOwnerAllowlist: GITHUB_OWNER_ALLOWLIST,
    },
    slots: SLOT_CATALOG,
    plugins,
    proposals: listProposals(),
    audit: listAudit(),
  }
}

export async function runAdminPlugin(id: string, actor: string) {
  const entry = findManifest(id)
  if (!entry) throw createError({ statusCode: 404, message: '插件不存在' })
  const { manifest: m, source } = entry
  if (!enabledOf(m, source)) throw createError({ statusCode: 409, message: `「${m.name}」已停用，先开启再检测` })
  const check = await checkPlugin(m, source)
  upsertState(
    id,
    { lastRunAt: new Date().toISOString(), lastStatus: check.connection, lastSummary: check.summary, lastDetail: check.detail },
    actor,
  )
  auditPlugin(id, actor, 'check', { connection: check.connection, summary: check.summary })
  // 巡检发现登记不一致：高风险写只生成提议，绝不直接改登记文件
  let proposalId: number | null = null
  if (id === 'ops-inspection') {
    const mismatches = (check.detail as { mismatches?: unknown[] }).mismatches ?? []
    if (mismatches.length) {
      proposalId = createProposal(id, 'port-registry-sync', `端口登记不一致 ${mismatches.length} 处，提议同步 PORTS.md 与 projects.mjs`, { mismatches }, actor)
    }
  }
  return { id, connection: check.connection, summary: check.summary, detail: check.detail, proposalId }
}

export function isPluginEnabled(id: string): boolean {
  const entry = findManifest(id)
  return entry ? enabledOf(entry.manifest, entry.source) : false
}

export function patchAdminPlugin(id: string, patch: { enabled?: unknown; config?: unknown }, actor: string) {
  const entry = findManifest(id)
  if (!entry) throw createError({ statusCode: 404, message: '插件不存在' })
  const { manifest: m } = entry
  const changes: string[] = []
  if (patch.config !== undefined) {
    const config = validateConfig(m, patch.config)
    upsertState(id, { config }, actor)
    changes.push('config')
    auditPlugin(id, actor, 'config-updated', { keys: Object.keys(config) })
  }
  if (patch.enabled !== undefined) {
    if (typeof patch.enabled !== 'boolean') bad('enabled 必须是布尔值')
    upsertState(id, { enabled: patch.enabled }, actor)
    changes.push(patch.enabled ? 'enabled' : 'disabled')
    // 开关是低风险宿主写：直接执行并审计
    auditPlugin(id, actor, patch.enabled ? 'enabled' : 'disabled', { risk: 'low', executedBy: 'host' })
  }
  if (!changes.length) bad('没有可更新的字段（enabled / config）')
  return { id, enabled: enabledOf(m, entry.source), config: configOf(m), changes }
}

/**
 * 动作分级：低风险由宿主直接执行并审计；高风险不执行，只生成提议等管理员确认。
 * 插件本体永远拿不到写通道，writeMode 恒为 propose。
 */
export async function runPluginAction(id: string, actionId: string, actor: string) {
  const entry = findManifest(id)
  if (!entry) throw createError({ statusCode: 404, message: '插件不存在' })
  const action = entry.manifest.actions.find((a) => a.id === actionId)
  if (!action) throw createError({ statusCode: 404, message: '该插件没有声明这个动作' })
  if (action.risk === 'high') {
    const proposalId = createProposal(id, action.id, `${entry.manifest.name}：${action.label}（高风险，待确认）`, { description: action.description }, actor)
    return { id, action: action.id, risk: action.risk, executed: false, proposalId, message: '高风险动作未执行，已生成提议，确认后仍由宿主决定执行方式。' }
  }
  const result = await runAdminPlugin(id, actor)
  auditPlugin(id, actor, 'action-low-risk-executed', { action: action.id, executedBy: 'host', connection: result.connection })
  return { id, action: action.id, risk: action.risk, executed: true, proposalId: result.proposalId, message: result.summary, connection: result.connection, detail: result.detail }
}

/* ------------------------------------------------------------------ GitHub 安装 */

export type GithubInstallInput = { repo?: unknown; ref?: unknown; path?: unknown; expectedSha256?: unknown }

function parseGithubInput(input: GithubInstallInput) {
  let repo = typeof input.repo === 'string' ? input.repo.trim() : ''
  repo = repo.replace(/^https?:\/\/github\.com\//i, '').replace(/\.git$/i, '').replace(/\/+$/, '')
  const parts = repo.split('/')
  if (parts.length !== 2 || !parts.every((p) => /^[A-Za-z0-9_.-]+$/.test(p))) {
    bad('仓库格式应为 owner/repo（或 github.com 仓库地址）')
  }
  const [owner, name] = parts as [string, string]
  if (!GITHUB_OWNER_ALLOWLIST.some((o) => o.toLowerCase() === owner.toLowerCase())) {
    bad(`只认自家提供：GitHub 账号 ${owner} 不在允许清单（${GITHUB_OWNER_ALLOWLIST.join('、')}）`)
  }
  const ref = typeof input.ref === 'string' && input.ref.trim() ? input.ref.trim() : 'main'
  if (!/^[A-Za-z0-9_.\/-]+$/.test(ref) || ref.includes('..')) bad('ref 不合法')
  const path = typeof input.path === 'string' && input.path.trim() ? input.path.trim().replace(/^\/+/, '') : 'manifest.json'
  if (path.includes('..') || !/(^|\/)manifest\.json$/.test(path)) bad('path 必须指向仓库内的 manifest.json')
  return { owner, name, repo: `${owner}/${name}`, ref, path }
}

async function fetchGithubManifest(input: GithubInstallInput) {
  const { owner, name, repo, ref, path } = parseGithubInput(input)
  const url = `https://raw.githubusercontent.com/${owner}/${name}/${ref}/${path}`
  let text: string
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(8000), headers: { accept: 'application/json' } })
    if (!res.ok) bad(`拉取 manifest 失败：GitHub 返回 HTTP ${res.status}（检查仓库 / 分支 / 路径）`)
    text = await res.text()
  } catch (e: any) {
    if (e?.statusCode) throw e
    bad(`拉取 manifest 失败：${String(e?.message ?? e).slice(0, 160)}`)
  }
  if (text!.length > 65536) bad('manifest 过大（上限 64KB）')
  let raw: unknown
  try {
    raw = JSON.parse(text!)
  } catch {
    bad('manifest.json 不是合法 JSON')
  }
  const manifest = validateManifest(raw)
  const sha256 = createHash('sha256').update(text!).digest('hex')
  return { manifest, sha256, sourceUrl: url, repo, ref, path }
}

export async function previewGithubPlugin(input: GithubInstallInput, actor: string) {
  const got = await fetchGithubManifest(input)
  if (BUILTIN.some((b) => b.id === got.manifest.id)) bad(`插件 id「${got.manifest.id}」与内置插件冲突，内置清单不可被 GitHub 包覆盖`)
  auditPlugin(got.manifest.id, actor, 'github-preview', { repo: got.repo, ref: got.ref, path: got.path, sha256: got.sha256 })
  return { ...got, note: '预览未安装。确认名称、权限、扩展点与哈希无误后再安装；安装只登记 manifest，不执行插件代码，装后默认关闭。' }
}

export async function installGithubPlugin(input: GithubInstallInput, actor: string) {
  const expected = typeof input.expectedSha256 === 'string' ? input.expectedSha256.trim() : ''
  if (!/^[a-f0-9]{64}$/.test(expected)) bad('安装必须带预览时的 manifest 哈希（expectedSha256），防止预览与安装内容不一致')
  const got = await fetchGithubManifest(input)
  if (got.sha256 !== expected) bad('manifest 内容与预览时不一致（哈希变化），请重新预览确认')
  if (BUILTIN.some((b) => b.id === got.manifest.id)) bad(`插件 id「${got.manifest.id}」与内置插件冲突，内置清单不可被 GitHub 包覆盖`)
  ensureTables()
  const existed = useDb().prepare('SELECT id FROM admin_plugin_installed WHERE id = ?').get(got.manifest.id)
  useDb()
    .prepare(
      `INSERT INTO admin_plugin_installed(id, manifest_json, manifest_sha256, source_url, repo, ref, path, installed_by, updated_at)
       VALUES(?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
       ON CONFLICT(id) DO UPDATE SET manifest_json = excluded.manifest_json, manifest_sha256 = excluded.manifest_sha256,
         source_url = excluded.source_url, repo = excluded.repo, ref = excluded.ref, path = excluded.path,
         installed_by = excluded.installed_by, updated_at = datetime('now')`,
    )
    .run(got.manifest.id, JSON.stringify(got.manifest), got.sha256, got.sourceUrl, got.repo, got.ref, got.path, actor)
  if (!existed) upsertState(got.manifest.id, { enabled: false, config: defaultConfig(got.manifest) }, actor)
  auditPlugin(got.manifest.id, actor, existed ? 'github-updated' : 'github-installed', {
    repo: got.repo,
    ref: got.ref,
    path: got.path,
    sha256: got.sha256,
    version: got.manifest.version,
    permissions: got.manifest.permissions,
  })
  return { id: got.manifest.id, version: got.manifest.version, sha256: got.sha256, updated: Boolean(existed), enabled: isPluginEnabled(got.manifest.id) }
}

export function uninstallGithubPlugin(id: string, actor: string) {
  ensureTables()
  if (BUILTIN.some((b) => b.id === id)) bad('内置插件不能卸载，只能停用')
  const row = useDb().prepare('SELECT id, repo FROM admin_plugin_installed WHERE id = ?').get(id) as { id: string; repo: string } | undefined
  if (!row) throw createError({ statusCode: 404, message: '该插件不是 GitHub 装入的，或不存在' })
  useDb().prepare('DELETE FROM admin_plugin_installed WHERE id = ?').run(id)
  useDb().prepare('DELETE FROM admin_plugin_state WHERE plugin_id = ?').run(id)
  auditPlugin(id, actor, 'github-uninstalled', { repo: row.repo })
  return { id, uninstalled: true }
}
