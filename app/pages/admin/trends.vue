<script setup lang="ts">
import { Loader2, Radar, RefreshCw, Sparkles, Eye, EyeOff, ExternalLink } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Switch } from '@/components/ui/switch'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow, TableEmpty } from '@/components/ui/table'
import { toast } from 'vue-sonner'
import { errText } from '~/composables/useAdmin'

definePageMeta({ layout: 'admin', middleware: 'admin' })

type Row = {
  id: number; kind: string; source: string; title: string; summary: string; url: string
  score: number; comments: number; published_at: string; collected_at: string; hidden: number
}
type Meta = { query: string; collected_at: string; status: Record<string, string> } | null

const { data, refresh, status } = await useFetch<{ items: Row[]; meta: Meta; installed: boolean; digest: any }>('/api/admin/trends', {
  default: () => ({ items: [], meta: null, installed: false, digest: null }),
})
const query = ref(data.value?.meta?.query ?? 'AI agent')
const refreshing = ref(false)
const aihotBusy = ref(false)
const { data: aihot, refresh: refreshAihot } = await useFetch<{
  snapshot: {
    fetched_at: string; window: string; mode: string
    items: { title: string }[]; hot: { title: string }[]; errors: Record<string, string>
  } | null
  skill: boolean
}>('/api/admin/aihot', { default: () => ({ snapshot: null, skill: false }) })

async function refreshAihotNow() {
  if (aihotBusy.value) return
  aihotBusy.value = true
  try {
    const r = await $fetch<{ items: any[]; hot: any[]; errors: Record<string, string> }>('/api/admin/aihot/refresh', {
      method: 'POST',
      body: { window: '7d', mode: 'selected' },
    })
    await refreshAihot()
    const bad = Object.keys(r.errors ?? {})
    toast.success(`AIHOT 已更新 · ${r.hot.length} 热点 / ${r.items.length} 精选`, {
      description: bad.length ? `部分端点失败：${bad.join(' / ')}` : '首页「最近在发生什么」已同步',
    })
  } catch (e) {
    toast.error('AIHOT 刷新失败', { description: errText(e) })
  } finally {
    aihotBusy.value = false
  }
}
const deepTopic = ref('AI agents')
const deepBusy = ref(false)
const deep: { items: any[]; status: Record<string, string>; generated_at?: string } | null = ref(null) as any

async function refreshNow() {
  if (refreshing.value) return
  refreshing.value = true
  try {
    const r = await $fetch<{ count: number; meta: Meta }>('/api/admin/trends/refresh', { method: 'POST', body: { query: query.value } })
    await refresh()
    const ok = Object.values(r.meta?.status ?? {}).filter((v) => v === 'ok').length
    toast.success(`已抓 ${r.count} 条`, { description: `可用源 ${ok}/${Object.keys(r.meta?.status ?? {}).length}` })
  } catch (e) {
    toast.error('抓取失败', { description: errText(e) })
  } finally {
    refreshing.value = false
  }
}

async function runDeep() {
  if (deepBusy.value) return
  deepBusy.value = true
  deep.value = null
  try {
    const r = await $fetch<any>('/api/admin/trends/last30days', { method: 'POST', body: { topic: deepTopic.value } })
    if (!r.installed) {
      toast.info('本机没装 last30days-skill', { description: '放进 .tools/last30days-skill 后重启即可' })
      return
    }
    deep.value = r
    await refresh()
    toast.success(`深研完成 · ${r.items.length} 条`, {
      description: r.digest?.clusters?.length ? `首页简报已更新（${r.digest.clusters.length} 个焦点）` : '首页简报为空，换个主题词再试',
    })
  } catch (e) {
    toast.error('深研失败', { description: errText(e) })
  } finally {
    deepBusy.value = false
  }
}

async function setHidden(row: Row, show: boolean) {
  try {
    await $fetch(`/api/admin/trends/${row.id}`, { method: 'PATCH', body: { hidden: !show } })
    row.hidden = show ? 0 : 1
    toast.success(show ? '已放回首页' : '已从首页隐藏')
  } catch (e) {
    toast.error('操作失败', { description: errText(e) })
  }
}

const STATUS_CLS: Record<string, string> = {
  ok: 'is-live', 'no-results': 'is-soon', unreachable: 'is-hidden', timeout: 'is-hidden', error: 'is-hidden',
}
function ago(iso: string) {
  if (!iso) return '—'
  const d = Math.floor((Date.now() - Date.parse(iso)) / 86400000)
  return Number.isFinite(d) ? (d <= 0 ? '今天' : `${d} 天前`) : '—'
}

useHead({ title: '后台 · 内容源' })
</script>

