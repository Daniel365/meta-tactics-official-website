<script setup lang="ts">
import { Braces, Copy, CreditCard, Loader2, RotateCcw, Save, X } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { toast } from 'vue-sonner'
import { errText } from '~/composables/useAdmin'

definePageMeta({ layout: 'admin', middleware: 'admin' })
useHead({ title: '后台 · 支付配置' })

type ConfigItem = {
  key: string; group: string; label: string; description: string
  type: 'string' | 'number' | 'boolean' | 'enum' | 'url' | 'path' | 'secret'
  placeholder: string | null; envName: string | null
  value: string | number | boolean; configured: boolean; hasDbValue: boolean
  sourceLabel: string; decryptError: boolean
}
type Payload = { groups: { id: string; label: string; description: string; items: ConfigItem[] }[] }

const { data, refresh } = await useFetch<Payload>('/api/admin/config')
const { data: ordersData, refresh: refreshChannels } = await useFetch<any>('/api/admin/payment/orders')
const items = computed(() => data.value?.groups.find((g) => g.id === 'payment')?.items ?? [])
const channels = computed(() => { const c = ordersData.value?.channels; if (!c) return null; const by = Object.fromEntries((c.channels ?? []).map((x: any) => [x.channel, x])); return { wechat: by.wechat, alipay: by.alipay, manual: { available: c.manual?.enabled } } })

const drafts = reactive<Record<string, any>>({})
function initDrafts() {
  for (const item of items.value) drafts[item.key] = item.type === 'secret' ? '' : item.value
}
initDrafts()
watch(items, initDrafts)
const isDirty = (item: ConfigItem) => item.type === 'secret'
  ? typeof drafts[item.key] === 'string' && drafts[item.key].trim() !== ''
  : drafts[item.key] !== item.value
const dirtyItems = computed(() => items.value.filter(isDirty))
const saving = ref('')
const resetting = ref('')

/* 与梦媒 3102/payment 同形态：微信 / 支付宝双卡 + 支付通用卡，每卡独立保存 */
type Section = { id: string; title: string; desc: string; prefix?: string; channel?: 'wechat' | 'alipay' }
const sections: Section[] = [
  { id: 'wechat', title: '微信支付', desc: 'Native 扫码支付商户参数', prefix: 'payment.wechat.', channel: 'wechat' },
  { id: 'alipay', title: '支付宝', desc: '电脑网站支付商户参数', prefix: 'payment.alipay.', channel: 'alipay' },
  { id: 'general', title: '支付通用', desc: '手工开通与支付事件等通用项' },
]
const sectionItems = (s: Section) => s.prefix
  ? items.value.filter((i) => i.key.startsWith(s.prefix!))
  : items.value.filter((i) => !i.key.startsWith('payment.wechat.') && !i.key.startsWith('payment.alipay.'))
const sectionDirty = (s: Section) => sectionItems(s).filter(isDirty)
const sectionEnabled = (s: Section) => s.prefix ? drafts[`${s.prefix}enabled`] === true : channels.value?.manual?.available
const notifyItem = (s: Section) => s.prefix ? items.value.find((i) => i.key === `${s.prefix}notify_url`) : undefined
async function copyNotify(s: Section) {
  const v = String(drafts[`${s.prefix}notify_url`] ?? notifyItem(s)?.value ?? '')
  if (!v) return
  try { await navigator.clipboard.writeText(v); toast.success('已复制回调地址') }
  catch { toast.info('复制失败，请手动选中复制') }
}

async function saveSection(s: Section) {
  const dirty = sectionDirty(s)
  if (saving.value || !dirty.length) return
  const values: Record<string, unknown> = {}
  for (const item of dirty) values[item.key] = drafts[item.key]
  saving.value = s.id
  try {
    await $fetch('/api/admin/config', { method: 'PUT', body: { values } })
    await Promise.all([refresh(), refreshChannels()])
    toast.success(`${s.title}配置已保存，热生效`)
  } catch (e) {
    toast.error('保存失败', { description: errText(e) })
  } finally { saving.value = '' }
}
async function resetItem(item: ConfigItem) {
  if (!window.confirm(`恢复「${item.label}」到默认值？`)) return
  resetting.value = item.key
  try {
    await $fetch('/api/admin/config', { method: 'PUT', body: { values: { [item.key]: null } } })
    await Promise.all([refresh(), refreshChannels()])
  } catch (e) { toast.error('恢复失败', { description: errText(e) }) }
  finally { resetting.value = '' }
}

