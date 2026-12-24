/**
 * 轻量定时任务调度器（零依赖）。
 *
 * - 任务在 server/utils/tasks.ts 里用 registerTask() 注册，这里只管「什么时候跑、跑得怎么样」
 * - cron 5 段：分 时 日 月 周（服务器本地时区；支持 * , - / 写法，周日 = 0 或 7）
 * - 状态存 settings('scheduler_state')：开关 / cron / 上次结果 / 下次时间，重启不丢
 * - Nitro 启动后由 server/plugins/scheduler.ts 起一个 30 秒 tick（globalThis 单例，防重复启动）
 * - 新任务第一次没有 next_run_at → 首次 tick 立即补跑一次（相当于原来的启动补一次）
 * - 总开关与心跳间隔在配置中心（scheduler.enabled / scheduler.tick_seconds），改完热生效；
 *   底层 interval 固定 5 秒醒一次，再按配置间隔决定是否真正 tick。
 */
import { cfgBool, cfgNumber } from './config'
import { emitSchedulerTask } from './realtime'

export type TaskStatus = 'ok' | 'error' | 'skipped'

export type TaskResult = {
  status?: TaskStatus
  message?: string
  detail?: unknown
}

export type TaskRun = (opts?: Record<string, any>) => Promise<TaskResult | string | void> | TaskResult | string | void

export type TaskDef = {
  id: string
  name: string
  description: string
  /** 默认 cron（5 段） */
  defaultCron: string
  defaultEnabled?: boolean
  run: TaskRun
}

export type TaskState = {
  enabled: boolean
  cron: string
  next_run_at: string | null
  last_run_at: string | null
  last_status: TaskStatus | null
  last_message: string
  last_ms: number
  runs: number
}

export type TaskView = Omit<TaskDef, 'run'> &
  TaskState & {
    running: boolean
    cron_text: string
  }

export type TaskRunResult = {
  id: string
  status: TaskStatus
  message: string
  ms: number
  ran_at: string
  detail?: unknown
}

export type SchedulerSnapshot = {
  now: string
  timezone: string
  tick_seconds: number
  tasks: TaskView[]
}

type SchedulerGlobals = {
  __wikiTaskDefs?: Map<string, TaskDef>
  __wikiTaskState?: Record<string, TaskState>
  __wikiTaskRunning?: Set<string>
  __wikiSchedulerStarted?: boolean
  __wikiSchedulerTimer?: ReturnType<typeof setInterval>
  __wikiSchedulerLastTick?: number
}
const G = globalThis as unknown as SchedulerGlobals

/* ------------------------------------------------------------------ cron */

type CronSpec = {
  minutes: number[]
  hours: number[]
  doms: Set<number>
  months: Set<number>
  dows: Set<number>
  domStar: boolean
  dowStar: boolean
}

function parseField(raw: string, min: number, max: number): Set<number> | null {
  const out = new Set<number>()
  for (const part of raw.split(',')) {
    const p = part.trim()
    if (!p) return null
    const [rangePart, stepPart] = p.split('/')
    const step = stepPart === undefined ? 1 : Number(stepPart)
    if (!Number.isInteger(step) || step <= 0) return null
    let lo: number
    let hi: number
    if (rangePart === '*') {
      lo = min
      hi = max
    } else if (rangePart.includes('-')) {
      const [a, b] = rangePart.split('-')
      lo = Number(a)
      hi = Number(b)
      if (!Number.isInteger(lo) || !Number.isInteger(hi)) return null
    } else {
      lo = Number(rangePart)
      hi = stepPart === undefined ? lo : max
      if (!Number.isInteger(lo)) return null
    }
    if (lo < min || hi > max || lo > hi) return null
    for (let v = lo; v <= hi; v += step) out.add(v)
  }
  return out.size ? out : null
}

export function parseCron(expr: string): CronSpec | null {
  const parts = String(expr ?? '').trim().split(/\s+/)
  if (parts.length !== 5) return null
  const minutes = parseField(parts[0], 0, 59)
  const hours = parseField(parts[1], 0, 23)
  const doms = parseField(parts[2], 1, 31)
  const months = parseField(parts[3], 1, 12)
  const dowsRaw = parseField(parts[4], 0, 7)
  if (!minutes || !hours || !doms || !months || !dowsRaw) return null
  const dows = new Set<number>()
  for (const d of dowsRaw) dows.add(d === 7 ? 0 : d)
  return {
    minutes: [...minutes].sort((a, b) => a - b),
    hours: [...hours].sort((a, b) => a - b),
    doms,
    months,
    dows,
    domStar: parts[2] === '*',
    dowStar: parts[4] === '*',
  }
}

