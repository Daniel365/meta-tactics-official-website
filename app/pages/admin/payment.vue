<script setup lang="ts">
import { Braces, ChevronDown, ChevronUp, Loader2, Pencil, Plus, RotateCcw, Save, Trash2, X } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { toast } from 'vue-sonner'
import { errText } from '~/composables/useAdmin'

definePageMeta({ layout: 'admin', middleware: 'admin' })
useHead({ title: '后台 · 支付配置' })

type ConfigItem = {
  key: string; label: string; description: string
  type: 'string' | 'number' | 'boolean' | 'enum' | 'url' | 'path' | 'secret'
  placeholder: string | null
  value: string | number | boolean; configured: boolean; hasDbValue: boolean
  sourceLabel: string; decryptError: boolean
}
type ChannelCard = {
  channel: string; channel_type: string; name: string; description: string
  checkout_kind: string; status: number; enabled: boolean; sort_order: number
  config: Record<string, string | number | boolean>
  configEntries: { key: string; value: string | number | boolean; secret: boolean }[]
  extra: Record<string, unknown>; decryptError: boolean; updated_at: string | null
  state: { available: boolean; missingCount: number; hasAdapter: boolean }
}
type Payload = { app_code: string; channels: ChannelCard[]; general: ConfigItem[] }

/* 渠道列表走专用表接口（任意 channel_type），通用宽卡仍是配置中心项 */
const { data, refresh } = await useFetch<Payload>('/api/admin/payment/channels')
const channelList = computed(() => data.value?.channels ?? [])
const generalItems = computed(() => data.value?.general ?? [])
const manualEnabled = computed(() =>
  generalItems.value.find((i) => i.key === 'payment.manual_enabled')?.value === true)

/* ---------- 通用宽卡 ---------- */
const drafts = reactive<Record<string, any>>({})
const initDrafts = () => {
  for (const item of generalItems.value) drafts[item.key] = item.type === 'secret' ? '' : item.value
}
initDrafts()
watch(generalItems, initDrafts)
const isDirty = (item: ConfigItem) => item.type === 'secret'
  ? typeof drafts[item.key] === 'string' && drafts[item.key].trim() !== ''
  : drafts[item.key] !== item.value
const generalDirty = computed(() => generalItems.value.filter(isDirty))
const saving = ref('')
const resetting = ref('')
async function saveGeneral() {
  if (saving.value || !generalDirty.value.length) return
  const values: Record<string, unknown> = {}
  for (const item of generalDirty.value) values[item.key] = drafts[item.key]
  saving.value = 'general'
  try {
    await $fetch('/api/admin/config', { method: 'PUT', body: { values } })
    await refresh(); toast.success('支付通用配置已保存，热生效')
  } catch (e) { toast.error('保存失败', { description: errText(e) }) }
  finally { saving.value = '' }
}
async function resetItem(item: ConfigItem) {
  if (!window.confirm(`恢复「${item.label}」到默认值？`)) return
  resetting.value = item.key
  try {
    await $fetch('/api/admin/config', { method: 'PUT', body: { values: { [item.key]: null } } })
    await refresh()
  } catch (e) { toast.error('恢复失败', { description: errText(e) }) }
  finally { resetting.value = '' }
}

/* ---------- 渠道列表：启停 / 排序 / 删除 ---------- */
const busyChannel = ref('')
const putChannel = (channel: string, values: Record<string, unknown>) =>
  $fetch('/api/admin/payment/channels', { method: 'PUT', body: { channel, values } })
