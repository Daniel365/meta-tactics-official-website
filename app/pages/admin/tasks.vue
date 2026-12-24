<script setup lang="ts">
import { CalendarClock, CircleAlert, CircleCheck, CircleSlash, Loader2, Play, RefreshCw, Save } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Switch } from '@/components/ui/switch'
import { toast } from 'vue-sonner'
import { errText } from '~/composables/useAdmin'

definePageMeta({ layout: 'admin', middleware: 'admin' })

type TaskStatus = 'ok' | 'error' | 'skipped'
type TaskView = {
  id: string
  name: string
  description: string
  defaultCron: string
  defaultEnabled?: boolean
  enabled: boolean
  cron: string
  cron_text: string
  next_run_at: string | null
  last_run_at: string | null
  last_status: TaskStatus | null
  last_message: string
  last_ms: number
  runs: number
  running: boolean
}
type Snapshot = { now: string; timezone: string; tick_seconds: number; tasks: TaskView[] }

const empty: Snapshot = { now: '', timezone: '', tick_seconds: 30, tasks: [] }
const { data, refresh, status } = await useFetch<Snapshot>('/api/admin/scheduler', { default: () => empty })

/** 改 cron 的草稿：按任务 id 存，没动过就是原值 */
const drafts = reactive<Record<string, string>>({})
const savingCron = ref('')
const runningId = ref('')
const togglingId = ref('')

function syncDrafts(snap: Snapshot) {
  for (const t of snap.tasks) drafts[t.id] = t.cron
}
syncDrafts(data.value ?? empty)

const STATUS_META: Record<TaskStatus, { label: string; cls: string; icon: unknown }> = {
  ok: { label: '成功', cls: 'is-ok', icon: CircleCheck },
  error: { label: '失败', cls: 'is-error', icon: CircleAlert },
  skipped: { label: '跳过', cls: 'is-skipped', icon: CircleSlash },
}

/* 时间只在浏览器里算：SSR 与客户端时区/秒级差异会让文本对不上，触发 hydration 告警。
   数据刷新走实时事件（scheduler:task），不再用 tick 轮询；相对时间随事件/手动刷新一起更新。 */
const mounted = ref(false)
const nowTick = ref(Date.now())
const rt = useRealtime()

/** 事件刷新：重拉快照对账，但别冲掉用户正在编辑的 cron 草稿（草稿偏离旧 cron 的保留）。 */
let eventRefreshTimer: ReturnType<typeof setTimeout> | null = null
function refreshFromEvent(snapshot?: Snapshot) {
  nowTick.value = Date.now()
  const apply = (snap: Snapshot) => {
    const oldCron = new Map((data.value?.tasks ?? []).map((t) => [t.id, t.cron]))
    data.value = snap
    for (const t of snap.tasks) {
      if (drafts[t.id] === undefined || drafts[t.id] === oldCron.get(t.id)) drafts[t.id] = t.cron
    }
  }
  if (snapshot?.tasks) {
    apply(snapshot)
    return
  }
  if (eventRefreshTimer) clearTimeout(eventRefreshTimer)
  eventRefreshTimer = setTimeout(async () => {
    await refresh()
    if (data.value) apply(data.value)
  }, 150)
}

onMounted(() => {
  mounted.value = true
  const offTask = rt.onEvent('scheduler:task', (p: any) => {
    // 连接即推的 snapshot 直接落页；其余事件只带标识，重拉接口对账
    refreshFromEvent(p?.status === 'snapshot' ? (p.snapshot as Snapshot) : undefined)
  })
  const offReconnected = rt.onEvent('realtime:reconnected', () => refreshFromEvent())
  onBeforeUnmount(() => {
    offTask()
    offReconnected()
    if (eventRefreshTimer) clearTimeout(eventRefreshTimer)
  })
})

function abs(iso: string | null) {
  if (!iso || !mounted.value) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  const p = (n: number) => String(n).padStart(2, '0')
  return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}
function rel(iso: string | null, past = false) {
  if (!iso || !mounted.value) return ''
  const t = Date.parse(iso)
  if (Number.isNaN(t)) return ''
  const diff = past ? nowTick.value - t : t - nowTick.value
  const min = Math.round(Math.abs(diff) / 60_000)
  const text = min < 1 ? '不到 1 分钟' : min < 60 ? `${min} 分钟` : min < 1440 ? `${Math.round(min / 60)} 小时` : `${Math.round(min / 1440)} 天`
  if (past) return `${text}前`
  return diff < 0 ? `已过期（${text}）` : `${text}后`
}
function ms(v: number) {
  if (!v) return '—'
  return v < 1000 ? `${v} ms` : `${(v / 1000).toFixed(1)} s`
}