/** 返回错误文案；合法返回 null */
export function validateCron(expr: string): string | null {
  const parts = String(expr ?? '').trim().split(/\s+/)
  if (parts.length !== 5) return 'cron 需要 5 段，用空格隔开：分 时 日 月 周（例：20 */4 * * *）'
  if (!parseCron(expr)) return 'cron 写法不合法：分 0-59 / 时 0-23 / 日 1-31 / 月 1-12 / 周 0-7，可用 * , - /'
  return null
}

/** 严格晚于 from 的下一个触发时间（本地时区） */
export function nextCronDate(expr: string, from: Date = new Date()): Date | null {
  const spec = parseCron(expr)
  if (!spec) return null
  const start = new Date(from.getTime())
  start.setSeconds(0, 0)
  start.setMinutes(start.getMinutes() + 1)
  const y0 = start.getFullYear()
  const m0 = start.getMonth()
  const d0 = start.getDate()
  for (let add = 0; add < 400; add++) {
    const day = new Date(y0, m0, d0 + add)
    if (!spec.months.has(day.getMonth() + 1)) continue
    const domOk = spec.doms.has(day.getDate())
    const dowOk = spec.dows.has(day.getDay())
    const dayOk =
      spec.domStar && spec.dowStar ? true : spec.domStar ? dowOk : spec.dowStar ? domOk : domOk || dowOk
    if (!dayOk) continue
    for (const h of spec.hours) {
      for (const mi of spec.minutes) {
        const cand = new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, mi, 0, 0)
        if (cand.getTime() >= start.getTime()) return cand
      }
    }
  }
  return null
}

const pad2 = (n: number) => String(n).padStart(2, '0')

/** 常见写法翻译成人话，认不出的就显示原始 cron */
export function describeCron(expr: string): string {
  const parts = String(expr ?? '').trim().split(/\s+/)
  if (parts.length !== 5) return ''
  const [mi, h, dom, mon, dow] = parts
  const simple = dom === '*' && mon === '*' && dow === '*'
  const fixedHM = /^\d+$/.test(h) && /^\d+$/.test(mi)
  if (simple) {
    if (mi === '*' && h === '*') return '每分钟'
    const mm = /^\*\/(\d+)$/.exec(mi)
    if (mm && h === '*') return `每 ${mm[1]} 分钟`
    const hm = /^\*\/(\d+)$/.exec(h)
    if (hm && /^\d+$/.test(mi)) return `每 ${hm[1]} 小时（第 ${Number(mi)} 分）`
    if (h === '*' && /^\d+$/.test(mi)) return `每小时第 ${Number(mi)} 分`
    if (fixedHM) return `每天 ${pad2(Number(h))}:${pad2(Number(mi))}`
  }
  if (mon === '*' && dom === '*' && fixedHM) {
    if (dow === '1-5') return `工作日 ${pad2(Number(h))}:${pad2(Number(mi))}`
    if (dow === '0,6' || dow === '6,0') return `周末 ${pad2(Number(h))}:${pad2(Number(mi))}`
  }
  // 每 N 天 HH:mm（如 0 4 */3 * * → 每 3 天 04:00）
  const domStep = /^\*\/(\d+)$/.exec(dom)
  if (mon === '*' && dow === '*' && fixedHM && domStep) return `每 ${domStep[1]} 天 ${pad2(Number(h))}:${pad2(Number(mi))}`
  return `cron ${parts.join(' ')}`
}

/* --------------------------------------------------------------- registry */

function defs(): Map<string, TaskDef> {
  if (!G.__wikiTaskDefs) G.__wikiTaskDefs = new Map()
  return G.__wikiTaskDefs
}

function runningSet(): Set<string> {
  if (!G.__wikiTaskRunning) G.__wikiTaskRunning = new Set()
  return G.__wikiTaskRunning
}

export function registerTask(def: TaskDef) {
  defs().set(def.id, def)
}

