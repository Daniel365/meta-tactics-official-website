<script setup lang="ts">
import { Bot, CircleAlert, CircleCheck, Play, Puzzle, ScanSearch } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { toast } from 'vue-sonner'
import { errText } from '~/composables/useAdmin'

definePageMeta({ layout: 'admin', middleware: 'admin' })

/**
 * 官网管理助手（P2）：只读巡检/研判，高风险只生成提议确认、永不预授权；
 * 插件工具 manifest 注册、默认关、启用需确认权限。
 */
const { data: ctx, refresh } = await useFetch<any>('/api/admin/assistant/context')
const goal = ref('')
const running = ref(false)
const lastRun = ref<any>(null)
const confirmation = ref<any>(null)
const manifestText = ref('{\n  "id": "content-watch",\n  "name": "内容观察",\n  "permissions": ["website.content:read"],\n  "risk": "read",\n  "costFen": 0,\n  "audit": true,\n  "handler": "website.content_health"\n}')

const aggregates = computed(() => ctx.value?.inspect?.aggregates ?? {})
const AGG_LABELS: Record<string, string> = {
  books: '书库', books_published: '已发布书', chapters: '章节', chapters_empty: '空章节',
  modules_live: '首页入口(上线)', modules_hidden: '入口(隐藏)',
  trends: '雷达条目', trends_hidden: '雷达(隐藏)',
  plugin_proposals_pending: '插件提议待确认', assistant_runs: '助手运行',
}

async function runGoal() {
  if (!goal.value.trim()) { toast.error('先写助手目标'); return }
  running.value = true
  try {
    const r = await $fetch<any>('/api/admin/assistant/runs', { method: 'POST', body: { goal: goal.value.trim() } })
    lastRun.value = r
    confirmation.value = r.confirmation ?? null
    toast.success(r.run?.status === 'awaiting_approval' ? '已生成高风险提议，等你确认' : '巡检完成')
    await refresh()
  } catch (e) { toast.error(errText(e)) } finally { running.value = false }
}

async function decide(approved: boolean) {
  if (!confirmation.value) return
  try {
    const r = await $fetch<any>(`/api/admin/assistant/confirmations/${confirmation.value.id}/decide`, {
      method: 'POST', body: { approved, version: confirmation.value.version },
    })
    toast.success(r.note)
    confirmation.value = null
    await refresh()
  } catch (e) { toast.error(errText(e)) }
}

async function registerTool() {
  try {
    const manifest = JSON.parse(manifestText.value)
    const r = await $fetch<any>('/api/admin/assistant/plugin-tools', { method: 'POST', body: { manifest } })
    toast.success(`插件工具 ${r.id} 已注册（默认关闭）`)
    await refresh()
  } catch (e) { toast.error(errText(e)) }
}

async function toggleTool(tool: any, enabled: boolean) {
  try {
    await $fetch(`/api/admin/assistant/plugin-tools/${tool.id}`, {
      method: 'PATCH', body: { enabled, confirmPermissions: enabled ? true : undefined },
    })
    toast.success(enabled ? `已启用 ${tool.name}（权限已确认）` : `已关闭 ${tool.name}`)
    await refresh()
  } catch (e) { toast.error(errText(e)) }
}

async function invokeTool(tool: any) {
  try {
    const r = await $fetch<any>(`/api/admin/assistant/plugin-tools/${tool.id}/invoke`, { method: 'POST', body: {} })
    toast.success(r.status === 'awaiting_confirmation' ? '已生成提议，等确认' : '插件工具调用完成')
    if (r.confirmation) confirmation.value = r.confirmation
  } catch (e) { toast.error(errText(e)) }
}
</script>