async function toggleChannel(c: ChannelCard, enabled: boolean) {
  if (busyChannel.value) return
  busyChannel.value = c.channel
  try {
    await putChannel(c.channel, { enabled })
    await refresh(); toast.success(`${c.name}已${enabled ? '启用' : '停用'}，热生效`)
  } catch (e) { toast.error('操作失败', { description: errText(e) }); await refresh() }
  finally { busyChannel.value = '' }
}
async function moveChannel(index: number, dir: -1 | 1) {
  const list = [...channelList.value]
  const target = index + dir
  if (busyChannel.value || target < 0 || target >= list.length) return
  const [moved] = list.splice(index, 1)
  list.splice(target, 0, moved!)
  busyChannel.value = moved!.channel
  try {
    for (const [i, c] of list.entries()) {
      const sort = (list.length - i) * 10
      if (sort !== c.sort_order) await putChannel(c.channel, { sort_order: sort })
    }
    await refresh()
  } catch (e) { toast.error('排序失败', { description: errText(e) }); await refresh() }
  finally { busyChannel.value = '' }
}
async function deleteChannel(c: ChannelCard) {
  if (!window.confirm(`删除渠道「${c.name}」（${c.channel_type}）？配置将从专用表移除，记审计。`)) return
  busyChannel.value = c.channel
  try {
    await $fetch(`/api/admin/payment/channels?channel=${encodeURIComponent(c.channel)}`, { method: 'DELETE' })
    await refresh(); toast.success(`渠道 ${c.name} 已删除`)
  } catch (e) { toast.error('删除失败', { description: errText(e) }) }
  finally { busyChannel.value = '' }
}

/* ---------- 新增 / 编辑表单（正常表单，不写死平台） ---------- */
type ConfigRow = { key: string; value: string | boolean }
const formOpen = ref(false)
const formMode = ref<'create' | 'edit'>('create')
const formOriginalChannel = ref('')
const formBusy = ref(false)
const form = reactive({
  channel_type: '', name: '', description: '', checkout_kind: '',
  enabled: false, sort_order: 0, extraText: '{}',
})
const configRows = ref<ConfigRow[]>([])
const configTab = ref<'kv' | 'json'>('kv')
const configJsonText = ref('{}')
const isSecretKey = (key: string) => /(secret|private|password|passwd|token|api_?key|access_?key)/i.test(key)
function rowsToConfig(): Record<string, unknown> | null {
  const config: Record<string, unknown> = {}
  for (const row of configRows.value) {
    const key = row.key.trim()
    if (!key) {
      if (String(row.value).trim() !== '') { toast.error('config 有未填写键名的行'); return null }
      continue
    }
    if (key in config) { toast.error(`config 键重复：${key}`); return null }
    config[key] = row.value
  }
  return config
}
function switchConfigTab(tab: 'kv' | 'json') {
  if (tab === configTab.value) return
  if (tab === 'json') {
    const config = rowsToConfig()
    if (!config) return
    configJsonText.value = JSON.stringify(config, null, 2)
  } else {
    try {
      const parsed = JSON.parse(configJsonText.value)
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('x')
      configRows.value = Object.entries(parsed).map(([key, value]) => ({
        key, value: typeof value === 'boolean' ? value : String(value ?? ''),
      }))
    } catch { toast.error('config JSON 不合法，修正后再切换'); return }
  }
  configTab.value = tab
}
function openCreate() {
  formMode.value = 'create'; formOriginalChannel.value = ''
  Object.assign(form, { channel_type: '', name: '', description: '', checkout_kind: '', enabled: false, sort_order: 0, extraText: '{}' })
  configRows.value = [{ key: '', value: '' }]
  configTab.value = 'kv'; configJsonText.value = '{}'; formOpen.value = true
}
function openEdit(c: ChannelCard) {
  formMode.value = 'edit'; formOriginalChannel.value = c.channel
  Object.assign(form, {
    channel_type: c.channel_type, name: c.name, description: c.description,
    checkout_kind: c.checkout_kind, enabled: c.enabled, sort_order: c.sort_order,
    extraText: JSON.stringify(c.extra ?? {}, null, 2),
  })
  configRows.value = c.configEntries.length
    ? c.configEntries.map((e) => ({ key: e.key, value: e.value }))
    : [{ key: '', value: '' }]
  configTab.value = 'kv'; configJsonText.value = JSON.stringify(c.config ?? {}, null, 2)
  formOpen.value = true
}
async function saveChannelForm() {
  if (formBusy.value) return
  const channelType = form.channel_type.trim().toLowerCase()
  if (!channelType) { toast.error('channel_type 必填（自由填写，如 stripe）'); return }
  let config: Record<string, unknown> | null
  if (configTab.value === 'json') {
    try {
      const parsed = JSON.parse(configJsonText.value)
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('x')
      config = parsed
    } catch { toast.error('config JSON 不合法'); return }
  } else {
    config = rowsToConfig()
    if (!config) return
  }
  let extra: unknown
  try {
    extra = JSON.parse(form.extraText || '{}')
    if (!extra || typeof extra !== 'object' || Array.isArray(extra)) throw new Error('x')
  } catch { toast.error('extra 必须是 JSON 对象'); return }
  const values = {
    channel_type: channelType, name: form.name.trim(), description: form.description.trim(),
    checkout_kind: form.checkout_kind.trim(), enabled: form.enabled,
    sort_order: Number(form.sort_order) || 0, config, extra,
  }
  formBusy.value = true
  try {
    if (formMode.value === 'create') {
      await $fetch('/api/admin/payment/channels', { method: 'POST', body: { channel_type: channelType, values } })
      toast.success(`渠道 ${values.name || channelType} 已新增，热生效`)
    } else {
      await putChannel(formOriginalChannel.value, values)
      toast.success(`渠道 ${values.name || channelType} 已保存，热生效`)
    }
    formOpen.value = false; await refresh()
  } catch (e) { toast.error('保存失败', { description: errText(e) }) }
  finally { formBusy.value = false }
}

