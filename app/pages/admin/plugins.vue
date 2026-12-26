<script setup lang="ts">
import {
  Bot,
  CalendarClock,
  CircleAlert,
  CircleCheck,
  CircleSlash,
  Coins,
  Download,
  LayoutGrid,
  ListChecks,
  Loader2,
  PanelLeft,
  Play,
  Puzzle,
  Radar,
  Rows3,
  Settings2,
  ShieldCheck,
  Trash2,
} from 'lucide-vue-next'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { toast } from 'vue-sonner'
import { errText } from '~/composables/useAdmin'

definePageMeta({ layout: 'admin', middleware: 'admin' })

type Connection = 'connected' | 'degraded' | 'disconnected' | 'not-applicable' | 'disabled'
type Setting = { key: string; label: string; type: 'string' | 'number' | 'boolean'; default: string | number | boolean; help?: string; min?: number; max?: number }
type PluginAction = { id: string; label: string; risk: 'low' | 'high'; description: string }
type Plugin = {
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
  slots: string[]
  writeMode: 'propose'
  settings: Setting[]
  actions: PluginAction[]
  source: 'builtin' | 'github'
  sha256: string
  source_url: string | null
  repo: string | null
  ref: string | null
  path: string | null
  enabled: boolean
  config: Record<string, string | number | boolean>
  connection: Connection
  connectionSummary: string
  checkDetail: any
  lastRunAt: string | null
  lastStatus: string | null
  lastSummary: string
  lastDetail: any
}
type Proposal = {
  id: number
  pluginId: string
  action: string
  title: string
  detail: any
  status: 'pending' | 'confirmed' | 'rejected'
  executionNote: string
  created_at: string
  createdBy: string
  decidedAt: string | null
  decidedBy: string | null
}
type Audit = { id: number; pluginId: string; actor: string; event: string; detail: any; created_at: string }
type Snapshot = {
  checkedAt: string
  policy: Record<string, any> | null
  slots: { id: string; label: string; description: string }[]
  plugins: Plugin[]
  proposals: Proposal[]
  audit: Audit[]
}

const empty: Snapshot = { checkedAt: '', policy: null, slots: [], plugins: [], proposals: [], audit: [] }
const { data, refresh, status } = await useFetch<Snapshot>('/api/admin/plugins', { default: () => empty })

const ICONS: Record<string, unknown> = { radar: Radar, bot: Bot, coins: Coins, puzzle: Puzzle }
const SLOT_ICONS: Record<string, unknown> = {
  'menu-page': PanelLeft,
  'dashboard-card': LayoutGrid,
  'row-action': Rows3,
  'batch-action': ListChecks,
  schedule: CalendarClock,
}
const CONN_META: Record<Connection, { label: string; cls: string; icon: unknown }> = {
  connected: { label: '已连接', cls: 'is-ok', icon: CircleCheck },
  degraded: { label: '降级', cls: 'is-warn', icon: CircleAlert },
  disconnected: { label: '未连接', cls: 'is-error', icon: CircleSlash },
  'not-applicable': { label: '不适用', cls: 'is-na', icon: CircleSlash },
  disabled: { label: '已停用', cls: 'is-off', icon: CircleSlash },
}
const SLOT_LABEL: Record<string, string> = {
  'menu-page': '菜单页',
  'dashboard-card': '看板卡',
  'row-action': '行操作',
  'batch-action': '批量动作',
  schedule: '定时任务',
}

const expandedId = ref('')
const busyId = ref('')
const batchBusy = ref(false)
const drafts = reactive<Record<string, Record<string, string | number | boolean>>>({})

function syncDrafts(snap: Snapshot) {
  for (const p of snap.plugins) drafts[p.id] = { ...p.config }
}
syncDrafts(data.value ?? empty)

async function reload() {
  await refresh()
  syncDrafts(data.value ?? empty)
}