export function getTaskDef(id: string): TaskDef | undefined {
  return defs().get(id)
}

/* ------------------------------------------------------------------ state */

function defaultState(def: TaskDef): TaskState {
  return {
    enabled: def.defaultEnabled !== false,
    cron: def.defaultCron,
    next_run_at: null,
    last_run_at: null,
    last_status: null,
    last_message: '',
    last_ms: 0,
    runs: 0,
  }
}

function loadStates(): Record<string, TaskState> {
  if (G.__wikiTaskState) return G.__wikiTaskState
  const out: Record<string, TaskState> = {}
  try {
    const row = useDb().prepare("SELECT value FROM settings WHERE key = 'scheduler_state'").get() as
      | { value: string }
      | undefined
    if (row?.value) {
      const parsed = JSON.parse(row.value)
      if (parsed && typeof parsed === 'object') Object.assign(out, parsed)
    }
  } catch (e: any) {
    console.warn('[scheduler] state read failed:', String(e?.message ?? e).slice(0, 160))
  }
  G.__wikiTaskState = out
  return out
}

function saveStates() {
  try {
    setSetting('scheduler_state', loadStates())
  } catch (e: any) {
    console.warn('[scheduler] state save failed:', String(e?.message ?? e).slice(0, 160))
  }
}

function stateOf(def: TaskDef): TaskState {
  const all = loadStates()
  let s = all[def.id]
  if (!s) {
    s = defaultState(def)
    all[def.id] = s
    return s
  }
  const d = defaultState(def)
  if (typeof s.enabled !== 'boolean') s.enabled = d.enabled
  if (typeof s.cron !== 'string' || !parseCron(s.cron)) s.cron = d.cron
  if (s.next_run_at === undefined) s.next_run_at = null
  if (s.last_run_at === undefined) s.last_run_at = null
  if (s.last_status === undefined) s.last_status = null
  if (typeof s.last_message !== 'string') s.last_message = ''
  if (typeof s.last_ms !== 'number') s.last_ms = 0
  if (typeof s.runs !== 'number') s.runs = 0
  return s
}

function viewOf(def: TaskDef): TaskView {
  const s = stateOf(def)
  return {
    id: def.id,
    name: def.name,
    description: def.description,
    defaultCron: def.defaultCron,
    defaultEnabled: def.defaultEnabled,
    enabled: s.enabled,
    cron: s.cron,
    cron_text: describeCron(s.cron),
    next_run_at: s.next_run_at,
    last_run_at: s.last_run_at,
    last_status: s.last_status,
    last_message: s.last_message,
    last_ms: s.last_ms,
    runs: s.runs,
    running: runningSet().has(def.id),
  }
}

export function getSchedulerSnapshot(): SchedulerSnapshot {
  return {
    now: new Date().toISOString(),
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'local',
    tick_seconds: cfgNumber('scheduler.tick_seconds'),
    tasks: [...defs().values()].map(viewOf),
  }
}

/* ------------------------------------------------------------------- run */

function normalizeResult(r: unknown): TaskResult {
  if (r == null) return { status: 'ok', message: '' }
  if (typeof r === 'string') return { status: 'ok', message: r }
  const o = r as TaskResult
  return {
    status: o.status === 'error' || o.status === 'skipped' ? o.status : 'ok',
    message: typeof o.message === 'string' ? o.message : '',
    detail: o.detail,
  }
}

