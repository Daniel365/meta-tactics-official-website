<script setup lang="ts">
import { Braces, CreditCard, Loader2, RotateCcw, Save, X } from 'lucide-vue-next'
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
const saving = ref(false)
const resetting = ref('')

async function save() {
  if (saving.value || !dirtyItems.value.length) return
  const values: Record<string, unknown> = {}
  for (const item of dirtyItems.value) values[item.key] = drafts[item.key]
  saving.value = true
  try {
    await $fetch('/api/admin/config', { method: 'PUT', body: { values } })
    await Promise.all([refresh(), refreshChannels()])
    toast.success('支付配置已保存，热生效')
  } catch (e) {
    toast.error('保存失败', { description: errText(e) })
  } finally { saving.value = false }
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
        <span v-if="dirtyItems.length" class="pay-dirty">{{ dirtyItems.length }} 项未保存</span>
        <Button :disabled="saving || !dirtyItems.length" @click="save">
          <Loader2 v-if="saving" class="animate-spin" /><Save v-else />保存并生效
        </Button>
      </div>
    </header>

    <p v-if="channels" class="pay-channels">
      <span class="pay-tag" :class="channels.wechat?.available ? 'is-ok' : ''">微信{{ channels.wechat?.available ? '可用' : `未开通（缺 ${channels.wechat?.missingCount ?? '?'} 项）` }}</span>
      <span class="pay-tag" :class="channels.alipay?.available ? 'is-ok' : ''">支付宝{{ channels.alipay?.available ? '可用' : `未开通（缺 ${channels.alipay?.missingCount ?? '?'} 项）` }}</span>
      <span class="pay-tag" :class="channels.manual?.available ? 'is-ok' : ''">手工开通{{ channels.manual?.available ? '开' : '关' }}</span>
    </p>

    <section class="pay-card">
      <div v-for="item in items" :key="item.key" class="pay-row" :class="{ 'is-dirty': isDirty(item) }">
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
    </section>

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
.pay-channels { display: flex; gap: 8px; flex-wrap: wrap; margin: 0; }
.pay-tag { display: inline-flex; align-items: center; height: 22px; padding: 0 9px; border: 1px solid var(--adm-line5, #232a35); border-radius: 999px; font-size: 11.5px; color: var(--adm-ink-dim3, #67717f); white-space: nowrap; }
.pay-tag.is-ok { color: var(--adm-ok, #4ade80); border-color: rgba(74,222,128,.35); }
.pay-card { border: 1px solid var(--adm-line5, #232a35); border-radius: 14px; background: var(--adm-surface, #0d1015); overflow: hidden; }
.pay-row { display: grid; grid-template-columns: minmax(0,1fr) 340px; gap: 18px 28px; padding: 16px 20px; border-top: 1px solid var(--adm-line5, #232a35); align-items: start; }
.pay-row:first-child { border-top: none; }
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
@media (max-width: 900px) { .pay-row { grid-template-columns: 1fr; } }
</style>