const pendingProposals = computed(() => (data.value?.proposals ?? []).filter((p) => p.status === 'pending'))
const summaryCards = computed(() => {
  const plugins = data.value?.plugins ?? []
  return [
    { label: '已启用', value: `${plugins.filter((p) => p.enabled).length} / ${plugins.length}` },
    { label: '已连接', value: String(plugins.filter((p) => p.connection === 'connected').length) },
    { label: '未连接 / 不适用', value: String(plugins.filter((p) => ['disconnected', 'not-applicable'].includes(p.connection)).length) },
    { label: '待确认提议', value: String(pendingProposals.value.length) },
  ]
})

async function toggle(p: Plugin, enabled: boolean) {
  busyId.value = p.id
  try {
    await $fetch(`/api/admin/plugins/${p.id}`, { method: 'PATCH', body: { enabled } })
    await reload()
    toast.success(enabled ? `「${p.name}」已启用` : `「${p.name}」已停用`, { description: '低风险宿主写，已审计' })
  } catch (e) {
    toast.error('切换失败', { description: errText(e) })
  } finally {
    busyId.value = ''
  }
}

async function saveConfig(p: Plugin) {
  busyId.value = p.id
  try {
    await $fetch(`/api/admin/plugins/${p.id}`, { method: 'PATCH', body: { config: drafts[p.id] ?? {} } })
    await reload()
    toast.success(`「${p.name}」配置已保存`, { description: '密钥不经插件，配置中不保存任何密钥' })
  } catch (e) {
    toast.error('保存失败', { description: errText(e) })
  } finally {
    busyId.value = ''
  }
}

async function runCheck(p: Plugin) {
  busyId.value = p.id
  try {
    const r = await $fetch<{ connection: Connection; summary: string; proposalId: number | null }>(`/api/admin/plugins/${p.id}/run`, { method: 'POST' })
    await reload()
    if (r.proposalId) toast.warning('已生成待确认提议', { description: r.summary })
    else if (r.connection === 'connected') toast.success(`「${p.name}」检测完成`, { description: r.summary })
    else toast.info(`「${p.name}」${CONN_META[r.connection].label}`, { description: r.summary })
  } catch (e) {
    toast.error('检测失败', { description: errText(e) })
  } finally {
    busyId.value = ''
  }
}

async function runAction(p: Plugin, action: PluginAction) {
  busyId.value = p.id
  try {
    const r = await $fetch<{ executed: boolean; message: string; proposalId: number | null }>(`/api/admin/plugins/${p.id}/actions`, {
      method: 'POST',
      body: { action: action.id },
    })
    await reload()
    if (r.executed) toast.success(`「${action.label}」已由宿主执行`, { description: `${r.message}（低风险直写，已审计）` })
    else toast.warning(`「${action.label}」未执行`, { description: r.message })
  } catch (e) {
    toast.error('动作失败', { description: errText(e) })
  } finally {
    busyId.value = ''
  }
}

/** 批量动作扩展点：对全部已启用插件逐个跑只读检测，结果逐条审计 */
async function batchCheck() {
  const targets = (data.value?.plugins ?? []).filter((p) => p.enabled)
  if (!targets.length) return toast.info('没有已启用的插件')
  batchBusy.value = true
  let proposals = 0
  try {
    for (const p of targets) {
      const r = await $fetch<{ proposalId: number | null }>(`/api/admin/plugins/${p.id}/run`, { method: 'POST' })
      if (r.proposalId) proposals++
    }
    await reload()
    toast.success(`批量检测完成（${targets.length} 个）`, { description: proposals ? `其中 ${proposals} 个生成了待确认提议` : '无新增提议' })
  } catch (e) {
    toast.error('批量检测中断', { description: errText(e) })
    await reload()
  } finally {
    batchBusy.value = false
  }
}

async function decide(proposal: Proposal, decision: 'confirmed' | 'rejected') {
  busyId.value = `proposal-${proposal.id}`
  try {
    const r = await $fetch<{ executionNote: string }>(`/api/admin/plugins/proposals/${proposal.id}/decide`, {
      method: 'POST',
      body: { decision },
    })
    await reload()
    toast.success(decision === 'confirmed' ? '提议已确认' : '提议已驳回', { description: r.executionNote })
  } catch (e) {
    toast.error('处理失败', { description: errText(e) })
  } finally {
    busyId.value = ''
  }
}