async function executeTask(def: TaskDef, opts?: Record<string, any>): Promise<TaskRunResult> {
  const running = runningSet()
  const s = stateOf(def)
  const started = Date.now()
  if (running.has(def.id)) {
    return { id: def.id, status: 'skipped', message: '任务正在运行中', ms: 0, ran_at: new Date().toISOString() }
  }
  running.add(def.id)
  emitSchedulerTask(def.id, 'running')
  try {
    const res = normalizeResult(await def.run(opts))
    // 只在真正跑完后计数：调度器提前占位 next_run_at 不算一次运行，避免「累计 N 次但没有上次结果」
    s.runs = (s.runs || 0) + 1
    s.last_run_at = new Date(started).toISOString()
    s.last_status = res.status ?? 'ok'
    s.last_message = (res.message ?? '').slice(0, 300)
    s.last_ms = Date.now() - started
    s.next_run_at = nextCronDate(s.cron, new Date())?.toISOString() ?? null
    saveStates()
    emitSchedulerTask(def.id, s.last_status)
    console.log(`[scheduler] ${def.id} ${s.last_status}${s.last_message ? ' · ' + s.last_message : ''} (${s.last_ms}ms)`)
    return { id: def.id, status: s.last_status, message: s.last_message, ms: s.last_ms, ran_at: s.last_run_at, detail: res.detail }
  } catch (e: any) {
    s.runs = (s.runs || 0) + 1
    s.last_run_at = new Date(started).toISOString()
    s.last_status = 'error'
    s.last_message = String(e?.message ?? e ?? '未知错误').slice(0, 300)
    s.last_ms = Date.now() - started
    s.next_run_at = nextCronDate(s.cron, new Date())?.toISOString() ?? null
    saveStates()
    emitSchedulerTask(def.id, 'error')
    console.warn(`[scheduler] ${def.id} error · ${s.last_message}`)
    return { id: def.id, status: 'error', message: s.last_message, ms: s.last_ms, ran_at: s.last_run_at }
  } finally {
    running.delete(def.id)
  }
}

/** 手动立即运行（后台「运行」按钮 / 首页刷新按钮） */
export async function runTaskNow(id: string, opts?: Record<string, any>): Promise<TaskRunResult> {
  const def = defs().get(id)
  if (!def) throw createError({ statusCode: 404, message: `任务不存在：${id}` })
  return executeTask(def, opts)
}

/** 改开关 / 改 cron */
export function updateTask(id: string, patch: { enabled?: boolean; cron?: string }): TaskView {
  const def = defs().get(id)
  if (!def) throw createError({ statusCode: 404, message: `任务不存在：${id}` })
  const s = stateOf(def)
  if (patch.enabled !== undefined) {
    s.enabled = patch.enabled === true
    if (!s.enabled) s.next_run_at = null
    else s.next_run_at = nextCronDate(s.cron, new Date())?.toISOString() ?? null
  }
  if (patch.cron !== undefined) {
    const expr = String(patch.cron).trim().replace(/\s+/g, ' ')
    const err = validateCron(expr)
    if (err) throw createError({ statusCode: 400, message: err })
    s.cron = expr
    s.next_run_at = s.enabled ? (nextCronDate(expr, new Date())?.toISOString() ?? null) : null
  }
  saveStates()
  emitSchedulerTask(def.id, 'updated')
  return viewOf(def)
}

/* ------------------------------------------------------------------ tick */

/** 底层醒来间隔；真正 tick 间隔由配置中心 scheduler.tick_seconds 决定，改完热生效。 */
const WAKE_MS = 5_000

/** 每次 tick：把到点的任务丢进执行器（不阻塞 tick 本身） */
export async function schedulerTick(): Promise<void> {
  if (!cfgBool('scheduler.enabled')) return
  const now = Date.now()
  const last = G.__wikiSchedulerLastTick ?? 0
  if (last && now - last < cfgNumber('scheduler.tick_seconds') * 1000) return
  G.__wikiSchedulerLastTick = now
  for (const def of defs().values()) {
    const s = stateOf(def)
    if (!s.enabled || runningSet().has(def.id)) continue
    const next = s.next_run_at ? Date.parse(s.next_run_at) : NaN
    const due = !Number.isFinite(next) || next <= now
    if (!due) continue
    // 先占位一个未来的时间，防止同一任务被下一次 tick 重复触发
    s.next_run_at = nextCronDate(s.cron, new Date(now + 60_000))?.toISOString() ?? null
    void executeTask(def)
  }
}

export function startScheduler(delayMs = 3500) {
  if (G.__wikiSchedulerStarted) return
  G.__wikiSchedulerStarted = true
  const run = () => {
    schedulerTick().catch((e: any) => console.warn('[scheduler] tick failed:', String(e?.message ?? e).slice(0, 200)))
  }
  setTimeout(run, delayMs)
  const timer = setInterval(run, WAKE_MS)
  ;(timer as unknown as { unref?: () => void }).unref?.()
  G.__wikiSchedulerTimer = timer
  console.log(`[scheduler] started · tick ${cfgNumber('scheduler.tick_seconds')}s · tasks: ${[...defs().keys()].join(', ') || '(none)'}`)
}
