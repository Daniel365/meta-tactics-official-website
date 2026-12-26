<script setup lang="ts">
import { Bot, CheckCircle2, CircleDashed, Loader2, Save } from 'lucide-vue-next'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { toast } from 'vue-sonner'
import { errText } from '~/composables/useAdmin'

definePageMeta({ layout: 'admin', middleware: 'admin' })
useHead({ title: '后台 · GEO 监测', meta: [{ name: 'robots', content: 'noindex,nofollow' }] })

const { data, refresh } = await useFetch<any>('/api/admin/seo/geo-checks', { default: () => ({ checks: [] }) })
const { data: health } = await useFetch<any>('/api/admin/seo/health', { default: () => ({}) })
const form = reactive({ question: '', ai_platform: '豆包', cited: false, cited_url: '', competitor_sources: '', gap_note: '' })
const presets = ['元弈是什么？', 'AI 内容创作系统有哪些？', '怎么做 AI 短视频选题和一稿多吃？', '元弈梦媒和同类 AI 创作工具有什么区别？']
const platforms = ['豆包', 'Kimi', 'DeepSeek', '元宝', 'ChatGPT 搜索', 'Perplexity', 'Google AI', 'Bing Copilot']
const busy = ref(false)
const form_error = ref('')

async function submit() {
  if (busy.value) return
  if (!form.question.trim()) { form_error.value = '问题不能为空'; return }
  busy.value = true
  form_error.value = ''
  try {
    await $fetch('/api/admin/seo/geo-checks', {
      method: 'POST',
      body: { ...form, question: form.question.trim(), cited: form.cited ? 1 : 0 },
    })
    form.question = ''
    form.cited = false
    form.cited_url = ''
    form.competitor_sources = ''
    form.gap_note = ''
    await refresh()
    toast.success('抽查已保存')
  } catch (e) {
    form_error.value = errText(e)
    toast.error('保存失败', { description: form_error.value })
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <AdminPage
    eyebrow="GEO / AI 引用"
    title="GEO 监测"
    lead="同一问题在同一平台至少重复测几次再看引用率，一次截图不算结论。正式域名上线后按 24 小时、7 天、14 天、28 天复测。"
  >
    <div class="wg-stats">
      <AdminStat label="抽查次数" :value="health.geo?.checks_total ?? 0" :hint="health.geo?.note || '记录 AI 搜索是否引用官网。'"><Bot /></AdminStat>
      <AdminStat label="已引用" :value="health.geo?.cited_total ?? 0" hint="引用到官网页面才计入。"><CheckCircle2 /></AdminStat>
      <AdminStat label="引用率" :value="health.geo?.citation_rate != null ? `${health.geo.citation_rate}%` : '—'" hint="样本太少时只看趋势，不下结论。"><CircleDashed /></AdminStat>
    </div>

    <AdminPanel title="记录一次 AI 引用抽查" description="点预设问题填入，也可以直接写自己的问题。">
      <div class="wg-presets">
        <Button v-for="question in presets" :key="question" type="button" variant="outline" size="sm" @click="form.question = question">
          {{ question }}
        </Button>
      </div>
      <form class="wg-form" @submit.prevent="submit">
        <div class="wg-field wg-field--wide">
          <Label for="geo-question">问题 *</Label>
          <Input id="geo-question" v-model="form.question" maxlength="300" placeholder="在 AI 搜索里问了什么" />
        </div>
        <div class="wg-field">
          <Label>AI 平台</Label>
          <Select v-model="form.ai_platform">
            <SelectTrigger aria-label="AI 平台"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem v-for="platform in platforms" :key="platform" :value="platform">{{ platform }}</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div class="wg-field wg-switch">
          <Label for="geo-cited">引用了官网</Label>
          <div class="wg-switch__row">
            <Switch id="geo-cited" v-model="form.cited" aria-label="引用了官网" />
            <span>{{ form.cited ? '已引用' : '未引用' }}</span>
          </div>
        </div>
        <div class="wg-field">
          <Label for="geo-cited-url">引用 URL</Label>
          <Input id="geo-cited-url" v-model="form.cited_url" maxlength="500" placeholder="引用到的官网页面地址" />
        </div>
        <div class="wg-field">
          <Label for="geo-competitors">竞品来源</Label>
          <Input id="geo-competitors" v-model="form.competitor_sources" maxlength="500" placeholder="答案引用了谁" />
        </div>
        <div class="wg-field wg-field--wide">
          <Label for="geo-gap">缺口备注</Label>
          <Input id="geo-gap" v-model="form.gap_note" maxlength="500" placeholder="缺哪篇内容 / 哪段结论" />
        </div>
        <p v-if="form_error" class="wg-error">{{ form_error }}</p>
        <div class="wg-actions">
          <Button type="submit" :disabled="busy">
            <Loader2 v-if="busy" class="animate-spin" />
            <Save v-else />
            {{ busy ? '保存中…' : '保存抽查' }}
          </Button>
        </div>
      </form>
    </AdminPanel>

    <AdminPanel title="抽查记录">
      <ul v-if="data.checks?.length" class="wg-records">
        <li v-for="check in data.checks" :key="check.id">
          <span class="wg-record__main">
            <strong>{{ check.question }}</strong>
            <small>
              {{ check.checked_at }} · {{ check.ai_platform }}
              <template v-if="check.cited_url"> · {{ check.cited_url }}</template>
              <template v-if="check.competitor_sources"> · 竞品：{{ check.competitor_sources }}</template>
              <template v-if="check.gap_note"> · {{ check.gap_note }}</template>
            </small>
          </span>
          <Badge :variant="check.cited ? 'secondary' : 'outline'">{{ check.cited ? '已引用' : '未引用' }}</Badge>
        </li>
      </ul>
      <p v-else class="wg-empty">暂无抽查记录。</p>
    </AdminPanel>
  </AdminPage>
</template>

<style scoped>
.wg-stats { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
.wg-presets { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 16px; }
.wg-form { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px 16px; }
.wg-field { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.wg-field--wide { grid-column: 1 / -1; }
.wg-field :deep(label) { font-size: 12px; color: var(--adm-ink-muted); }
.wg-switch__row { display: flex; align-items: center; gap: 9px; min-height: 36px; font-size: 13px; color: var(--adm-ink-muted); }
.wg-error { grid-column: 1 / -1; margin: 0; font-size: 12.5px; color: var(--adm-accent); }
.wg-actions { grid-column: 1 / -1; display: flex; justify-content: flex-end; }
.wg-records { list-style: none; margin: 0; padding: 0; }
.wg-records li { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 11px 0; border-top: 1px solid var(--adm-line); }
.wg-records li:first-child { border-top: 0; padding-top: 0; }
.wg-records li:last-child { padding-bottom: 0; }
.wg-record__main { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.wg-record__main strong { font-size: 13.5px; font-weight: 550; color: var(--adm-ink); overflow-wrap: anywhere; }
.wg-record__main small { font-size: 12px; line-height: 1.55; color: var(--adm-ink-dim3); overflow-wrap: anywhere; }
.wg-empty { margin: 0; font-size: 12.5px; color: var(--adm-ink-dim3); }
@media (max-width: 900px) { .wg-stats { grid-template-columns: 1fr; } }
@media (max-width: 640px) {
  .wg-form { grid-template-columns: 1fr; }
  .wg-actions :deep(button) { width: 100%; }
}
</style>