/* ---------- JSON 导入/导出（与梦媒/网关同一契约） ---------- */
const jsonOpen = ref(false)
const jsonText = ref('')
const jsonReason = ref('JSON 导入支付配置')
const preview = ref<any>(null)
const previewedText = ref('')
const jsonBusy = ref(false)
async function openJson() {
  jsonOpen.value = true
  preview.value = null
  try {
    const r = await $fetch<any>('/api/admin/payment/config-json')
    jsonText.value = JSON.stringify(r.data, null, 2)
  } catch (e) { toast.error('导出失败', { description: errText(e) }) }
}
function parseJson() {
  try { return JSON.parse(jsonText.value) } catch {
    toast.error('JSON 不合法，请先点编辑器「校验」定位')
    return undefined
  }
}
async function previewJson() {
  const parsed = parseJson()
  if (parsed === undefined || parsed === null) return
  jsonBusy.value = true
  try {
    preview.value = await $fetch('/api/admin/payment/config-json/preview', { method: 'POST', body: { data: parsed } })
    previewedText.value = jsonText.value
    toast.success(`预览完成：将更新 ${preview.value.summary.update} 项，保留密钥 ${preview.value.summary.keep} 项，无变化 ${preview.value.summary.unchanged} 项`)
  } catch (e) { toast.error('预览失败', { description: errText(e) }) }
  finally { jsonBusy.value = false }
}
async function importJson() {
  if (!preview.value || jsonText.value !== previewedText.value) return
  if (!jsonReason.value.trim()) { toast.error('导入原因必填'); return }
  const parsed = parseJson()
  if (parsed === undefined || parsed === null) return
  jsonBusy.value = true
  try {
    const r = await $fetch<any>('/api/admin/payment/config-json/import', {
      method: 'POST', body: { data: parsed, reason: jsonReason.value.trim() },
    })
    toast.success(`导入完成，已更新 ${r.applied.length} 项`, { description: r.applied.join(' / ') || '无变化' })
    jsonOpen.value = false
    await Promise.all([refresh(), refreshChannels()])
  } catch (e) { toast.error('导入失败', { description: errText(e) }) }
  finally { jsonBusy.value = false }
}
const ACTION_LABEL: Record<string, string> = { update: '将更新', keep: '保留原密钥', unchanged: '无变化' }
/* JSON 弹窗 Esc 关闭，与其他抽屉/搜索一致 */
function onJsonKey(e: KeyboardEvent) {
  if (e.key === 'Escape' && jsonOpen.value) jsonOpen.value = false
}
onMounted(() => window.addEventListener('keydown', onJsonKey))
onBeforeUnmount(() => window.removeEventListener('keydown', onJsonKey))
</script>