async function toggle(t: TaskView, enabled: boolean) {
  if (togglingId.value) return
  togglingId.value = t.id
  try {
    await $fetch(`/api/admin/scheduler/${t.id}`, { method: 'PATCH', body: { enabled } })
    await refresh()
    syncDrafts(data.value ?? empty)
    toast.success(enabled ? `「${t.name}」已启用` : `「${t.name}」已停用`)
  } catch (e) {
    toast.error('切换失败', { description: errText(e) })
  } finally {
    togglingId.value = ''
  }
}

async function saveCron(t: TaskView) {
  const next = (drafts[t.id] ?? '').trim().replace(/\s+/g, ' ')
  if (!next || next === t.cron) return
  savingCron.value = t.id
  try {
    await $fetch(`/api/admin/scheduler/${t.id}`, { method: 'PATCH', body: { cron: next } })
    await refresh()
    syncDrafts(data.value ?? empty)
    toast.success(`「${t.name}」的 cron 已更新`, { description: next })
  } catch (e) {
    toast.error('cron 不合法', { description: errText(e) })
  } finally {
    savingCron.value = ''
  }
}

async function runNow(t: TaskView) {
  if (runningId.value) return
  runningId.value = t.id
  try {
    const r = await $fetch<{ status: TaskStatus; message: string; ms: number }>('/api/admin/scheduler/run', {
      method: 'POST',
      body: { id: t.id },
    })
    await refresh()
    syncDrafts(data.value ?? empty)
    const text = `${r.message || '（无返回信息）'} · ${ms(r.ms)}`
    if (r.status === 'error') toast.error(`「${t.name}」运行失败`, { description: text })
    else if (r.status === 'skipped') toast.info(`「${t.name}」已跳过`, { description: text })
    else toast.success(`「${t.name}」已跑完`, { description: text })
  } catch (e) {
    toast.error('运行失败', { description: errText(e) })
  } finally {
    runningId.value = ''
  }
}

async function refreshAll() {
  await refresh()
  syncDrafts(data.value ?? empty)
  nowTick.value = Date.now()
}

useHead({ title: '后台 · 定时任务' })
</script>