<template>
  <div class="rd2">
    <!-- AIHOT：首页「最近在发生什么」的唯一数据源 -->
    <section class="rd2-card rd2-aihot">
      <div class="rd2-aihot__main">
        <p class="rd2-label">AIHOT</p>
        <h2 class="rd2-h2">首页内容源</h2>
        <p class="rd2-lead">
          <template v-if="aihot?.snapshot">
            {{ aihot.snapshot.hot.length }} 个热点 · {{ aihot.snapshot.items.length }} 条精选 ·
            {{ aihot.snapshot.window }} / {{ aihot.snapshot.mode === 'selected' ? '精选' : '全部' }} ·
            {{ aihot.snapshot.fetched_at ? new Date(aihot.snapshot.fetched_at).toLocaleString('zh-CN') : '—' }}
          </template>
          <template v-else>还没拉过。点右边刷新，首页立刻就有内容。</template>
        </p>
        <p v-if="aihot?.snapshot?.errors && Object.keys(aihot.snapshot.errors).length" class="rd2-lead rd2-warn">
          上次部分失败：{{ Object.keys(aihot.snapshot.errors).join(' / ') }}
        </p>
      </div>
      <div class="rd2-actions">
        <Button :disabled="aihotBusy" @click="refreshAihotNow">
          <Loader2 v-if="aihotBusy" class="animate-spin" />
          <RefreshCw v-else />
          {{ aihotBusy ? '拉取中…' : '刷新 AIHOT' }}
        </Button>
        <a class="rd2-aihot__link" href="https://aihot.news/" target="_blank" rel="noopener noreferrer">
          打开 aihot.news <ExternalLink class="inline size-3" />
        </a>
      </div>
    </section>

    <header class="rd2-head">
      <div>
        <p class="rd2-label">SOURCES / 英文雷达</p>
        <h1 class="rd2-title">社区信号</h1>
        <p class="rd2-lead">Hacker News · GitHub · Reddit（英文源，不上首页，只给深研当素材）。失败源不等于「没人讨论」。</p>
      </div>
      <div class="rd2-actions">
        <div class="rd2-field">
          <Label for="rq">主题词</Label>
          <Input id="rq" v-model="query" maxlength="60" placeholder="AI agent" @keydown.enter.prevent="refreshNow" />
        </div>
        <Button :disabled="refreshing" @click="refreshNow">
          <Loader2 v-if="refreshing" class="animate-spin" />
          <RefreshCw v-else />
          {{ refreshing ? '抓取中…' : '立即抓取' }}
        </Button>
      </div>
    </header>

    <div v-if="data?.meta" class="rd2-strip">
      <span class="rd2-strip__q">「{{ data.meta.query }}」</span>
      <span>上次抓取 {{ new Date(data.meta.collected_at).toLocaleString('zh-CN') }}</span>
      <span class="rd2-srcs">
        <Badge v-for="(v, k) in data.meta.status" :key="k" variant="outline" :class="STATUS_CLS[v] ?? 'is-soon'">
          {{ k }} · {{ v }}
        </Badge>
      </span>
    </div>

    <section class="rd2-card">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead class="w-[70px]">源</TableHead>
            <TableHead>标题</TableHead>
            <TableHead class="w-[90px]">热度</TableHead>
            <TableHead class="w-[90px]">评论</TableHead>
            <TableHead class="w-[100px]">发布</TableHead>
            <TableHead class="w-[110px]">首页</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow v-for="row in data?.items ?? []" :key="row.id" :class="{ 'is-hidden-row': row.hidden }">
            <TableCell><Badge variant="outline">{{ row.source }}</Badge></TableCell>
            <TableCell class="max-w-[520px] whitespace-normal">
              <a :href="row.url" target="_blank" rel="noopener noreferrer" class="rd2-link">
                {{ row.title }}
                <ExternalLink class="inline size-3" />
              </a>
              <p class="rd2-sum">{{ row.summary }}</p>
            </TableCell>
            <TableCell class="font-mono">{{ row.score }}</TableCell>
            <TableCell class="font-mono">{{ row.comments }}</TableCell>
            <TableCell class="text-muted-foreground">{{ ago(row.published_at) }}</TableCell>
            <TableCell>
              <div class="flex items-center gap-2">
                <Switch :model-value="!row.hidden" :aria-label="`显示 ${row.title}`" @update:model-value="setHidden(row, $event)" />
                <component :is="row.hidden ? EyeOff : Eye" class="size-3.5 text-muted-foreground" />
              </div>
            </TableCell>
          </TableRow>
          <TableEmpty v-if="status === 'pending'" :colspan="6">加载中…</TableEmpty>
          <TableEmpty v-else-if="!(data?.items ?? []).length" :colspan="6">
            还没有数据。填个主题词，点「立即抓取」。
          </TableEmpty>
        </TableBody>
      </Table>
    </section>

    <!-- last30days 深研 -->
    <section class="rd2-card rd2-deep">
      <header class="rd2-deep__head">
        <div>
          <p class="rd2-label"><Sparkles class="inline size-3.5" /> LAST30DAYS</p>
          <h2 class="rd2-h2">跨平台深研</h2>
          <p class="rd2-lead">
            {{ data?.installed ? '本机已装 last30days-skill，可以拉一份带引用的简报。' : '本机没装 last30days-skill；把仓库放到 .tools/last30days-skill 后重启。' }}
          </p>
        </div>
        <div class="rd2-actions">
          <Input v-model="deepTopic" maxlength="80" placeholder="AI agents" @keydown.enter.prevent="runDeep" />
          <Button variant="outline" :disabled="deepBusy || !data?.installed" @click="runDeep">
            <Loader2 v-if="deepBusy" class="animate-spin" />
            <Radar v-else />
            {{ deepBusy ? '跑着…' : '深研' }}
          </Button>
        </div>
      </header>
      <ol v-if="deep?.items?.length" class="rd2-deep__list">
        <li v-for="(d, i) in deep.items" :key="i">
          <Badge variant="outline">{{ d.source }}</Badge>
          <a :href="d.url" target="_blank" rel="noopener noreferrer">{{ d.title }}</a>
          <span class="rd2-deep__sum">{{ d.summary }}</span>
        </li>
      </ol>
    </section>
  </div>