/* ---------- JSON 导入/导出（channels 通用 map，兼容旧平铺） ---------- */
const jsonOpen = ref(false)
const jsonText = ref('')
const jsonReason = ref('JSON 导入支付配置')
const preview = ref<any>(null)
const previewedText = ref('')
const jsonBusy = ref(false)
async function openJson() {
  jsonOpen.value = true; preview.value = null
  try {
    const r = await $fetch<any>('/api/admin/payment/config-json')
    jsonText.value = JSON.stringify(r.data, null, 2)
  } catch (e) { toast.error('导出失败', { description: errText(e) }) }
}
function parseJson() {
  try { return JSON.parse(jsonText.value) } catch {
    toast.error('JSON 不合法，请先点编辑器「校验」定位'); return undefined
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
    jsonOpen.value = false; await refresh()
  } catch (e) { toast.error('导入失败', { description: errText(e) }) }
  finally { jsonBusy.value = false }
}
const ACTION_LABEL: Record<string, string> = { update: '将更新', keep: '保留原密钥', unchanged: '无变化' }
function onKey(e: KeyboardEvent) {
  if (e.key !== 'Escape') return
  if (jsonOpen.value) jsonOpen.value = false
  else if (formOpen.value) formOpen.value = false
}
onMounted(() => window.addEventListener('keydown', onKey))
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))
</script>