<template>
  <div class="tsk">
    <header class="tsk-head">
      <div>
        <p class="tsk-label"><CalendarClock class="inline size-3.5" /> SCHEDULER</p>
        <h1 class="tsk-title">定时任务</h1>
        <p class="tsk-lead">
          所有自动跑的事都挂在这里：改 cron、开关、立即跑一次。加新任务只需要在
          <code>server/utils/tasks.ts</code> 里多写一个 <code>registerTask()</code>，这一页会自动出现它。
        </p>
      </div>
      <div class="tsk-head__side">
        <ClientOnly>
          <span class="tsk-tz">
            {{ data?.timezone }} · 每 {{ data?.tick_seconds }} 秒检查一次 ·
            <span :title="rt.statusLabel.value">{{ rt.status.value === 'connected' ? '实时推送中' : rt.statusLabel.value }}</span>
          </span>
        </ClientOnly>
        <Button variant="outline" size="sm" :disabled="status === 'pending'" @click="refreshAll">
          <RefreshCw :class="{ 'animate-spin': status === 'pending' }" />
          刷新
        </Button>
      </div>
    </header>

    <p v-if="!data?.tasks.length" class="tsk-empty">
      <Loader2 class="size-4 animate-spin" />
      正在读取任务列表…
    </p>

    <ol v-else class="tsk-list">
      <li v-for="(t, i) in data.tasks" :key="t.id" class="tsk-card" :class="{ 'is-off': !t.enabled }">
        <div class="tsk-card__top">
          <span class="tsk-no">{{ String(i + 1).padStart(2, '0') }}</span>
          <div class="tsk-id">
            <strong>{{ t.name }}</strong>
            <code>{{ t.id }}</code>
          </div>
          <span class="tsk-badges">
            <Badge v-if="t.running" variant="outline" class="tsk-badge is-running">
              <Loader2 class="animate-spin" />
              运行中
            </Badge>
            <Badge v-else-if="t.last_status" variant="outline" class="tsk-badge" :class="STATUS_META[t.last_status].cls">
              <component :is="STATUS_META[t.last_status].icon" />
              {{ STATUS_META[t.last_status].label }}
            </Badge>
            <Badge v-else variant="outline" class="tsk-badge is-idle">还没跑过</Badge>
            <Badge v-if="!t.enabled" variant="outline" class="tsk-badge is-off">已停用</Badge>
          </span>
          <label class="tsk-switch">
            <span class="tsk-switch__text">{{ t.enabled ? '启用' : '停用' }}</span>
            <Switch
              :model-value="t.enabled"
              :disabled="togglingId === t.id"
              :aria-label="`${t.enabled ? '停用' : '启用'} ${t.name}`"
              @update:model-value="toggle(t, $event)"
            />
          </label>
        </div>

        <p class="tsk-desc">{{ t.description }}</p>

        <dl class="tsk-meta">
          <div>
            <dt>上次运行</dt>
            <dd>
              <ClientOnly>
                <span class="tsk-meta__main">{{ abs(t.last_run_at) }}</span>
                <span v-if="t.last_run_at" class="tsk-meta__sub">{{ rel(t.last_run_at, true) }}</span>
                <template #fallback><span class="tsk-meta__main">—</span></template>
              </ClientOnly>
              <span v-if="t.last_status" class="tsk-meta__note">{{ t.last_message || '（无返回信息）' }} · {{ ms(t.last_ms) }}</span>
            </dd>
          </div>
          <div>
            <dt>下次运行</dt>
            <dd>
              <ClientOnly>
                <span class="tsk-meta__main">{{ t.enabled ? abs(t.next_run_at) : '已停用' }}</span>
                <span v-if="t.enabled" class="tsk-meta__sub">{{ rel(t.next_run_at) }}</span>
                <template #fallback><span class="tsk-meta__main">—</span></template>
              </ClientOnly>
            </dd>
          </div>
          <div>
            <dt>累计运行</dt>
            <dd><span class="tsk-meta__main">{{ t.runs }} 次</span></dd>
          </div>
        </dl>

        <div class="tsk-actions">
          <form class="tsk-cron" @submit.prevent="saveCron(t)">
            <Input
              :id="`cron-${t.id}`"
              v-model="drafts[t.id]"
              class="tsk-cron__input"
              spellcheck="false"
              autocomplete="off"
              :aria-label="`${t.name} 的 cron`"
            />
            <Button
              type="submit"
              variant="outline"
              size="sm"
              :disabled="savingCron === t.id || !drafts[t.id]?.trim() || drafts[t.id]?.trim().replace(/\s+/g, ' ') === t.cron"
            >
              <Loader2 v-if="savingCron === t.id" class="animate-spin" />
              <Save v-else />
              保存
            </Button>
          </form>
          <span class="tsk-cron__text">
            {{ t.cron_text }}
            <template v-if="t.cron !== t.defaultCron"> · 默认 <code>{{ t.defaultCron }}</code></template>
          </span>
          <Button class="tsk-run" :disabled="runningId === t.id || t.running" @click="runNow(t)">
            <Loader2 v-if="runningId === t.id || t.running" class="animate-spin" />
            <Play v-else />
            {{ runningId === t.id || t.running ? '跑着…' : '立即运行' }}
          </Button>
        </div>
      </li>
    </ol>

    <p class="tsk-foot">
      cron 用 5 段：分 时 日 月 周（服务器时区 {{ data?.timezone || '本地' }}），支持 <code>*</code> <code>,</code> <code>-</code> <code>/</code>，
      周日写 <code>0</code> 或 <code>7</code>。总开关与检查间隔在
      <NuxtLink to="/admin/config">配置中心</NuxtLink>。
    </p>
  </div>
</template>