<template>
  <div class="pay">
    <header class="pay-head">
      <div>
        <p class="pay-label"><CreditCard class="inline size-3.5" /> PAYMENT</p>
        <h1 class="pay-title">支付配置</h1>
        <p class="pay-lead">官网独立商户主体，渠道开关默认关、未配置不假下单；商户参数加密落库、脱敏回显，保存即热生效。订单与退款在「权益与订单」页。</p>
      </div>
      <div class="pay-actions">
        <Button variant="outline" @click="openJson"><Braces />JSON 导入/导出</Button>
        <span v-if="dirtyItems.length" class="pay-dirty">{{ dirtyItems.length }} 项未保存（在对应卡片保存）</span>
      </div>
    </header>

    <div class="pay-grid">
    <section v-for="s in sections" :key="s.id" class="pay-card" :class="{ 'pay-card--wide': s.id === 'general' }">
      <header class="pay-card__head">
        <div class="pay-card__title">
          <h2>{{ s.title }}</h2>
          <span class="pay-tag" :class="sectionEnabled(s) ? 'is-ok' : ''">{{ s.id === 'general' ? `手工开通${sectionEnabled(s) ? '开' : '关'}` : sectionEnabled(s) ? '已启用' : '未启用' }}</span>
          <span v-if="s.channel && channels" class="pay-tag" :class="channels[s.channel]?.available ? 'is-ok' : ''">{{ channels[s.channel]?.available ? '可用' : `未开通（缺 ${channels[s.channel]?.missingCount ?? '?'} 项）` }}</span>
          <span v-if="sectionDirty(s).length" class="pay-dirty">{{ sectionDirty(s).length }} 项未保存</span>
        </div>
        <p class="pay-desc">{{ s.desc }}</p>
        <p v-if="notifyItem(s)" class="pay-notify">
          回调地址：<span class="pay-notify__url">{{ drafts[`${s.prefix}notify_url`] || notifyItem(s)?.value || '未配置' }}</span>
          <Button v-if="drafts[`${s.prefix}notify_url`] || notifyItem(s)?.value" variant="ghost" size="sm" aria-label="复制回调地址" @click="copyNotify(s)"><Copy /></Button>
        </p>
      </header>
      <div v-for="item in sectionItems(s)" :key="item.key" class="pay-row" :class="{ 'is-dirty': isDirty(item) }">
        <div class="pay-meta">
          <Label :for="`pay-${item.key}`" class="pay-row__label">{{ item.label }}</Label>
          <p class="pay-desc">{{ item.description }}</p>
          <p class="pay-tags"><code>{{ item.key }}</code><span>{{ item.sourceLabel }}</span></p>
          <p v-if="item.decryptError" class="pay-err">已保存的敏感值无法解密，请重新填写。</p>
        </div>
        <div class="pay-control">
          <Switch v-if="item.type === 'boolean'" :id="`pay-${item.key}`" :model-value="drafts[item.key] === true" :aria-label="item.label" @update:model-value="drafts[item.key] = $event" />
          <PasswordInput v-else-if="item.type === 'secret'" :id="`pay-${item.key}`" v-model="drafts[item.key]" autocomplete="new-password"
            :placeholder="item.decryptError ? '无法解密，请重新填写' : item.configured ? `已配置 ${item.value}，留空不改` : '未配置，填写后加密保存'" />
          <Input v-else :id="`pay-${item.key}`" v-model="drafts[item.key]" :placeholder="item.placeholder ?? undefined" />
          <Button v-if="item.hasDbValue" variant="ghost" size="sm" class="pay-reset" :disabled="resetting === item.key" @click="resetItem(item)">
            <Loader2 v-if="resetting === item.key" class="animate-spin" /><RotateCcw v-else />恢复默认
          </Button>
        </div>
      </div>
      <footer class="pay-card__foot">
        <Button :disabled="saving === s.id || !sectionDirty(s).length" @click="saveSection(s)">
          <Loader2 v-if="saving === s.id" class="animate-spin" /><Save v-else />保存{{ s.title }}并生效
        </Button>
      </footer>
    </section>
    </div>

    <div v-if="jsonOpen" class="pay-mask" @click.self="jsonOpen = false">
      <div class="pay-dialog" role="dialog" aria-modal="true" aria-label="支付配置 JSON 导入导出">
        <header class="pay-dialog__head">
          <h2>支付配置 JSON</h2>
          <Button variant="ghost" size="sm" aria-label="关闭" @click="jsonOpen = false"><X /></Button>
        </header>
        <p class="pay-desc">导出密钥为掩码；导入先预览 diff，掩码/空保留原密钥，确认后加密落库并记审计。app_code=official，防串项目。</p>
        <JsonConfigEditor v-model="jsonText" filename="official-payment-config.json" />
        <label class="pay-reason">导入原因（必填，记审计）
          <Input v-model="jsonReason" />
        </label>
        <ul v-if="preview" class="pay-diff">
          <li v-for="e in preview.entries" :key="e.key">
            <span class="pay-tag" :class="e.action === 'update' ? 'is-ok' : ''">{{ e.secret && e.action === 'update' ? '将更新密钥' : ACTION_LABEL[e.action] }}</span>
            <span>{{ e.label }}</span><code>{{ e.key }}</code>
            <span v-if="!e.secret && e.action === 'update'" class="pay-diff__vals">{{ e.current }} → {{ e.next }}</span>
          </li>
        </ul>
        <footer class="pay-dialog__foot">
          <Button variant="outline" @click="jsonOpen = false">关闭</Button>
          <Button variant="outline" :disabled="jsonBusy" @click="previewJson">预览 diff</Button>
          <Button :disabled="jsonBusy || !preview || jsonText !== previewedText" @click="importJson">确认导入</Button>
        </footer>
      </div>
    </div>
  </div>
</template>