</template>

<style scoped>
.rd2 { display: flex; flex-direction: column; gap: 22px; }
.rd2-head { display: flex; align-items: flex-end; justify-content: space-between; gap: 24px; flex-wrap: wrap; }
.rd2-label { margin: 0 0 8px; font: 500 10px/1 var(--font-mono); letter-spacing: 2px; color: var(--adm-accent, #ff4d2e); text-transform: uppercase; }
.rd2-title { margin: 0; font: 600 28px/1.15 var(--font-display); letter-spacing: -.02em; color: var(--adm-ink, #ebf0f5); }
.rd2-h2 { margin: 0; font: 600 18px/1.3 var(--font-display); color: var(--adm-ink, #ebf0f5); }
.rd2-lead { margin: 8px 0 0; max-width: 56ch; font-size: 13px; line-height: 1.65; color: var(--adm-ink-dim3, #67717f); }
.rd2-actions { display: flex; align-items: flex-end; gap: 10px; }
.rd2-field { display: flex; flex-direction: column; gap: 6px; min-width: 220px; }
.rd2-strip { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 16px; font-size: 12px; color: var(--adm-ink-dim3, #67717f); }
.rd2-strip__q { color: var(--adm-ink, #ebf0f5); font-weight: 500; }
.rd2-srcs { display: inline-flex; flex-wrap: wrap; gap: 6px; }
.rd2-card { border: 1px solid var(--adm-line5, #232a35); border-radius: 14px; background: var(--adm-surface, #0d1015); overflow: hidden; }
.rd2-link { color: var(--adm-ink, #ebf0f5); text-decoration: none; font-weight: 500; }
.rd2-link:hover { color: var(--adm-accent, #ff4d2e); }
.rd2-sum { margin: 4px 0 0; font-size: 12px; line-height: 1.5; color: var(--adm-ink-dim3, #67717f); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.is-hidden-row { opacity: .45; }
.rd2-deep { padding: 20px; }
.rd2-aihot { display: flex; align-items: center; justify-content: space-between; gap: 28px; flex-wrap: wrap; padding: 20px 22px; }
.rd2-aihot__main { min-width: 0; }
.rd2-aihot__link { font-size: 12px; color: var(--adm-ink-dim3, #67717f); text-decoration: none; }
.rd2-aihot__link:hover { color: var(--adm-accent, #ff4d2e); }
.rd2-warn { color: var(--adm-accent, #ff4d2e); }
.rd2-deep__head { display: flex; align-items: flex-end; justify-content: space-between; gap: 24px; flex-wrap: wrap; margin-bottom: 14px; }
.rd2-deep__list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 10px; }
.rd2-deep__list li { display: grid; grid-template-columns: auto minmax(0,1fr); gap: 4px 10px; padding-top: 10px; border-top: 1px solid var(--adm-line5, #232a35); }
.rd2-deep__list a { color: var(--adm-ink, #ebf0f5); text-decoration: none; font-size: 13px; }
.rd2-deep__sum { grid-column: 2; font-size: 12px; color: var(--adm-ink-dim3, #67717f); }
</style>