<style scoped>
.tsk {
  display: flex;
  flex-direction: column;
  gap: 22px;
}
.tsk-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 24px;
  flex-wrap: wrap;
  padding-bottom: 20px;
  border-bottom: 1px solid var(--adm-line4, #1e252f);
}
.tsk-label {
  font-family: var(--font-mono);
  font-size: 10px;
  letter-spacing: 0.16em;
  color: var(--adm-accent, #ff4d2e);
}
.tsk-title {
  margin: 8px 0 0;
  font-family: var(--font-display);
  font-size: 28px;
  font-weight: 600;
  letter-spacing: -0.02em;
  color: var(--adm-ink, #ebf0f5);
}
.tsk-lead {
  margin: 6px 0 0;
  max-width: 62ch;
  font-size: 13px;
  line-height: 1.7;
  color: var(--adm-ink-muted2, #8e99a8);
}
.tsk-lead code,
.tsk-foot code,
.tsk-cron__text code {
  font-family: var(--font-mono);
  font-size: 11.5px;
  color: var(--adm-ink-muted, #a3adbb);
  padding: 1px 5px;
  border-radius: 5px;
  background: var(--adm-mutedbg, #161c24);
  border: 1px solid var(--adm-line5, #232a35);
}
.tsk-head__side {
  display: flex;
  align-items: center;
  gap: 12px;
}
.tsk-tz {
  font-family: var(--font-mono);
  font-size: 10.5px;
  letter-spacing: 0.08em;
  color: var(--adm-ink-dim3, #67717f);
}
.tsk-empty {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  color: var(--adm-ink-muted2, #8e99a8);
}

.tsk-list {
  display: flex;
  flex-direction: column;
  gap: 14px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.tsk-card {
  border-radius: 14px;
  border: 1px solid var(--adm-line5, #232a35);
  background: var(--adm-surface, #0d1015);
  padding: 18px 20px 16px;
  transition: border-color 0.18s ease, opacity 0.18s ease;
}
.tsk-card:hover {
  border-color: var(--adm-input, #2a3340);
}
.tsk-card.is-off {
  opacity: 0.72;
}
.tsk-card__top {
  display: flex;
  align-items: center;
  gap: 14px;
  flex-wrap: wrap;
}
.tsk-no {
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--adm-ink-dim4, #5c6572);
}
.tsk-id {
  display: flex;
  align-items: baseline;
  gap: 10px;
  min-width: 0;
}
.tsk-id strong {
  font-size: 15px;
  font-weight: 600;
  color: var(--adm-ink, #ebf0f5);
}
.tsk-id code {
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--adm-ink-dim3, #67717f);
}
.tsk-badges {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.tsk-badge {
  gap: 4px;
  font-size: 11px;
  padding: 2px 8px;
}
.tsk-badge.is-ok {
  color: var(--adm-ok, #4ade80) !important;
  border-color: rgba(74, 222, 128, 0.28) !important;
  background: rgba(74, 222, 128, 0.08);
}
.tsk-badge.is-error {
  color: var(--adm-accent-soft-ink, #ff8a76) !important;
  border-color: rgba(255, 90, 74, 0.3) !important;
  background: rgba(255, 90, 74, 0.09);
}
.tsk-badge.is-skipped {
  color: var(--adm-warn, #fbbf24) !important;
  border-color: rgba(251, 191, 36, 0.28) !important;
  background: rgba(251, 191, 36, 0.07);
}
.tsk-badge.is-running {
  color: var(--adm-ink, #ebf0f5) !important;
  border-color: var(--adm-line5, #232a35) !important;
  background: var(--adm-mutedbg, #161c24);
}
.tsk-badge.is-idle,
.tsk-badge.is-off {
  color: var(--adm-ink-dim3, #67717f) !important;
  border-style: dashed !important;
}
.tsk-switch {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  margin-left: auto;
  font-size: 12px;
  color: var(--adm-ink-muted2, #8e99a8);
  cursor: pointer;
}
.tsk-desc {
  margin: 10px 0 0;
  max-width: 80ch;
  font-size: 12.5px;
  line-height: 1.7;
  color: var(--adm-ink-muted2, #8e99a8);
}
.tsk-meta {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px 20px;
  margin: 16px 0 0;
  padding: 14px 0 0;
  border-top: 1px dashed var(--adm-line4, #1e252f);
}
.tsk-meta dt {
  font-family: var(--font-mono);
  font-size: 9.5px;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--adm-ink-dim4, #5c6572);
}
.tsk-meta dd {
  display: flex;
  flex-direction: column;
  gap: 3px;
  margin: 6px 0 0;
  min-width: 0;
}
.tsk-meta__main {
  font-size: 13px;
  color: var(--adm-ink, #ebf0f5);
}
.tsk-meta__sub {
  font-family: var(--font-mono);
  font-size: 10.5px;
  color: var(--adm-ink-dim3, #67717f);
}
.tsk-meta__note {
  margin-top: 2px;
  font-size: 11.5px;
  line-height: 1.6;
  color: var(--adm-ink-muted2, #8e99a8);
  overflow-wrap: anywhere;
}
.tsk-actions {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  margin-top: 16px;
}
.tsk-cron {
  display: flex;
  align-items: center;
  gap: 8px;
}
.tsk-cron__input {
  width: 180px;
  height: 32px;
  font-family: var(--font-mono);
  font-size: 12px;
  background: var(--adm-bg, #0b0d11);
}
.tsk-cron__text {
  font-size: 12px;
  color: var(--adm-ink-dim3, #67717f);
}
.tsk-run {
  margin-left: auto;
}
.tsk-foot {
  font-size: 11.5px;
  line-height: 1.8;
  color: var(--adm-ink-dim4, #5c6572);
}
.tsk-foot a {
  color: var(--adm-accent-soft-ink, #ff8a76);
}
.tsk-foot a:hover {
  text-decoration: underline;
}

@media (max-width: 900px) {
  .tsk-meta {
    grid-template-columns: minmax(0, 1fr);
  }
  .tsk-run {
    margin-left: 0;
  }
}
</style>