async function uninstall(p: Plugin) {
  busyId.value = p.id
  try {
    await $fetch(`/api/admin/plugins/${p.id}`, { method: 'DELETE' })
    expandedId.value = ''
    await reload()
    toast.success(`「${p.name}」已卸载`, { description: 'manifest 登记与状态已删除，审计保留' })
  } catch (e) {
    toast.error('卸载失败', { description: errText(e) })
  } finally {
    busyId.value = ''
  }
}

/* GitHub 安装：先预览（权限 + 哈希）再确认安装，只登记 manifest */
const gh = reactive({ repo: '', ref: 'main', path: 'manifest.json' })
const ghBusy = ref('')
const ghPreview = ref<any>(null)

async function previewGithub() {
  ghBusy.value = 'preview'
  ghPreview.value = null
  try {
    ghPreview.value = await $fetch('/api/admin/plugins/github/preview', { method: 'POST', body: { ...gh } })
    toast.success('预览完成，尚未安装', { description: '核对权限、扩展点与哈希后确认安装' })
  } catch (e) {
    toast.error('预览失败', { description: errText(e) })
  } finally {
    ghBusy.value = ''
  }
}

async function installGithub() {
  if (!ghPreview.value) return
  ghBusy.value = 'install'
  try {
    const r = await $fetch<{ id: string; version: string; updated: boolean }>('/api/admin/plugins/github/install', {
      method: 'POST',
      body: { ...gh, expectedSha256: ghPreview.value.sha256 },
    })
    ghPreview.value = null
    await reload()
    toast.success(r.updated ? `「${r.id}」已更新到 ${r.version}` : `「${r.id}」${r.version} 已安装`, {
      description: '只登记 manifest，不执行插件代码；装后默认关闭',
    })
  } catch (e) {
    toast.error('安装失败', { description: errText(e) })
  } finally {
    ghBusy.value = ''
  }
}