<template>
  <div class="pay">
    <header class="pay-head">
      <div>
        <p class="pay-label">PAYMENT</p>
        <h1 class="pay-title">支付配置</h1>
        <p class="pay-lead">支付渠道存专用表 payment_channel_configs（app_code=official，整段加密、脱敏回显），渠道不定平台、表单自由维护，保存即热生效。无运行时适配器的渠道只维护配置、不会假装可用。订单与退款在「权益与订单」页。</p>
      </div>
      <div class="pay-actions">
        <Button variant="outline" @click="openJson"><Braces />JSON 导入/导出</Button>
        <Button @click="openCreate"><Plus />新增渠道</Button>
      </div>
    </header>

    <section class="pay-card">
      <header class="pay-card__head">
        <div class="pay-card__title">
          <h2>支付渠道</h2>
          <span class="pay-tag">{{ channelList.length }} 个渠道 · 按 sort_order 降序</span>
        </div>
        <p class="pay-desc">channel_type / checkout_kind 自由填写；启停、排序、增删改都在这里，商户参数在编辑表单里维护。</p>
      </header>
      <div v-if="!channelList.length" class="pay-empty">暂无渠道，点「新增渠道」添加。</div>
      <div v-for="(c, i) in channelList" :key="c.channel" class="pay-channel">
        <div class="pay-channel__main">
          <div class="pay-channel__title">
            <strong>{{ c.name }}</strong>
            <span class="pay-tag" :class="c.enabled ? 'is-ok' : ''">{{ c.enabled ? '已启用' : '未启用' }}</span>
            <span v-if="c.state.hasAdapter" class="pay-tag" :class="c.state.available ? 'is-ok' : ''">
              {{ c.state.available ? '可用' : `未开通（缺 ${c.state.missingCount} 项）` }}
            </span>
            <span v-else class="pay-tag is-warn">无运行时适配器，仅维护配置</span>
            <span v-if="c.decryptError" class="pay-tag is-warn">配置解密失败，旧键回落中</span>
          </div>
          <p class="pay-desc">{{ c.description || '（无描述）' }}</p>
          <p class="pay-tags">
            <code>{{ c.channel_type }}</code>
            <code>{{ c.checkout_kind || 'checkout_kind 未填' }}</code>
            <span>status {{ c.status }}</span>
            <span>sort_order {{ c.sort_order }}</span>
            <span>config {{ c.configEntries.length }} 项</span>
            <span v-if="c.updated_at">更新 {{ c.updated_at }}</span>
          </p>
        </div>
        <div class="pay-channel__ops">
          <Switch :model-value="c.enabled" :disabled="busyChannel === c.channel"
            :aria-label="`${c.name}启用开关`" @update:model-value="toggleChannel(c, $event === true)" />
          <Button variant="ghost" size="sm" :disabled="i === 0 || !!busyChannel" aria-label="上移" @click="moveChannel(i, -1)"><ChevronUp /></Button>
          <Button variant="ghost" size="sm" :disabled="i === channelList.length - 1 || !!busyChannel" aria-label="下移" @click="moveChannel(i, 1)"><ChevronDown /></Button>
          <Button variant="outline" size="sm" @click="openEdit(c)"><Pencil />编辑</Button>
          <Button variant="ghost" size="sm" :disabled="busyChannel === c.channel" @click="deleteChannel(c)"><Trash2 />删除</Button>
        </div>
      </div>
    </section>

    <section class="pay-card">
      <header class="pay-card__head">
        <div class="pay-card__title">
          <h2>支付通用</h2>
          <span class="pay-tag" :class="manualEnabled ? 'is-ok' : ''">手工开通{{ manualEnabled ? '开' : '关' }}</span>
          <span v-if="generalDirty.length" class="pay-dirty">{{ generalDirty.length }} 项未保存</span>
        </div>
        <p class="pay-desc">手工开通与支付事件等通用项（配置中心维护）</p>
      </header>
      <div v-for="item in generalItems" :key="item.key" class="pay-row" :class="{ 'is-dirty': isDirty(item) }">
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
        <Button :disabled="saving === 'general' || !generalDirty.length" @click="saveGeneral">
          <Loader2 v-if="saving === 'general'" class="animate-spin" /><Save v-else />保存支付通用并生效
        </Button>
      </footer>
    </section>

    <div v-if="formOpen" class="pay-mask" @click.self="formOpen = false">
      <div class="pay-dialog" role="dialog" aria-modal="true" :aria-label="formMode === 'create' ? '新增支付渠道' : '编辑支付渠道'">
        <header class="pay-dialog__head">
          <h2>{{ formMode === 'create' ? '新增渠道' : `编辑渠道 · ${formOriginalChannel}` }}</h2>
          <Button variant="ghost" size="sm" aria-label="关闭" @click="formOpen = false"><X /></Button>
        </header>
        <div class="pay-form">
          <label class="pay-field">
            <span>渠道标识 channel_type *</span>
            <Input v-model="form.channel_type" list="pay-channel-types" placeholder="自由填写，如 wechat / alipay / stripe" />
            <datalist id="pay-channel-types">
              <option value="wechat" /><option value="alipay" /><option value="stripe" />
              <option value="paypal" /><option value="bank_transfer" /><option value="manual" />
            </datalist>
            <small>下拉只是建议，不限制平台；小写字母开头。已有适配器：wechat / alipay，其余只维护配置。</small>
          </label>
          <label class="pay-field"><span>名称 name</span><Input v-model="form.name" placeholder="如 微信支付" /></label>
          <label class="pay-field pay-field--wide"><span>描述 description</span><Input v-model="form.description" placeholder="渠道说明" /></label>
          <label class="pay-field">
            <span>结算方式 checkout_kind</span>
            <Input v-model="form.checkout_kind" list="pay-checkout-kinds" placeholder="自由填写，如 native_qr" />
            <datalist id="pay-checkout-kinds">
              <option value="native_qr" /><option value="official_payment" />
              <option value="redirect" /><option value="qr" /><option value="face_to_face" />
            </datalist>
          </label>
          <label class="pay-field"><span>排序 sort_order（越大越靠前）</span><Input v-model.number="form.sort_order" type="number" /></label>
          <div class="pay-field">
            <span>启用 status</span>
            <div class="pay-switch-row">
              <Switch :model-value="form.enabled" aria-label="启用开关" @update:model-value="form.enabled = $event === true" />
              <span>{{ form.enabled ? '已启用（status 1）' : '未启用（status 0）' }}</span>
            </div>
          </div>
        </div>
        <div class="pay-config-head">
          <h3>渠道参数 config</h3>
          <div class="pay-tabs">
            <Button variant="outline" size="sm" :class="{ 'is-active': configTab === 'kv' }" @click="switchConfigTab('kv')">键值填写</Button>
            <Button variant="outline" size="sm" :class="{ 'is-active': configTab === 'json' }" @click="switchConfigTab('json')">JSON 编辑</Button>
          </div>
        </div>
        <p class="pay-desc">商户参数整段加密落库；密钥类字段回显掩码，留掩码不改、删行清空。</p>
        <div v-if="configTab === 'kv'" class="pay-kv">
          <div v-for="(row, i) in configRows" :key="i" class="pay-kv__row">
            <Input v-model="row.key" placeholder="键，如 app_id" aria-label="config 键" />
            <div v-if="typeof row.value === 'boolean'" class="pay-switch-row">
              <Switch :model-value="row.value" aria-label="config 布尔值" @update:model-value="row.value = $event === true" />
              <span>{{ row.value ? 'true' : 'false' }}</span>
            </div>
            <PasswordInput v-else-if="isSecretKey(row.key)" v-model="row.value" autocomplete="new-password" placeholder="密钥值（掩码表示保留原值）" aria-label="config 密钥值" />
            <Input v-else v-model="row.value" placeholder="值" aria-label="config 值" />
            <Button variant="ghost" size="sm" aria-label="删除该行" @click="configRows.splice(i, 1)"><Trash2 /></Button>
          </div>
          <Button variant="outline" size="sm" @click="configRows.push({ key: '', value: '' })"><Plus />添加参数</Button>
        </div>
        <JsonConfigEditor v-else v-model="configJsonText" filename="payment-channel-config.json" />
        <label class="pay-field">
          <span>扩展数据 extra（JSON 对象）</span>
          <textarea v-model="form.extraText" class="pay-textarea" rows="3" spellcheck="false" />
        </label>
        <footer class="pay-dialog__foot">
          <Button variant="outline" @click="formOpen = false">取消</Button>
          <Button :disabled="formBusy" @click="saveChannelForm">
            <Loader2 v-if="formBusy" class="animate-spin" /><Save v-else />
            {{ formMode === 'create' ? '新增并生效' : '保存并生效' }}
          </Button>
        </footer>
      </div>
    </div>

    <div v-if="jsonOpen" class="pay-mask" @click.self="jsonOpen = false">
      <div class="pay-dialog" role="dialog" aria-modal="true" aria-label="支付配置 JSON 导入导出">
        <header class="pay-dialog__head">
          <h2>支付配置 JSON</h2>
          <Button variant="ghost" size="sm" aria-label="关闭" @click="jsonOpen = false"><X /></Button>
        </header>
        <p class="pay-desc">channels 为通用 map（任意 channel_type 为键），兼容旧平铺结构；导出密钥为掩码，导入先预览 diff，掩码/空保留原密钥，确认后渠道项加密写专用表、通用项写配置中心并记审计。app_code=official，防串项目。</p>
        <JsonConfigEditor v-model="jsonText" filename="official-payment-config.json" />
        <label class="pay-reason">导入原因（必填，记审计）<Input v-model="jsonReason" /></label>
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
.pay-card { border: 1px solid var(--adm-line5, #232a35); border-radius: 14px; background: var(--adm-surface, #0d1015); overflow: hidden; min-width: 0; }
.pay-card__head { padding: 16px 20px 4px; }
.pay-card__title { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.pay-card__title h2 { margin: 0; font-size: 16px; font-weight: 600; color: var(--adm-ink, #ebf0f5); }
.pay-card__foot { display: flex; justify-content: flex-end; padding: 14px 20px; border-top: 1px solid var(--adm-line5, #232a35); }
.pay-row { display: grid; grid-template-columns: minmax(0,1fr) 340px; gap: 8px; padding: 14px 20px; border-top: 1px solid var(--adm-line5, #232a35); align-items: start; }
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
@media (max-width: 1100px) { .pay-row { grid-template-columns: 1fr; } }
@media (max-width: 720px) { .pay-form { grid-template-columns: 1fr; } .pay-kv__row { grid-template-columns: 1fr; } .pay-mask { padding: 10px; } }

.pay-tag.is-warn { color: var(--adm-accent-soft-ink, #ff8a76); border-color: rgba(255,138,118,.35); }
.pay-empty { padding: 20px; border-top: 1px solid var(--adm-line5, #232a35); color: var(--adm-ink-dim3, #67717f); font-size: 13px; }
.pay-channel { display: flex; align-items: flex-start; justify-content: space-between; gap: 18px; padding: 14px 20px; border-top: 1px solid var(--adm-line5, #232a35); flex-wrap: wrap; }
.pay-channel__main { min-width: 0; flex: 1 1 420px; }
.pay-channel__title { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; color: var(--adm-ink, #ebf0f5); }
.pay-channel__ops { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.pay-form { display: grid; grid-template-columns: repeat(2, minmax(0,1fr)); gap: 14px 18px; }
.pay-field { display: flex; flex-direction: column; gap: 6px; font-size: 12.5px; color: var(--adm-ink-muted, #a3adbb); min-width: 0; }
.pay-field--wide { grid-column: 1 / -1; }
.pay-field small { color: var(--adm-ink-dim4, #5c6572); font-size: 11.5px; }
.pay-switch-row { display: flex; align-items: center; gap: 10px; min-height: 36px; font-size: 12.5px; color: var(--adm-ink-muted, #a3adbb); }
.pay-config-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.pay-config-head h3 { margin: 0; font-size: 14px; font-weight: 600; color: var(--adm-ink, #ebf0f5); }
.pay-tabs { display: flex; gap: 8px; }
.pay-tabs .is-active { border-color: var(--adm-accent, #ff4d2e); color: var(--adm-accent, #ff4d2e); }
.pay-kv { display: flex; flex-direction: column; gap: 8px; align-items: flex-start; }
.pay-kv__row { display: grid; grid-template-columns: minmax(0, 240px) minmax(0, 1fr) auto; gap: 8px; width: 100%; align-items: center; }
.pay-textarea { width: 100%; box-sizing: border-box; padding: 8px 10px; border: 1px solid var(--adm-line5, #232a35); border-radius: 8px; background: transparent; color: var(--adm-ink, #ebf0f5); font-family: var(--font-mono); font-size: 12px; }
</style>