<template>
  <div class="grid gap-5">
    <section class="rounded-2xl border p-5">
      <div class="mb-1 flex flex-wrap items-center gap-2">
        <Bot class="size-5" />
        <h1 class="text-base font-semibold">管理助手</h1>
        <Badge variant="secondary">只读巡检/研判 · 高风险永不预授权</Badge>
      </div>
      <p class="mb-4 text-sm opacity-70">
        一句话巡检或研判；涉及删除、下线、批量修改等只生成提议，确认后由宿主页面执行，助手不直接写业务。
      </p>
      <div class="flex flex-col gap-2 sm:flex-row">
        <Input v-model="goal" class="min-w-0 flex-1" placeholder="例如：巡检内容状态 / 章节完整度 / 有什么异常" @keyup.enter="runGoal" />
        <Button :disabled="running" @click="runGoal"><Play class="size-4" />{{ running ? '运行中…' : '开始' }}</Button>
      </div>
      <div v-if="confirmation" class="mt-4 rounded-xl border border-amber-300 p-4 text-sm">
        <div class="mb-1 flex items-center gap-2 font-medium"><CircleAlert class="size-4" />{{ confirmation.title }}</div>
        <p class="mb-3 opacity-70">{{ confirmation.payload?.goal }}</p>
        <div class="flex gap-2">
          <Button size="sm" @click="decide(true)">批准提议</Button>
          <Button size="sm" variant="outline" @click="decide(false)">拒绝</Button>
        </div>
      </div>
      <pre v-if="lastRun?.results" class="mt-4 max-h-64 overflow-auto rounded-xl bg-black/5 p-3 text-xs dark:bg-white/5">{{ JSON.stringify(lastRun.results, null, 2) }}</pre>
    </section>

    <section class="rounded-2xl border p-5">
      <div class="mb-3 flex items-center gap-2">
        <ScanSearch class="size-5" /><h2 class="font-semibold">只读巡检聚合</h2>
        <Button size="sm" variant="ghost" class="ml-auto" @click="refresh()">刷新</Button>
      </div>
      <div class="grid grid-cols-2 gap-3 md:grid-cols-5">
        <div v-for="(label, key) in AGG_LABELS" :key="key" class="rounded-xl bg-black/5 p-3 dark:bg-white/5">
          <div class="text-lg font-semibold tabular-nums">{{ aggregates[key] ?? '—' }}</div>
          <div class="text-xs opacity-60">{{ label }}</div>
        </div>
      </div>
    </section>

    <section class="rounded-2xl border p-5">
      <div class="mb-1 flex items-center gap-2">
        <Puzzle class="size-5" /><h2 class="font-semibold">插件工具（开放注册）</h2>
      </div>
      <p class="mb-3 text-sm opacity-70">
        只收 manifest 声明（权限/风险/成本/审计），拒绝代码字段、不执行任意代码；默认关闭，启用即确认其声明权限，非只读调用只生成提议。
      </p>
      <div v-if="ctx?.plugin_tools?.length" class="mb-4 grid gap-2">
        <div v-for="t in ctx.plugin_tools" :key="t.id" class="flex flex-wrap items-center gap-2 rounded-xl border p-3 text-sm">
          <span class="font-medium">{{ t.name }}</span>
          <Badge variant="secondary">{{ t.risk }}</Badge>
          <span class="text-xs opacity-60">{{ t.permissions?.join(', ') }}</span>
          <span v-if="t.enabled" class="inline-flex items-center gap-1 text-xs text-emerald-600"><CircleCheck class="size-3.5" />已启用</span>
          <span v-else class="text-xs opacity-60">已关闭</span>
          <span class="ml-auto flex gap-2">
            <Button v-if="t.enabled" size="sm" variant="outline" @click="invokeTool(t)">调用</Button>
            <Button size="sm" variant="outline" @click="toggleTool(t, !t.enabled)">{{ t.enabled ? '关闭' : '确认权限并启用' }}</Button>
          </span>
        </div>
      </div>
      <p v-else class="mb-4 text-sm opacity-60">暂无插件工具，在下方粘贴 manifest 注册。</p>
      <textarea v-model="manifestText" rows="9" class="w-full rounded-xl border bg-transparent p-3 font-mono text-xs" />
      <Button class="mt-2" @click="registerTool">注册插件工具（默认关闭）</Button>
    </section>
  </div>
</template>