function fmtTime(iso: string | null) {
  if (!iso) return '—'
  const d = new Date(iso.includes('T') ? iso : `${iso.replace(' ', 'T')}Z`)
  if (Number.isNaN(d.getTime())) return iso
  const p = (n: number) => String(n).padStart(2, '0')
  return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

useHead({ title: '后台 · 插件' })
</script>

<template>
  <div class="plg">
    <header class="plg-head">
      <div>
        <p class="plg-label"><Puzzle class="inline size-3.5" /> ADMIN PLUGINS</p>
        <h1 class="plg-title">插件</h1>
        <p class="plg-lead">
          给官网管理端加辅助能力的插件生态，不是去管用户端插件。只认自家提供（George / 元弈）：
          内置清单 + 通过 GitHub 安装自家仓库的 manifest。只读默认，低风险动作宿主直写并审计，
          高风险动作提议确认；密钥不经插件，安装不执行插件代码。
        </p>
      </div>
      <Button variant="outline" size="sm" :disabled="batchBusy || status === 'pending'" @click="batchCheck">
        <Loader2 v-if="batchBusy" class="animate-spin" />
        <ListChecks v-else />
        批量检测
      </Button>
    </header>

    <!-- 看板卡扩展点 -->
    <section class="plg-cards" aria-label="插件看板">
      <div v-for="card in summaryCards" :key="card.label" class="plg-card">
        <span class="plg-card__label">{{ card.label }}</span>
        <strong class="plg-card__value">{{ card.value }}</strong>
      </div>
    </section>

    <!-- 扩展点五种 -->
    <section class="plg-slots" aria-label="扩展点">
      <div v-for="slot in data?.slots ?? []" :key="slot.id" class="plg-slot">
        <component :is="SLOT_ICONS[slot.id] ?? Puzzle" class="size-4" />
        <div>
          <strong>{{ slot.label }}</strong>
          <span>{{ slot.description }}</span>
        </div>
      </div>
    </section>

    <p v-if="status === 'pending' && !data?.plugins.length" class="plg-empty">
      <Loader2 class="size-4 animate-spin" /> 正在检测插件连接状态…
    </p>

    <!-- 统一列表：一行一个插件 -->
    <ol v-else class="plg-list">
      <li v-for="p in data?.plugins ?? []" :key="p.id" class="plg-row" :class="{ 'is-off': !p.enabled }">
        <div class="plg-row__main">
          <span class="plg-icon"><component :is="ICONS[p.icon] ?? Puzzle" class="size-5" /></span>
          <div class="plg-id">
            <div class="plg-id__top">
              <strong>{{ p.name }}</strong>
              <code>v{{ p.version }}</code>
              <Badge variant="outline" class="plg-src">{{ p.source === 'github' ? `GitHub · ${p.repo}` : '内置 · 自家提供' }}</Badge>
            </div>
            <p class="plg-desc">{{ p.description }}</p>
            <p class="plg-conn" :class="CONN_META[p.connection].cls">
              <component :is="CONN_META[p.connection].icon" class="size-3.5" />
              {{ p.connectionSummary }}
            </p>
          </div>
          <Badge variant="outline" class="plg-badge" :class="CONN_META[p.connection].cls">
            {{ CONN_META[p.connection].label }}
          </Badge>
          <label class="plg-switch">
            <span>{{ p.enabled ? '启用' : '停用' }}</span>
            <Switch
              :model-value="p.enabled"
              :disabled="busyId === p.id"
              :aria-label="`${p.enabled ? '停用' : '启用'} ${p.name}`"
              @update:model-value="toggle(p, $event)"
            />
          </label>
          <div class="plg-row__actions">
            <Button variant="outline" size="sm" :disabled="!p.enabled || busyId === p.id" @click="runCheck(p)">
              <Loader2 v-if="busyId === p.id" class="animate-spin" />
              <Play v-else />
              检测
            </Button>
            <Button variant="ghost" size="sm" @click="expandedId = expandedId === p.id ? '' : p.id">
              <Settings2 />
              配置
            </Button>
          </div>
        </div>

        <div v-if="expandedId === p.id" class="plg-panel">
          <div class="plg-panel__grid">
            <section>
              <h3>manifest</h3>
              <dl class="plg-meta">
                <div><dt>surface / hosts</dt><dd>{{ p.surface }} / {{ p.hosts.join('、') }}</dd></div>
                <div><dt>writeMode</dt><dd>{{ p.writeMode }}（插件永不直写）</dd></div>
                <div><dt>提供方</dt><dd>{{ p.provider }}</dd></div>
                <div><dt>权限</dt><dd>{{ p.permissions.join('、') || '无' }}</dd></div>
                <div><dt>扩展点</dt><dd>{{ p.slots.map((s) => SLOT_LABEL[s] ?? s).join('、') }}</dd></div>
                <div><dt>manifest 哈希</dt><dd><code>{{ p.sha256.slice(0, 16) }}…</code></dd></div>
                <div v-if="p.source_url"><dt>来源</dt><dd class="plg-break">{{ p.repo }}@{{ p.ref }} · {{ p.path }}</dd></div>
                <div><dt>上次检测</dt><dd>{{ fmtTime(p.lastRunAt) }}{{ p.lastSummary ? ` · ${p.lastSummary}` : '' }}</dd></div>
              </dl>

              <h3>动作（低风险直写审计 / 高风险提议确认）</h3>
              <div class="plg-actions">
                <Button
                  v-for="action in p.actions"
                  :key="action.id"
                  variant="outline"
                  size="sm"
                  :disabled="!p.enabled || busyId === p.id"
                  :title="action.description"
                  @click="runAction(p, action)"
                >
                  <ShieldCheck v-if="action.risk === 'high'" />
                  <Play v-else />
                  {{ action.label }}
                  <span class="plg-risk" :class="action.risk">{{ action.risk === 'low' ? '低风险' : '高风险·提议' }}</span>
                </Button>
                <span v-if="!p.actions.length" class="plg-muted">该插件未声明动作。</span>
              </div>
              <p v-if="p.id === 'ops-inspection'" class="plg-muted">
                定时任务扩展点：巡检已注册到<NuxtLink to="/admin/tasks">定时任务</NuxtLink>（默认关闭，管理员开启后定时跑；官网未初始化时自动跳过）。
              </p>
              <Button v-if="p.source === 'github'" variant="ghost" size="sm" class="plg-danger" :disabled="busyId === p.id" @click="uninstall(p)">
                <Trash2 /> 卸载此插件
              </Button>
            </section>

            <section>
              <h3>配置</h3>
              <div v-for="s in p.settings" :key="s.key" class="plg-field">
                <Label :for="`${p.id}-${s.key}`">{{ s.label }}</Label>
                <label v-if="s.type === 'boolean'" class="plg-switch plg-switch--field">
                  <Switch :id="`${p.id}-${s.key}`" :model-value="drafts[p.id]?.[s.key] === true" @update:model-value="drafts[p.id][s.key] = $event" />
                  <span>{{ drafts[p.id]?.[s.key] ? '开' : '关' }}</span>
                </label>
                <Input
                  v-else
                  :id="`${p.id}-${s.key}`"
                  v-model="drafts[p.id][s.key]"
                  :type="s.type === 'number' ? 'number' : 'text'"
                  :min="s.min"
                  :max="s.max"
                  spellcheck="false"
                  autocomplete="off"
                />
                <p v-if="s.help" class="plg-muted">{{ s.help }}</p>
              </div>
              <p v-if="!p.settings.length" class="plg-muted">该插件没有可配置项。</p>
              <Button size="sm" :disabled="busyId === p.id" @click="saveConfig(p)">保存配置</Button>
            </section>
          </div>

          <!-- 运维巡检明细：端口同步 + 探活 -->
          <div v-if="p.id === 'ops-inspection' && p.checkDetail?.ports" class="plg-ports">
            <h3>端口同步与探活（只读）</h3>
            <table>
              <thead><tr><th>任务</th><th>端口</th><th>服务</th><th>登记同步</th><th>监听</th></tr></thead>
              <tbody>
                <tr v-for="port in p.checkDetail.ports" :key="port.id">
                  <td><code>{{ port.id }}</code></td>
                  <td>{{ port.port }}</td>
                  <td>{{ port.title }}{{ port.external ? '（外部登记）' : '' }}</td>
                  <td :class="port.inSync ? 'is-ok' : 'is-error'">{{ port.inSync ? '同步' : '不一致' }}</td>
                  <td :class="port.listening ? 'is-ok' : 'is-na'">{{ port.listening ? `监听中 · HTTP ${port.httpStatus} · ${port.ms}ms` : '未监听' }}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p v-if="p.id === 'anomaly-review' && p.checkDetail?.endpoint" class="plg-muted">
            探测端点：<code>{{ p.checkDetail.endpoint }}</code>（不带鉴权头、不发送审计数据；未连接即明示未连接）。
          </p>
          <p v-if="p.id === 'points-anomaly'" class="plg-muted">
            已核对本站数据库表 {{ p.checkDetail?.checkedTableCount ?? '—' }} 张，账本类表 {{ (p.checkDetail?.ledgerTables ?? []).length }} 张。
            官网无积分账本，此插件不适用；积分异常应在元弈梦媒后台处理。
          </p>
        </div>
      </li>
    </ol>

    <!-- GitHub 安装 -->
    <section class="plg-box">
      <h2><Download class="inline size-4" /> 通过 GitHub 安装（自家仓库）</h2>
      <p class="plg-muted">
        只允许自家账号（{{ (data?.policy?.githubOwnerAllowlist ?? []).join('、') }}）的仓库。
        先预览 manifest 的权限、扩展点与哈希，确认后再安装；安装只登记 manifest 做声明式接入，
        不下载、不执行插件代码，装后默认关闭。没有宿主执行器的插件只展示清单与状态。
      </p>
      <div class="plg-gh">
        <div class="plg-field">
          <Label for="gh-repo">仓库 owner/repo</Label>
          <Input id="gh-repo" v-model="gh.repo" placeholder="Daniel365/仓库名" spellcheck="false" autocomplete="off" />
        </div>
        <div class="plg-field">
          <Label for="gh-ref">分支 / 标签</Label>
          <Input id="gh-ref" v-model="gh.ref" spellcheck="false" autocomplete="off" />
        </div>
        <div class="plg-field">
          <Label for="gh-path">manifest 路径</Label>
          <Input id="gh-path" v-model="gh.path" spellcheck="false" autocomplete="off" />
        </div>
        <Button variant="outline" :disabled="!gh.repo.trim() || ghBusy !== ''" @click="previewGithub">
          <Loader2 v-if="ghBusy === 'preview'" class="animate-spin" />
          预览
        </Button>
      </div>
      <div v-if="ghPreview" class="plg-preview">
        <p>
          <strong>{{ ghPreview.manifest.name }}</strong> v{{ ghPreview.manifest.version }} · {{ ghPreview.manifest.provider }}
          · {{ ghPreview.repo }}@{{ ghPreview.ref }} · {{ ghPreview.path }}
        </p>
        <p class="plg-muted">{{ ghPreview.manifest.description }}</p>
        <dl class="plg-meta">
          <div><dt>权限</dt><dd>{{ ghPreview.manifest.permissions.join('、') || '无' }}</dd></div>
          <div><dt>扩展点</dt><dd>{{ ghPreview.manifest.slots.map((s) => SLOT_LABEL[s] ?? s).join('、') }}</dd></div>
          <div><dt>writeMode</dt><dd>{{ ghPreview.manifest.writeMode }}</dd></div>
          <div><dt>哈希 sha256</dt><dd><code class="plg-break">{{ ghPreview.sha256 }}</code></dd></div>
        </dl>
        <Button :disabled="ghBusy !== ''" @click="installGithub">
          <Loader2 v-if="ghBusy === 'install'" class="animate-spin" />
          确认安装（只登记 manifest）
        </Button>
      </div>
    </section>

    <!-- 提议确认 -->
    <section class="plg-box">
      <h2><ShieldCheck class="inline size-4" /> 写提议（高风险确认）</h2>
      <p v-if="!data?.proposals.length" class="plg-muted">暂无提议。高风险动作与巡检发现的登记不一致会出现在这里，插件不能直接执行。</p>
      <ol v-else class="plg-proposals">
        <li v-for="proposal in data.proposals" :key="proposal.id">
          <div class="plg-proposal__top">
            <strong>{{ proposal.title }}</strong>
            <Badge variant="outline" :class="proposal.status === 'pending' ? 'is-warn' : proposal.status === 'confirmed' ? 'is-ok' : 'is-off'">
              {{ proposal.status === 'pending' ? '待确认' : proposal.status === 'confirmed' ? '已确认' : '已驳回' }}
            </Badge>
          </div>
          <p class="plg-muted">
            {{ proposal.pluginId }} · {{ proposal.action }} · {{ fmtTime(proposal.created_at) }} · 由 {{ proposal.createdBy }} 生成
            <template v-if="proposal.decidedBy"> · {{ proposal.decidedBy }} 于 {{ fmtTime(proposal.decidedAt) }} 处理</template>
          </p>
          <p v-if="proposal.executionNote" class="plg-muted">{{ proposal.executionNote }}</p>
          <div v-if="proposal.status === 'pending'" class="plg-actions">
            <Button size="sm" :disabled="busyId === `proposal-${proposal.id}`" @click="decide(proposal, 'confirmed')">确认</Button>
            <Button variant="outline" size="sm" :disabled="busyId === `proposal-${proposal.id}`" @click="decide(proposal, 'rejected')">驳回</Button>
          </div>
        </li>
      </ol>
    </section>

    <!-- 审计 -->
    <section class="plg-box">
      <h2>最近审计</h2>
      <p v-if="!data?.audit.length" class="plg-muted">暂无审计记录。开关、配置、低风险执行、提议与安装都会留痕。</p>
      <ol v-else class="plg-audit">
        <li v-for="a in data.audit" :key="a.id">
          <code>{{ fmtTime(a.created_at) }}</code>
          <span>{{ a.pluginId || '—' }}</span>
          <strong>{{ a.event }}</strong>
          <span class="plg-muted">{{ a.actor }}</span>
        </li>
      </ol>
    </section>

    <p class="plg-foot">
      安全口径：{{ data?.policy?.trustedOnly }} {{ data?.policy?.writeMode }} {{ data?.policy?.secretPolicy }} {{ data?.policy?.codePolicy }}
    </p>
  </div>
</template>

<style scoped>
.plg { display: flex; flex-direction: column; gap: 20px; font-size: 14px; }
.plg-head { display: flex; align-items: flex-end; justify-content: space-between; gap: 24px; flex-wrap: wrap; padding-bottom: 20px; border-bottom: 1px solid var(--adm-line4, #1e252f); }
.plg-label { font-family: var(--font-mono); font-size: 10px; letter-spacing: 0.16em; color: var(--adm-accent, #ff4d2e); }
.plg-title { margin: 8px 0 0; font-family: var(--font-display); font-size: 28px; font-weight: 600; letter-spacing: -0.02em; color: var(--adm-ink, #ebf0f5); }
.plg-lead { margin: 6px 0 0; max-width: 72ch; font-size: 13px; line-height: 1.7; color: var(--adm-ink-muted2, #8e99a8); }
.plg-cards { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; }
.plg-card { border: 1px solid var(--adm-line5, #232a35); border-radius: 12px; background: var(--adm-surface, #0d1015); padding: 14px 16px; display: flex; flex-direction: column; gap: 4px; }
.plg-card__label { font-size: 12px; color: var(--adm-ink-muted2, #8e99a8); }
.plg-card__value { font-size: 22px; font-weight: 600; color: var(--adm-ink, #ebf0f5); }
.plg-slots { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 12px; }
.plg-slot { display: flex; gap: 10px; border: 1px dashed var(--adm-line5, #232a35); border-radius: 12px; padding: 12px 14px; color: var(--adm-ink-muted2, #8e99a8); }
.plg-slot strong { display: block; font-size: 13px; color: var(--adm-ink, #ebf0f5); }
.plg-slot span { font-size: 12px; line-height: 1.6; }
.plg-empty { display: flex; align-items: center; gap: 8px; font-size: 13px; color: var(--adm-ink-muted2, #8e99a8); }
.plg-list { display: flex; flex-direction: column; gap: 12px; margin: 0; padding: 0; list-style: none; }
.plg-row { border: 1px solid var(--adm-line5, #232a35); border-radius: 14px; background: var(--adm-surface, #0d1015); padding: 16px 18px; }
.plg-row.is-off { opacity: 0.78; }
.plg-row__main { display: flex; align-items: flex-start; gap: 14px; flex-wrap: wrap; }
.plg-icon { display: grid; place-items: center; width: 40px; height: 40px; border-radius: 11px; background: var(--adm-mutedbg, #161c24); color: var(--adm-accent, #ff4d2e); flex-shrink: 0; }
.plg-id { flex: 1; min-width: 260px; }
.plg-id__top { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.plg-id__top strong { font-size: 15px; font-weight: 600; color: var(--adm-ink, #ebf0f5); }
.plg-id__top code, .plg-meta code, .plg-ports code, .plg-audit code { font-family: var(--font-mono); font-size: 11px; color: var(--adm-ink-dim3, #67717f); }
.plg-src { font-size: 11px; }
.plg-desc { margin: 6px 0 0; font-size: 12.5px; line-height: 1.7; color: var(--adm-ink-muted2, #8e99a8); max-width: 78ch; }
.plg-conn { margin: 8px 0 0; display: flex; align-items: center; gap: 6px; font-size: 12.5px; line-height: 1.6; }
.plg-badge { font-size: 11px; padding: 2px 8px; }
.is-ok { color: var(--adm-ok, #4ade80) !important; }
.is-warn { color: var(--adm-warn, #fbbf24) !important; }
.is-error { color: var(--adm-accent-soft-ink, #ff8a76) !important; }
.is-na, .is-off { color: var(--adm-ink-dim3, #67717f) !important; }
.plg-switch { display: inline-flex; align-items: center; gap: 8px; font-size: 12px; color: var(--adm-ink-muted2, #8e99a8); cursor: pointer; }
.plg-row__actions { display: flex; gap: 8px; margin-left: auto; }
.plg-panel { margin-top: 16px; padding-top: 16px; border-top: 1px dashed var(--adm-line4, #1e252f); display: flex; flex-direction: column; gap: 16px; }
.plg-panel__grid { display: grid; grid-template-columns: minmax(0, 1.2fr) minmax(0, 0.8fr); gap: 24px; }
.plg-panel h3, .plg-box h2 { margin: 0 0 10px; font-size: 14px; font-weight: 600; color: var(--adm-ink, #ebf0f5); }
.plg-panel h3:not(:first-child) { margin-top: 18px; }
.plg-meta { display: flex; flex-direction: column; gap: 6px; margin: 0; }
.plg-meta > div { display: grid; grid-template-columns: 120px minmax(0, 1fr); gap: 12px; font-size: 12.5px; }
.plg-meta dt { color: var(--adm-ink-dim3, #67717f); }
.plg-meta dd { margin: 0; color: var(--adm-ink-muted, #a3adbb); overflow-wrap: anywhere; }
.plg-break { overflow-wrap: anywhere; }
.plg-actions { display: flex; gap: 8px; flex-wrap: wrap; }
.plg-risk { font-size: 11px; opacity: 0.75; }
.plg-risk.high { color: var(--adm-warn, #fbbf24); }
.plg-muted { font-size: 12.5px; line-height: 1.7; color: var(--adm-ink-muted2, #8e99a8); }
.plg-muted a { color: var(--adm-accent-soft-ink, #ff8a76); }
.plg-danger { margin-top: 12px; color: var(--adm-accent-soft-ink, #ff8a76); }
.plg-field { display: flex; flex-direction: column; gap: 6px; margin-bottom: 12px; }
.plg-switch--field { align-self: flex-start; }
.plg-ports table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
.plg-ports th, .plg-ports td { text-align: left; padding: 7px 10px; border-bottom: 1px solid var(--adm-line4, #1e252f); color: var(--adm-ink-muted, #a3adbb); }
.plg-ports th { font-family: var(--font-mono); font-size: 10px; letter-spacing: 0.1em; text-transform: uppercase; color: var(--adm-ink-dim3, #67717f); }
.plg-box { border: 1px solid var(--adm-line5, #232a35); border-radius: 14px; background: var(--adm-surface, #0d1015); padding: 18px; }
.plg-gh { display: grid; grid-template-columns: minmax(0, 1.4fr) minmax(0, 0.7fr) minmax(0, 1fr) auto; gap: 12px; align-items: end; margin-top: 12px; }
.plg-gh .plg-field { margin-bottom: 0; }
.plg-preview { margin-top: 16px; padding-top: 16px; border-top: 1px dashed var(--adm-line4, #1e252f); display: flex; flex-direction: column; gap: 10px; align-items: flex-start; }
.plg-preview p { margin: 0; font-size: 13px; color: var(--adm-ink, #ebf0f5); }
.plg-proposals, .plg-audit { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 12px; }
.plg-proposals li { border-top: 1px dashed var(--adm-line4, #1e252f); padding-top: 12px; }
.plg-proposals li:first-child { border-top: 0; padding-top: 0; }
.plg-proposal__top { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.plg-proposal__top strong { font-size: 13.5px; color: var(--adm-ink, #ebf0f5); }
.plg-audit li { display: flex; gap: 12px; flex-wrap: wrap; font-size: 12.5px; color: var(--adm-ink-muted, #a3adbb); }
.plg-audit strong { color: var(--adm-ink, #ebf0f5); font-weight: 500; }
.plg-foot { font-size: 11.5px; line-height: 1.8; color: var(--adm-ink-dim4, #5c6572); }
@media (max-width: 1100px) {
  .plg-slots { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .plg-cards { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .plg-panel__grid, .plg-gh { grid-template-columns: minmax(0, 1fr); }
}
</style>