<style scoped>
.pay { display: flex; flex-direction: column; gap: 20px; font-size: 14px; line-height: 1.6; }
.pay-head { display: flex; align-items: flex-end; justify-content: space-between; gap: 24px; flex-wrap: wrap; }
.pay-label { margin: 0 0 8px; font: 500 10px/1 var(--font-mono); letter-spacing: 2px; color: var(--adm-accent, #ff4d2e); }
.pay-title { margin: 0; font: 600 28px/1.15 var(--font-display); color: var(--adm-ink, #ebf0f5); }
.pay-lead { margin: 8px 0 0; max-width: 72ch; font-size: 13px; color: var(--adm-ink-dim3, #67717f); }
.pay-actions { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.pay-dirty { font-size: 12.5px; color: var(--adm-accent, #ff4d2e); }
.pay-tag { display: inline-flex; align-items: center; height: 22px; padding: 0 9px; border: 1px solid var(--adm-line5, #232a35); border-radius: 999px; font-size: 11.5px; color: var(--adm-ink-dim3, #67717f); white-space: nowrap; }
.pay-tag.is-ok { color: var(--adm-ok, #4ade80); border-color: rgba(74,222,128,.35); }
.pay-grid { display: grid; grid-template-columns: repeat(2, minmax(0,1fr)); gap: 16px; align-items: start; }
.pay-card { border: 1px solid var(--adm-line5, #232a35); border-radius: 14px; background: var(--adm-surface, #0d1015); overflow: hidden; min-width: 0; }
.pay-card--wide { grid-column: 1 / -1; }
.pay-card__head { padding: 16px 20px 4px; }
.pay-card__title { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.pay-card__title h2 { margin: 0; font-size: 16px; font-weight: 600; color: var(--adm-ink, #ebf0f5); }
.pay-notify { display: flex; align-items: center; gap: 6px; margin: 8px 0 0; font-size: 12.5px; color: var(--adm-ink-dim3, #67717f); }
.pay-notify__url { font-family: var(--font-mono); font-size: 11.5px; word-break: break-all; }
.pay-card__foot { display: flex; justify-content: flex-end; padding: 14px 20px; border-top: 1px solid var(--adm-line5, #232a35); }
.pay-row { display: grid; grid-template-columns: minmax(0,1fr); gap: 8px; padding: 14px 20px; border-top: 1px solid var(--adm-line5, #232a35); align-items: start; }
.pay-card--wide .pay-row { grid-template-columns: minmax(0,1fr) 340px; gap: 18px 28px; }
.pay-row.is-dirty { background: rgba(255,77,46,.04); }
.pay-row__label { font-size: 14px; font-weight: 550; color: var(--adm-ink, #ebf0f5); }
.pay-desc { margin: 4px 0 0; font-size: 12.5px; color: var(--adm-ink-dim3, #67717f); max-width: 68ch; }
.pay-tags { display: flex; gap: 10px; margin: 8px 0 0; font-size: 11.5px; color: var(--adm-ink-dim4, #5c6572); }
.pay-tags code { font-family: var(--font-mono); font-size: 11px; }
.pay-err { margin: 6px 0 0; font-size: 12px; color: var(--adm-accent-soft-ink, #ff8a76); }
.pay-control { display: flex; flex-direction: column; align-items: stretch; gap: 8px; min-width: 0; }
.pay-reset { align-self: flex-end; }
.pay-mask { position: fixed; inset: 0; z-index: 90; display: grid; place-items: center; padding: 20px; background: rgba(0,0,0,.55); }
.pay-dialog { width: min(960px, 100%); max-height: 92svh; overflow: auto; display: flex; flex-direction: column; gap: 14px; padding: 20px; border: 1px solid var(--adm-line5, #232a35); border-radius: 16px; background: var(--adm-surface, #0d1015); }
.pay-dialog__head { display: flex; align-items: center; justify-content: space-between; }
.pay-dialog__head h2 { margin: 0; font-size: 17px; color: var(--adm-ink, #ebf0f5); }
.pay-reason { display: flex; flex-direction: column; gap: 6px; font-size: 12.5px; color: var(--adm-ink-muted, #a3adbb); }
.pay-diff { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
.pay-diff li { display: flex; flex-wrap: wrap; gap: 6px 10px; align-items: center; padding: 8px 0; border-top: 1px solid var(--adm-line5, #232a35); font-size: 12.5px; color: var(--adm-ink-muted, #a3adbb); }
.pay-diff code { font-family: var(--font-mono); font-size: 11px; }
.pay-dialog__foot { display: flex; justify-content: flex-end; gap: 10px; }
@media (max-width: 1100px) { .pay-grid { grid-template-columns: 1fr; } .pay-card--wide .pay-row { grid-template-columns: 1fr; } }
</style>
