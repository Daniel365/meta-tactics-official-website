<script setup lang="ts">
import { Braces, Copy, GripVertical, Loader2, Pencil, Plus, RotateCcw, Save, Trash2 } from 'lucide-vue-next'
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
  placeholder: string | null; min: number | null; max: number | null
  value: string | number | boolean; configured: boolean; has_db_value: boolean
  source_label: string; decrypt_error: boolean
}
type ChannelCard = {
  channel: string; channel_type: string; channel_label: string; name: string; description: string
  checkout_kind: string; checkout_label: string; checkout_supported: boolean
  status: number; enabled: boolean; sort_order: number
  config: Record<string, string | number | boolean>
  config_entries: { key: string; label: string; required: boolean; value: string | number | boolean; secret: boolean; input_type?: string; placeholder?: string; maxlength?: number | null; rows?: number | null }[]
  extra: Record<string, unknown>; decrypt_error: boolean; updated_at: string | null
  state: { available: boolean; missing: string[]; missing_count: number; has_adapter: boolean; checkout_supported: boolean; unsupported_reason: string | null }
}
type CheckoutOption = {
  channel_type: string; channel_label: string; value: string; label: string; description: string
  presentation_label: string; required_fields: string[]; optional_fields: string[]
}
type ChannelTemplate = {
  channel_type: string; channel_label: string; checkout_kind: string; checkout_label: string
  name: string; description: string
  fields: { key: string; label: string; required: boolean; secret: boolean; type: string; placeholder: string | null; maxlength?: number | null; rows?: number | null; input_type?: string; default_value: string | number | boolean }[]
}
type CheckoutChoice = { channel_type: string; channel_label: string; value: string; label: string; supported: boolean }
type Payload = {
  channels: ChannelCard[]; general: ConfigItem[]
  general_summary?: {
    payment_enabled: boolean; payment_manual_enabled: boolean
    cashier_enabled?: boolean; payment_mock_enabled?: boolean; is_production?: boolean
    summary: string
  }
  checkout_options: CheckoutOption[]; checkout_choices: CheckoutChoice[]; templates: ChannelTemplate[]
  config_field_labels: Record<string, string>
}

/* 渠道列表走专用表接口（任意 channel_type），通用宽卡仍是配置中心项 */
const { data, refresh } = await useFetch<Payload>('/api/admin/payment/channels')
const localOrder = ref<ChannelCard[] | null>(null)
const channelList = computed(() => localOrder.value ?? data.value?.channels ?? [])
watch(() => data.value?.channels, () => { localOrder.value = null })
const generalItems = computed(() => data.value?.general ?? [])
const checkoutOptions = computed(() => data.value?.checkout_options ?? [])
const checkoutChoices = computed(() => data.value?.checkout_choices ?? [])
const channelTemplates = computed(() => data.value?.templates ?? [])
const configFieldLabels = computed(() => data.value?.config_field_labels ?? {})
const channelNameOf = (channel_type: string) =>
  channel_type === 'wechat' ? '微信支付' : channel_type === 'alipay' ? '支付宝' : '自定义渠道'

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
    const count = generalDirty.value.length
    await refresh(); toast.success(`已保存 ${count} 项通用配置`, { description: '立即生效；密钥加密存储不回明文、留空不改' })
  } catch (e) { toast.error('保存失败', { description: errText(e) }) }
  finally { saving.value = '' }
}
const resetTarget = ref<ConfigItem | null>(null)
async function confirmResetItem() {
  const item = resetTarget.value
  if (!item) return
  resetTarget.value = null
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
  $fetch('/api/admin/payment/channels', { method: 'PUT', body: { channel_type: channel, values } })
async function toggleChannel(c: ChannelCard, enabled: boolean) {
  if (busyChannel.value) return
  busyChannel.value = c.channel
  try {
    await putChannel(c.channel, { enabled })
    await refresh(); toast.success(`${c.name}已${enabled ? '启用' : '停用'}，热生效`)
  } catch (e) { toast.error('操作失败', { description: errText(e) }); await refresh() }
  finally { busyChannel.value = '' }
}
/* 渠道表格拖拽排序：拖手柄调整顺序，松手按新顺序落 sort_order（越靠前越大） */
const dragIndex = ref(-1)
const dragOverIndex = ref(-1)
const dragArmed = ref(-1)
const sorting = ref(false)
async function persistOrder(next: ChannelCard[]) {
  const changed = next
    .map((c, i) => ({ c, sort_order: (next.length - i) * 10 }))
    .filter((x) => x.sort_order !== x.c.sort_order)
  if (!changed.length) return
  sorting.value = true
  try {
    for (const x of changed) await putChannel(x.c.channel, { sort_order: x.sort_order })
    await refresh(); toast.success('排序已保存', { description: '拖拽顺序已生效' })
  } catch (e) {
    toast.error('排序保存失败', { description: errText(e) }); await refresh()
  } finally {
    sorting.value = false
  }
}
function onDragStart(i: number, e: DragEvent) {
  dragIndex.value = i
  if (e.dataTransfer) { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(i)) }
}
function onDragOver(i: number, e: DragEvent) {
  e.preventDefault()
  dragOverIndex.value = i
  if (e.dataTransfer) e.dataTransfer.dropEffect = 'move'
}
async function onDrop(i: number) {
  const from = dragIndex.value
  dragIndex.value = -1; dragOverIndex.value = -1; dragArmed.value = -1
  if (from < 0 || from === i || sorting.value) return
  const next = [...channelList.value]
  const [moved] = next.splice(from, 1)
  next.splice(i, 0, moved)
  localOrder.value = next
  await persistOrder(next)
}
function onDragEnd() { dragIndex.value = -1; dragOverIndex.value = -1; dragArmed.value = -1 }
async function moveByKeyboard(i: number, dir: number) {
  const to = i + dir
  if (sorting.value || to < 0 || to >= channelList.value.length) return
  const next = [...channelList.value]
  const [moved] = next.splice(i, 1)
  next.splice(to, 0, moved)
  localOrder.value = next
  await persistOrder(next)
}
function filledLabels(c: ChannelCard): string[] {
  return c.config_entries.filter((e) => String(e.value ?? '').trim() !== '').map((e) => e.label)
}
function usableNote(c: ChannelCard): string {
  if (c.state.available) return '当前可结算'
  if (!c.state.has_adapter) return '当前不可结算：无适配器，仅维护配置'
  if (!c.state.checkout_supported) return `当前不可结算：${c.state.unsupported_reason || '结算方式暂未接通'}`
  if (!c.enabled) return '当前不可结算：渠道未启用'
  if (c.state.missing_count) return `当前不可结算：还缺 ${c.state.missing.join('、')}`
  return '当前不可结算'
}
function callbackAddress(c: ChannelCard): string {
  const v = c.config?.notify_url
  return typeof v === 'string' && !v.includes('*') ? v : ''
}
async function copyText(text: string) {
  try { await navigator.clipboard.writeText(text); toast.success('已复制回调地址') }
  catch { toast.info('复制失败，请手动选中复制') }
}
const deleteTarget = ref<ChannelCard | null>(null)
async function confirmDeleteChannel() {
  const c = deleteTarget.value
  if (!c) return
  deleteTarget.value = null
  busyChannel.value = c.channel
  try {
    await $fetch(`/api/admin/payment/channels?channel_type=${encodeURIComponent(c.channel)}`, { method: 'DELETE' })
    await refresh(); toast.success(`渠道 ${c.name} 已删除`)
  } catch (e) { toast.error('删除失败', { description: errText(e) }) }
  finally { busyChannel.value = '' }
}

/* ---------- 新增 / 编辑表单（正常表单，不写死平台） ---------- */
type ConfigRow = { key: string; value: string | boolean }
const formOpen = ref(false)
const formMode = ref<'create' | 'edit'>('create')
const formOriginalChannel = ref('')
const formOriginalName = ref('')
const formBusy = ref(false)
const form = reactive({
  channel_type: '', custom_channel_type: '', name: '', description: '', checkout_kind: '',
  enabled: false, sort_order: 0, extraText: '{}',
})
const effectiveChannelType = computed(() =>
  (form.channel_type === '__custom' ? form.custom_channel_type : form.channel_type).trim().toLowerCase())
const formCheckoutChoices = computed(() =>
  checkoutChoices.value.filter((o) => o.channel_type === effectiveChannelType.value))
const selectedTemplate = computed(() =>
  channelTemplates.value.find((t) => t.channel_type === effectiveChannelType.value) ?? null)
/* 切换渠道类型重置结算方式为该渠道已接通的默认项，避免无效组合带过去 */
function onChannelTypeChange() {
  form.checkout_kind = form.channel_type === 'wechat' ? 'native_qr'
    : form.channel_type === 'alipay' ? 'official_payment' : ''
  if (form.channel_type === 'wechat' || form.channel_type === 'alipay') {
    if (!form.name.trim() || form.name === '微信支付' || form.name === '支付宝')
      form.name = channelNameOf(form.channel_type)
    const tpl = selectedTemplate.value
    if (tpl) applyTemplate(tpl, true)
  }
}
const configRows = ref<ConfigRow[]>([])
const configTab = ref<'kv' | 'json'>('kv')
const configJsonText = ref('{}')
const isSecretKey = (key: string) => /(secret|private|public_key|password|passwd|token|api_v3_key|api_?key|access_?key)/i.test(key)
/* 配置键一律下划线：旧 camelCase 粘贴进来也归一化展示/保存；微信 API Base 已删除，旧键剥离 */
const CONFIG_KEY_ALIASES: Record<string, string> = {
  apiV3Key: 'api_v3_key', appId: 'app_id', certSerialNo: 'cert_serial_no', serialNo: 'cert_serial_no',
  cert_serial: 'cert_serial_no', mchId: 'mch_id', merchantId: 'mch_id', notifyUrl: 'notify_url',
  platformCertSerialNo: 'platform_cert_serial_no', platformSerial: 'platform_cert_serial_no',
  platform_serial: 'platform_cert_serial_no',
  platformPublicKey: 'platform_public_key', privateKey: 'private_key',
  refund_notifyUrl: 'refund_notify_url', webhookToleranceSeconds: 'webhook_tolerance_seconds',
  gatewayUrl: 'gateway_url', publicKey: 'alipay_public_key', public_key: 'alipay_public_key',
  alipayPublicKey: 'alipay_public_key',
  returnUrl: 'return_url', sellerId: 'seller_id',
}
const REMOVED_CONFIG_KEYS = new Set(['api_base', 'apiBase', 'apiBaseUrl', 'base_url', 'baseUrl'])
function normalizeConfigKey(key: string): string {
  const k = key.trim()
  return CONFIG_KEY_ALIASES[k] ?? k
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1_$2')
    .toLowerCase()
}
function normalizeConfigObject(input: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(input ?? {})) {
    if (REMOVED_CONFIG_KEYS.has(k.trim())) continue
    const key = normalizeConfigKey(k)
    // 规范键非空优先，旧驼峰别名不覆盖
    if (key in out && k.trim() !== key && String(out[key] ?? '').trim() !== '') continue
    out[key] = v
  }
  return out
}
function rowsToConfig(): Record<string, unknown> | null {
  const config: Record<string, unknown> = {}
  for (const row of configRows.value) {
    const rawKey = row.key.trim()
    if (!rawKey) {
      if (String(row.value).trim() !== '') { toast.error('商户参数有未填写标识的行'); return null }
      continue
    }
    if (REMOVED_CONFIG_KEYS.has(rawKey)) continue
    const key = normalizeConfigKey(rawKey)
    if (key in config) { toast.error(`商户参数「${configRowLabel(row)}」重复`); return null }
    config[key] = row.value
  }
  return config
}
/* 商户参数人话名：模板/后端标签优先，通用映射兜底，未知键叫自定义参数 */
function configRowLabel(row: ConfigRow): string {
  const key = normalizeConfigKey(row.key)
  if (!key) return '新参数'
  for (const t of channelTemplates.value) {
    const f = t.fields.find((x) => x.key === key && t.channel_type === effectiveChannelType.value)
    if (f) return f.label
  }
  return configFieldLabels.value[key] ?? '自定义参数'
}
/** 控件类型：后端模板元数据优先，兜底按神泉口径（私钥/公钥/证书文本域，接入方式下拉，沙箱开关，其余普通输入，不用密码框） */
function rowFieldMeta(row: ConfigRow) {
  const key = normalizeConfigKey(row.key)
  for (const t of channelTemplates.value) {
    const f = t.fields.find((x) => x.key === key && t.channel_type === effectiveChannelType.value)
    if (f) return f
  }
  return null
}
function rowInputType(row: ConfigRow): string {
  const meta = rowFieldMeta(row)?.input_type
  if (meta) return meta
  const key = normalizeConfigKey(row.key)
  if (key === 'mode') return 'select'
  if (key === 'sandbox' || typeof row.value === 'boolean') return 'switch'
  if (['private_key', 'platform_public_key', 'alipay_public_key'].includes(key)) return 'textarea'
  return 'input'
}
function sortConfigRows(rows: ConfigRow[]): ConfigRow[] {
  const order = selectedTemplate.value?.fields.map((f) => f.key) ?? []
  return [...rows].sort((a, b) => {
    const ia = order.indexOf(a.key.trim()); const ib = order.indexOf(b.key.trim())
    return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib)
  })
}
const selectedCheckout = computed(() => checkoutOptions.value.find((o) =>
  o.channel_type === effectiveChannelType.value && o.value === form.checkout_kind) ?? null)
const checkoutMismatch = computed(() => {
  const channel_type = effectiveChannelType.value
  if (!form.checkout_kind) return ''
  const choice = checkoutChoices.value.find((o) =>
    o.channel_type === channel_type && o.value === form.checkout_kind)
  if (choice && !choice.supported)
    return `${choice.channel_label}「${choice.label}」暂未接通，保存会被拒绝，请改选已接通的结算方式。`
  if (!choice && (channel_type === 'wechat' || channel_type === 'alipay'))
    return '当前结算方式不属于该渠道，保存会被拒绝，请改选结算方式。'
  return ''
})
const checkoutHint = computed(() => {
  if (checkoutMismatch.value) return checkoutMismatch.value
  if (selectedCheckout.value)
    return `${selectedCheckout.value.description}。必填参数随结算方式确定，下方标 * 的都要填齐才能启用结算。`
  const channel_type = effectiveChannelType.value
  if (!channel_type) return '请先选择渠道类型，结算方式随渠道确定。'
  if (channel_type === 'wechat' || channel_type === 'alipay')
    return '请选择结算方式。'
  return '该渠道暂未接通真实结算，只维护商户参数，收银台不会用它下单。'
})
/* 当前表单还缺哪些必填参数（掩码算已填，空值算缺） */
const missingRequiredLabels = computed(() => {
  const option = selectedCheckout.value
  if (!option) return []
  let config: Record<string, unknown> = {}
  if (configTab.value === 'json') {
    try { config = normalizeConfigObject(JSON.parse(configJsonText.value) ?? {}) } catch { return [] }
  } else {
    for (const row of configRows.value) {
      const rawKey = row.key.trim()
      if (rawKey && !REMOVED_CONFIG_KEYS.has(rawKey)) config[normalizeConfigKey(rawKey)] = row.value
    }
  }
  return option.required_fields
    .filter((key) => {
      const v = config[key]
      return v === undefined || v === null || String(v).trim() === ''
    })
    .map((key) => configRowLabel({ key, value: '' }))
})
/* 自动带入微信/支付宝参数项：只补齐缺少的参数，已填写（含掩码）不覆盖，不设填充按钮 */
function applyTemplate(template: ChannelTemplate, silent = false) {
  let current: Record<string, unknown> = {}
  if (configTab.value === 'json') {
    try {
      const parsed = JSON.parse(configJsonText.value)
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('x')
      current = normalizeConfigObject(parsed)
    } catch { toast.error('商户参数 JSON 不合法，请先修正'); return }
  } else {
    const config = rowsToConfig()
    if (!config) return
    current = config
  }
  const merged: Record<string, unknown> = {}
  let added = 0
  for (const field of template.fields) {
    const existing = current[field.key]
    const hasValue = existing !== undefined && existing !== null && String(existing).trim() !== ''
    merged[field.key] = hasValue ? existing : field.default_value
    if (!hasValue && (field.default_value !== '' || !(field.key in current))) added++
  }
  for (const [key, value] of Object.entries(current))
    if (!(key in merged)) merged[key] = value
  // 神泉表单顺序（模板字段在前，自定义参数在后；JSON 与逐项填写同序）
  form.channel_type = template.channel_type
  form.checkout_kind = template.checkout_kind
  if (template.channel_type === 'alipay' && 'mode' in merged)
    merged.mode = form.checkout_kind === 'face_to_face' ? 'face_to_face' : 'official'
  if (!form.name.trim()) form.name = template.name
  if (!form.description.trim()) form.description = template.description
  if (configTab.value === 'json') {
    configJsonText.value = JSON.stringify(merged, null, 2)
  } else {
    configRows.value = Object.entries(merged).map(([key, value]) => ({
      key, value: typeof value === 'boolean' ? value : String(value ?? ''),
    }))
  }
  if (!silent) toast.success(`已带入${template.channel_label}参数项`, {
    description: added ? `补齐 ${added} 项参数，已填写的内容未覆盖` : '参数已齐全，已填写的内容未覆盖',
  })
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
      const normalized = normalizeConfigObject(parsed)
      // 嵌套对象/数组表单模式承载不了：留在 JSON 模式，避免 String() 把值丢成 [object Object]
      if (Object.values(normalized).some((v) => v !== null && typeof v === 'object')) {
        toast.error('商户参数含嵌套对象/数组，表单模式无法承载，请留在 JSON 模式编辑')
        return
      }
      const rows = sortConfigRows(Object.entries(normalized).map(([key, value]) => ({
        key, value: typeof value === 'boolean' ? value : String(value ?? ''),
      })))
      configRows.value = rows.length ? rows : [{ key: '', value: '' }]
    } catch { toast.error('商户参数 JSON 不合法，修正后再切换'); return }
  }
  configTab.value = tab
}
function openCreate() {
  formMode.value = 'create'; formOriginalChannel.value = ''; formOriginalName.value = ''
  Object.assign(form, { channel_type: '', custom_channel_type: '', name: '', description: '', checkout_kind: '', enabled: false, sort_order: channelList.value.length ? Math.min(...channelList.value.map((c) => c.sort_order)) - 10 : 0, extraText: '{}' })
  configRows.value = [{ key: '', value: '' }]
  configTab.value = 'kv'; configJsonText.value = '{}'; formOpen.value = true
}
function openEdit(c: ChannelCard) {
  formMode.value = 'edit'; formOriginalChannel.value = c.channel; formOriginalName.value = c.name
  Object.assign(form, {
    channel_type: c.channel_type === 'wechat' || c.channel_type === 'alipay' ? c.channel_type : '__custom',
    custom_channel_type: c.channel_type === 'wechat' || c.channel_type === 'alipay' ? '' : c.channel_type,
    name: c.name, description: c.description,
    checkout_kind: c.checkout_kind, enabled: c.enabled, sort_order: c.sort_order,
    extraText: JSON.stringify(c.extra ?? {}, null, 2),
  })
  const rows: ConfigRow[] = c.config_entries.map((e) => ({ key: e.key, value: e.value }))
  const tpl = channelTemplates.value.find((x) => x.channel_type === c.channel_type)
  for (const f of tpl?.fields ?? [])
    if (!rows.some((r) => r.key === f.key)) rows.push({ key: f.key, value: f.default_value })
  configRows.value = rows.length ? sortConfigRows(rows) : [{ key: '', value: '' }]
  configTab.value = 'kv'; configJsonText.value = JSON.stringify(c.config ?? {}, null, 2)
  formOpen.value = true
}
async function saveChannelForm() {
  if (formBusy.value) return
  const channel_type = effectiveChannelType.value
  if (!form.name.trim()) { toast.error('渠道名称必填'); return }
  if (!channel_type) { toast.error('渠道类型必填，请先选择渠道类型'); return }
  if ((channel_type === 'wechat' || channel_type === 'alipay') && !form.checkout_kind) {
    toast.error('结算方式必填'); return
  }
  if (checkoutMismatch.value) { toast.error(checkoutMismatch.value); return }
  let config: Record<string, unknown> | null
  if (configTab.value === 'json') {
    try {
      const parsed = JSON.parse(configJsonText.value)
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('x')
      config = normalizeConfigObject(parsed)
    } catch { toast.error('商户参数 JSON 不合法'); return }
  } else {
    config = rowsToConfig()
    if (!config) return
  }
  let extra: unknown
  try {
    extra = JSON.parse(form.extraText || '{}')
    if (!extra || typeof extra !== 'object' || Array.isArray(extra)) throw new Error('x')
    extra = normalizeConfigObject(extra as Record<string, unknown>)
  } catch { toast.error('扩展数据必须是 JSON 对象'); return }
  if (channel_type === 'alipay' && config && 'mode' in config)
    config.mode = form.checkout_kind === 'face_to_face' ? 'face_to_face' : 'official'
  const values = {
    channel_type, name: form.name.trim(), description: form.description.trim(),
    checkout_kind: form.checkout_kind.trim(), enabled: form.enabled,
    sort_order: Number(form.sort_order) || 0, config, extra,
  }
  formBusy.value = true
  try {
    if (formMode.value === 'create') {
      await $fetch('/api/admin/payment/channels', { method: 'POST', body: { channel_type, values } })
      toast.success(`渠道 ${values.name || channel_type} 已新增，热生效`)
    } else {
      await putChannel(formOriginalChannel.value, values)
      toast.success(`渠道 ${values.name || channel_type} 已保存，热生效`)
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
</script>

<template>
  <div class="pay">
    <header class="pay-head">
      <div>
        <p class="pay-label">支付管理</p>
        <h1 class="pay-title">支付配置</h1>
        <p class="pay-lead">支付渠道与商户参数在这里维护，整段加密保存、密钥脱敏回显，保存即热生效。结算方式决定收银台怎么收款（扫码或跳转）以及要填齐哪些参数；未接通结算的渠道只维护参数、不会假装可用。订单与退款在「权益与订单」页。</p>
      </div>
      <div class="pay-actions">
        <Button variant="outline" @click="openJson"><Braces />JSON 导入/导出</Button>
        <Button @click="openCreate"><Plus />新增渠道</Button>
      </div>
    </header>

    <section class="pay-card">
      <header class="pay-card__head pay-card__head--row">
        <h2>通用配置</h2>
        <span v-if="data?.general_summary" class="pay-tag is-ok">{{ data.general_summary.summary }}</span>
        <span class="pay-desc pay-desc--inline">统一收银台、真实支付、模拟支付（仅非生产，生产强制关）、订单超时、退款审核与支付事件等通用设置；用户侧手工支付已删除，后台只保留管理员赠予/补开。</span>
        <Button class="pay-save" size="sm" :disabled="saving === 'general' || !generalDirty.length" @click="saveGeneral">
          <Loader2 v-if="saving === 'general'" class="animate-spin" />{{ saving === 'general' ? '保存中…' : `保存通用配置${generalDirty.length ? `（${generalDirty.length}）` : ''}` }}
        </Button>
      </header>
      <div v-for="item in generalItems" :key="item.key" class="pay-row" :class="{ 'is-dirty': isDirty(item) }">
        <div class="pay-meta">
          <div class="pay-row__title">
            <Label :for="`pay-${item.key}`" class="pay-row__label">{{ item.label }}</Label>
            <span class="pay-tag is-ok">立即生效</span>
            <span v-if="item.type === 'secret'" class="pay-tag">密钥</span>
            <span v-if="item.type === 'secret' && !item.configured" class="pay-tag is-warn">未配置</span>
          </div>
          <p class="pay-desc">{{ item.description }}</p>
          
          <p v-if="item.decrypt_error" class="pay-err">已保存的敏感值无法解密，请重新填写。</p>
        </div>
        <div class="pay-control">
          <span v-if="item.type === 'boolean'" class="pay-switch">
            <Switch :id="`pay-${item.key}`" :model-value="drafts[item.key] === true" :aria-label="item.label" @update:model-value="drafts[item.key] = $event" />
            <span>{{ drafts[item.key] === true ? '开启' : '关闭' }}</span>
          </span>
          <Input v-else-if="item.type === 'secret'" type="text" :id="`pay-${item.key}`" v-model="drafts[item.key]" autocomplete="off"
            :placeholder="item.decrypt_error ? '无法解密，请重新填写' : item.configured ? '已配置，留空不改' : '未配置'" />
          <Input v-else-if="item.type === 'number'" type="number" :id="`pay-${item.key}`" v-model.number="drafts[item.key]"
            :min="item.min ?? undefined" :max="item.max ?? undefined" step="1" :placeholder="item.placeholder ?? undefined" />
          <Input v-else :id="`pay-${item.key}`" v-model="drafts[item.key]" :placeholder="item.placeholder ?? undefined" />
          <Button v-if="item.has_db_value" variant="ghost" size="sm" class="pay-reset" :disabled="resetting === item.key" @click="resetTarget = item">
            <Loader2 v-if="resetting === item.key" class="animate-spin" /><RotateCcw v-else />恢复默认
          </Button>
        </div>
      </div>
    </section>

    <section class="pay-card">
      <header class="pay-card__head pay-card__head--row">
        <h2>支付渠道</h2>
        <span class="pay-tag">{{ channelList.length }} 个</span>
        <span class="pay-desc pay-desc--inline">拖拽左侧手柄调整顺序，松手即保存；启停即时保存，其余点编辑修改。</span>
      </header>
      <div v-if="!channelList.length" class="pay-empty">暂无渠道，点「新增渠道」添加。</div>
      <div v-else class="pay-table-wrap">
        <table class="pay-table">
          <thead>
            <tr><th class="pay-th-sort">排序</th><th>渠道</th><th class="pay-th-checkout">结算方式</th><th class="pay-th-enable">启用</th><th class="pay-th-ops">操作</th></tr>
          </thead>
          <tbody>
            <tr
              v-for="(c, i) in channelList"
              :key="c.channel"
              :draggable="dragArmed === i"
              :class="{ 'is-dragging': dragIndex === i, 'is-drag-over': dragOverIndex === i && dragIndex !== i }"
              @dragstart="onDragStart(i, $event)"
              @dragover="onDragOver(i, $event)"
              @drop.prevent="onDrop(i)"
              @dragend="onDragEnd"
            >
              <td>
                <button
                  type="button"
                  class="pay-drag"
                  :disabled="sorting"
                  :aria-label="`拖拽调整${c.name}顺序，也可用上下方向键`"
                  title="拖拽排序"
                  @pointerdown="dragArmed = i"
                  @pointerup="dragArmed = -1"
                  @keydown.up.prevent="moveByKeyboard(i, -1)"
                  @keydown.down.prevent="moveByKeyboard(i, 1)"
                ><GripVertical /></button>
              </td>
              <td>
        <div class="pay-channel__main">
          <div class="pay-channel__title">
            <strong>{{ c.name }}</strong>
            <span class="pay-tag" :class="c.enabled ? 'is-ok' : ''">{{ c.enabled ? '已启用' : '未启用' }}</span>
            <span v-if="!c.state.has_adapter" class="pay-tag">无适配器</span>
            <span v-else-if="!c.state.checkout_supported" class="pay-tag is-warn">尚未接通</span>
            <span v-else class="pay-tag is-ok">已接通</span>
            <span v-if="c.state.missing_count" class="pay-tag is-warn">缺 {{ c.state.missing_count }} 项：{{ c.state.missing.join('、') }}</span>
            <span v-else-if="c.state.checkout_supported" class="pay-tag is-ok">必填参数齐全</span>
            <span v-if="c.decrypt_error" class="pay-tag is-warn">商户参数解密失败（已回落旧配置）</span>
          </div>
          <p v-if="c.description" class="pay-desc">{{ c.description }}</p>
          <p class="pay-desc">{{ usableNote(c) }}</p>
          <p v-if="callbackAddress(c)" class="pay-desc pay-notify">
            回调地址：<span class="pay-mono">{{ callbackAddress(c) }}</span>
            <Button variant="ghost" size="sm" aria-label="复制回调地址" @click="copyText(callbackAddress(c))"><Copy /></Button>
          </p>
        </div>
              </td>
              <td>
                <p class="pay-checkout">{{ c.checkout_label || '未设置结算方式' }}</p>
                <p class="pay-desc">已填参数：{{ filledLabels(c).length ? filledLabels(c).join('、') : '暂未填写' }}</p>
              </td>
              <td>
                <span class="pay-enable">
                  <Switch :model-value="c.enabled" :disabled="busyChannel === c.channel"
                    :aria-label="`${c.name}启用开关`" @update:model-value="toggleChannel(c, $event === true)" />
                  <span>{{ c.enabled ? '启用' : '停用' }}</span>
                </span>
              </td>
              <td>
                <div class="pay-channel__ops">
                  <Button variant="ghost" size="sm" @click="openEdit(c)"><Pencil />编辑</Button>
                  <Button variant="ghost" size="sm" class="pay-danger" :disabled="busyChannel === c.channel" @click="deleteTarget = c"><Trash2 />删除</Button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <AdminDialog
      v-model:open="formOpen"
      size="lg"
      :title="formMode === 'create' ? '新增渠道' : `编辑渠道 · ${formOriginalName}`"
      description="结算方式决定收银台怎么收款与必填参数；商户参数整段加密保存，密钥掩码回显、留掩码不改。"
    >
        <div class="pay-form">
          <label class="pay-field"><span>渠道名称<span class="pay-req"> *</span></span><Input v-model="form.name" placeholder="如 微信支付" /></label>
          <label class="pay-field">
            <span>渠道类型<span class="pay-req"> *</span></span>
            <select v-model="form.channel_type" class="pay-select" aria-label="渠道类型" @change="onChannelTypeChange">
              <option value="">请选择渠道类型</option>
              <option value="wechat">微信支付</option>
              <option value="alipay">支付宝</option>
              <option value="__custom">其他渠道（只维护配置）</option>
            </select>
            <template v-if="form.channel_type === '__custom'">
              <span>渠道标识<span class="pay-req"> *</span></span>
              <Input v-model="form.custom_channel_type" placeholder="填写英文标识" aria-label="自定义渠道标识" />
            </template>
            <small>切换渠道类型会重置结算方式为该渠道已接通的默认项。</small>
          </label>
          <label class="pay-field"><span>描述</span><Input v-model="form.description" placeholder="给自己看的备注" /></label>
          <label class="pay-field">
            <span>结算方式<span class="pay-req"> *</span></span>
            <select v-model="form.checkout_kind" class="pay-select" aria-label="结算方式" :disabled="!effectiveChannelType">
              <option value="">{{ effectiveChannelType ? '请选择结算方式' : '先选渠道类型' }}</option>
              <option v-for="o in formCheckoutChoices" :key="`${o.channel_type}-${o.value}`" :value="o.value">
                {{ o.label }}{{ o.supported ? '' : '（暂未接通）' }}
              </option>
              <option v-if="form.checkout_kind && !formCheckoutChoices.some((o) => o.value === form.checkout_kind)" :value="form.checkout_kind">
                不受支持的结算方式（请改选）
              </option>
            </select>
            <small :class="{ 'pay-err': checkoutMismatch }">{{ checkoutHint }}</small>
          </label>
          <div class="pay-field">
            <span>状态</span>
            <div class="pay-switch-row" role="radiogroup" aria-label="状态">
              <label class="pay-radio"><input v-model="form.enabled" type="radio" :value="true" />启用</label>
              <label class="pay-radio"><input v-model="form.enabled" type="radio" :value="false" />禁用</label>
            </div>
          </div>
        </div>
        <div class="pay-config-head">
          <h3>渠道配置</h3>
          <div class="pay-tabs">
            <Button variant="outline" size="sm" :class="{ 'is-active': configTab === 'kv' }" @click="switchConfigTab('kv')">表单模式</Button>
            <Button variant="outline" size="sm" :class="{ 'is-active': configTab === 'json' }" @click="switchConfigTab('json')">JSON模式</Button>
          </div>
        </div>
        <p v-if="!effectiveChannelType" class="pay-empty">请先选择渠道类型，再填写渠道配置。</p>
        <template v-else>
        <p class="pay-desc">参数整段加密保存；密钥回显掩码，留掩码不改、删行清空。</p>
        <p v-if="selectedCheckout && missingRequiredLabels.length" class="pay-err">
          按「{{ selectedCheckout.label }}」还缺必填：{{ missingRequiredLabels.join('、') }}。填齐并启用后收银台才能用这个渠道收款。
        </p>
        <p v-else-if="selectedCheckout" class="pay-desc">「{{ selectedCheckout.label }}」的必填参数已齐全。</p>
        <div v-if="configTab === 'kv'" class="pay-kv">
          <div v-for="(row, i) in configRows" :key="i" class="pay-kv__row">
            <span class="pay-kv__label">
              {{ configRowLabel(row) }}<span v-if="selectedCheckout?.required_fields.includes(normalizeConfigKey(row.key))" class="pay-req"> *</span>
            </span>
            <Input v-if="configRowLabel(row) === '自定义参数' || !row.key.trim()" v-model="row.key" placeholder="参数标识（自定义参数填英文键）" aria-label="参数标识" />
            <select v-if="rowInputType(row) === 'select'" v-model="row.value" class="pay-select" aria-label="接入方式">
              <option value="official">官方支付</option>
              <option value="face_to_face">当面付</option>
            </select>
            <div v-else-if="rowInputType(row) === 'switch'" class="pay-switch-row">
              <Switch :model-value="row.value === true" :aria-label="configRowLabel(row)" @update:model-value="row.value = $event === true" />
              <span>{{ row.value === true ? '开' : '关' }}</span>
            </div>
            <textarea v-else-if="rowInputType(row) === 'textarea'" v-model="row.value" class="pay-textarea" :rows="rowFieldMeta(row)?.rows ?? 4" spellcheck="false" autocomplete="off" :placeholder="rowFieldMeta(row)?.placeholder ?? `请输入${configRowLabel(row)}`" :aria-label="configRowLabel(row)" />
            <Input v-else v-model="row.value" type="text" :maxlength="rowFieldMeta(row)?.maxlength ?? undefined" autocomplete="off" :placeholder="rowFieldMeta(row)?.placeholder ?? `请输入${configRowLabel(row)}`" :aria-label="configRowLabel(row)" />
            <Button variant="ghost" size="sm" aria-label="删除该行" @click="configRows.splice(i, 1)"><Trash2 /></Button>
          </div>
          <Button variant="outline" size="sm" @click="configRows.push({ key: '', value: '' })"><Plus />添加参数</Button>
        </div>
        <div v-else class="pay-json-editor"><JsonConfigEditor v-model="configJsonText" filename="payment-channel-config.json" /></div>
        </template>
        <label class="pay-field">
          <span>扩展数据（高级，JSON 对象）</span>
          <textarea v-model="form.extraText" class="pay-textarea" rows="3" spellcheck="false" />
        </label>
      <template #footer>
        <Button variant="outline" @click="formOpen = false">取消</Button>
        <Button :disabled="formBusy" @click="saveChannelForm">
          <Loader2 v-if="formBusy" class="animate-spin" /><Save v-else />
          {{ formMode === 'create' ? '新增并生效' : '保存并生效' }}
        </Button>
      </template>
    </AdminDialog>

    <AdminDialog
      v-model:open="jsonOpen"
      size="xl"
      title="支付配置 JSON"
      description="整份支付配置的导入导出：导出时密钥为掩码；导入先预览差异，掩码或留空保留原密钥，确认后加密保存并记审计。"
    >
        <div class="pay-json-editor"><JsonConfigEditor v-model="jsonText" filename="official-payment-config.json" /></div>
        <label class="pay-reason"><span>导入原因<span class="pay-req"> *</span>（记审计）</span><Input v-model="jsonReason" /></label>
        <ul v-if="preview" class="pay-diff">
          <li v-for="e in preview.entries" :key="e.key">
            <span class="pay-tag" :class="e.action === 'update' ? 'is-ok' : ''">{{ e.secret && e.action === 'update' ? '将更新密钥' : ACTION_LABEL[e.action] }}</span>
            <span>{{ e.label }}</span>
            <span v-if="!e.secret && e.action === 'update'" class="pay-diff__vals">{{ e.current }} → {{ e.next }}</span>
          </li>
        </ul>
      <template #footer>
        <Button variant="outline" @click="jsonOpen = false">关闭</Button>
        <Button variant="outline" :disabled="jsonBusy" @click="previewJson">预览差异</Button>
        <Button :disabled="jsonBusy || !preview || jsonText !== previewedText" @click="importJson">确认导入</Button>
      </template>
    </AdminDialog>

    <AdminConfirmDialog
      :open="!!resetTarget"
      :title="`恢复「${resetTarget?.label ?? ''}」到默认值？`"
      description="将删除后台保存的值，回到默认值或环境回落，保存即热生效。"
      confirm-text="恢复默认"
      @update:open="(v: boolean) => { if (!v) resetTarget = null }"
      @confirm="confirmResetItem"
    />

    <AdminConfirmDialog
      :open="!!deleteTarget"
      :title="`删除渠道「${deleteTarget?.name ?? ''}」？`"
      description="商户参数将一并移除，记审计，删除后不可恢复。"
      confirm-text="删除渠道"
      destructive
      @update:open="(v: boolean) => { if (!v) deleteTarget = null }"
      @confirm="confirmDeleteChannel"
    />
  </div>
</template>

<style scoped>
.pay { display: flex; flex-direction: column; gap: 20px; font-size: 14px; line-height: 1.6; }
.pay-head { display: flex; align-items: flex-end; justify-content: space-between; gap: 24px; flex-wrap: wrap; }
.pay-label { margin: 0 0 8px; font: 500 10px/1 var(--font-mono); letter-spacing: 2px; color: var(--adm-accent, #ff4d2e); }
.pay-title { margin: 0; font: 600 28px/1.15 var(--font-display); color: var(--adm-ink, #ebf0f5); }
.pay-lead { margin: 8px 0 0; max-width: 72ch; font-size: 13px; color: var(--adm-ink-dim3, #67717f); }
.pay-actions { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.pay-tag { display: inline-flex; align-items: center; height: 22px; padding: 0 9px; border: 1px solid transparent; background: rgba(127,127,127,.09); border-radius: 999px; font-size: 11.5px; line-height: 1.5; color: var(--adm-ink-dim3, #67717f); }
.pay-tag.is-ok { color: var(--adm-ok, #4ade80); }
.pay-card { border: 1px solid var(--adm-line5, #232a35); border-radius: 14px; background: var(--adm-surface, #0d1015); overflow: hidden; min-width: 0; }
.pay-card__head { padding: 16px 16px 8px; }
.pay-card__head--row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.pay-card__head--row h2 { margin: 0; font-size: 14px; font-weight: 600; color: var(--adm-ink, #ebf0f5); }
.pay-desc--inline { margin: 0; }
.pay-save { margin-left: auto; }
.pay-row__title { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.pay-switch { display: inline-flex; align-items: center; gap: 8px; height: 36px; font-size: 12px; color: var(--adm-ink-dim3, #67717f); }
.pay-card__title { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.pay-card__title h2 { margin: 0; font-size: 14px; font-weight: 600; color: var(--adm-ink, #ebf0f5); }
.pay-row { display: grid; grid-template-columns: minmax(220px,1fr) minmax(260px,420px); gap: 8px 16px; padding: 12px 16px; align-items: start; }
.pay-row + .pay-row { border-top: 1px solid color-mix(in srgb, var(--adm-line5, #232a35) 45%, transparent); }
.pay-row.is-dirty { background: rgba(255,77,46,.04); }
.pay-row__label { font-size: 13px; font-weight: 550; color: var(--adm-ink, #ebf0f5); }
.pay-desc { margin: 4px 0 0; font-size: 12.5px; color: var(--adm-ink-dim3, #67717f); max-width: 68ch; }
.pay-tags { display: flex; gap: 10px; margin: 8px 0 0; font-size: 11.5px; color: var(--adm-ink-dim4, #5c6572); }
.pay-tags code { font-family: var(--font-mono); font-size: 11px; }
.pay-err { margin: 6px 0 0; font-size: 12px; color: var(--adm-accent-soft-ink, #ff8a76); }
.pay-control { display: flex; flex-direction: column; align-items: stretch; gap: 8px; min-width: 0; }
.pay-reset { align-self: flex-end; }
/* 弹窗走公共 AdminDialog/AdminConfirmDialog：单滚动、标题字号与亮暗主题统一。 */
.pay-req { color: var(--destructive, #ff5a4a); }
.pay-reason { display: flex; flex-direction: column; gap: 6px; font-size: 12.5px; color: var(--adm-ink-muted, #a3adbb); }
.pay-diff { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
.pay-diff li { display: flex; flex-wrap: wrap; gap: 6px 10px; align-items: center; padding: 8px 0; font-size: 12.5px; color: var(--adm-ink-muted, #a3adbb); }
.pay-diff code { font-family: var(--font-mono); font-size: 11px; }
@media (max-width: 1100px) { .pay-row { grid-template-columns: 1fr; } }
/* JsonConfigEditor 主题适配：颜色走 --adm-*，弹窗根节点带主题后亮暗自动跟随。 */
.pay-json-editor :deep(.bg-white\/55) { background: var(--adm-surface3, #10141a); color: var(--adm-ink, #ebf0f5); border-color: var(--adm-line5, #232a35); }
.pay-json-editor :deep(.bg-background\/60) { background: var(--adm-surface4, #10151c); }
.pay-json-editor :deep(.bg-muted\/35) { background: var(--adm-mutedbg, #161c24); }
.pay-json-editor :deep(.bg-muted\/30) { background: var(--adm-mutedbg2, #171d26); }
.pay-json-editor :deep(textarea) { color: var(--adm-ink, #ebf0f5); caret-color: var(--adm-ink, #ebf0f5); }
.pay-json-editor :deep(.h-\[420px\]) { height: min(420px, 44svh); min-height: 240px; }
.pay-json-editor :deep(.w-44) { width: min(11rem, 42vw); }
.pay-json-editor :deep(.text-emerald-700) { color: #34d399; }
.pay-json-editor :deep(.text-sky-700) { color: #38bdf8; }
.pay-json-editor :deep(.text-amber-700) { color: #fbbf24; }
.pay-json-editor :deep(.bg-background\/70) { background: var(--adm-surface4, #10151c); border-color: var(--adm-line5, #232a35); }
.pay-json-editor :deep(input) { background: var(--adm-surface4, #10151c); color: var(--adm-ink, #ebf0f5); border-color: var(--adm-line5, #232a35); }

.pay-tag.is-warn { color: var(--adm-accent-soft-ink, #ff8a76); }
.pay-empty { padding: 8px 16px 16px; color: var(--adm-ink-dim3, #67717f); font-size: 13px; }
.pay-channel { display: flex; align-items: flex-start; justify-content: space-between; gap: 18px; padding: 12px 16px; flex-wrap: wrap; }
.pay-channel__main { min-width: 0; flex: 1 1 420px; }
.pay-channel__title { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; color: var(--adm-ink, #ebf0f5); }
.pay-channel__ops { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.pay-form { display: grid; grid-template-columns: 1fr; gap: 14px; }
.pay-field { display: flex; flex-direction: column; gap: 6px; font-size: 12.5px; color: var(--adm-ink-muted, #a3adbb); min-width: 0; }
.pay-field--wide { grid-column: 1 / -1; }
.pay-field small { color: var(--adm-ink-dim4, #5c6572); font-size: 11.5px; }
.pay-switch-row { display: flex; align-items: center; gap: 10px; min-height: 36px; font-size: 12.5px; color: var(--adm-ink-muted, #a3adbb); }
.pay-config-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.pay-config-head h3 { margin: 0; font-size: 14px; font-weight: 600; color: var(--adm-ink, #ebf0f5); }
.pay-tabs { display: flex; gap: 8px; }
.pay-tabs .is-active { border-color: var(--adm-accent, #ff4d2e); color: var(--adm-accent, #ff4d2e); }
.pay-kv { display: flex; flex-direction: column; gap: 8px; align-items: flex-start; }
.pay-kv__row { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 6px 8px; width: 100%; align-items: center; }
.pay-kv__label { grid-column: 1 / -1; }
.pay-kv__label { font-size: 12.5px; color: var(--adm-ink-muted, #a3adbb); }
.pay-kv__label em { font-style: normal; margin-left: 6px; font-size: 11px; color: var(--adm-accent, #ff4d2e); }
.pay-select { width: 100%; box-sizing: border-box; height: 36px; padding: 0 10px; border: 1px solid var(--adm-line5, #232a35); border-radius: 8px; background: transparent; color: var(--adm-ink, #ebf0f5); font-size: 14px; }
.pay-select option { color: #111; }
.pay-radio { display: inline-flex; align-items: center; gap: 6px; cursor: pointer; }
.pay-textarea { width: 100%; box-sizing: border-box; padding: 8px 10px; border: 1px solid var(--adm-line5, #232a35); border-radius: 8px; background: transparent; color: var(--adm-ink, #ebf0f5); font-family: var(--font-mono); font-size: 12px; }
.pay-enable { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: var(--adm-ink-dim3, #67717f); }
.pay-table-wrap { overflow-x: auto; }
.pay-table { width: 100%; min-width: 820px; border-collapse: collapse; text-align: left; }
.pay-table th { padding: 8px 12px 8px 0; border-bottom: 1px solid color-mix(in srgb, var(--adm-line5, #232a35) 55%, transparent); font-size: 12px; font-weight: 500; color: var(--adm-ink-dim3, #67717f); }
.pay-table th:first-child, .pay-table td:first-child { padding-left: 16px; }
.pay-table th:last-child, .pay-table td:last-child { padding-right: 16px; }
.pay-table td { padding: 12px 12px 12px 0; vertical-align: top; }
.pay-th-sort { width: 52px; } .pay-th-checkout { width: 240px; } .pay-th-enable { width: 92px; } .pay-th-ops { width: 150px; }
.pay-table tr.is-dragging { opacity: .5; } .pay-table tr.is-drag-over td { background: rgba(255,255,255,.04); }
.pay-drag { display: flex; width: 32px; height: 32px; align-items: center; justify-content: center; border: 0; border-radius: 8px; background: transparent; color: var(--adm-ink-dim3, #67717f); cursor: grab; }
.pay-drag:active { cursor: grabbing; } .pay-drag:hover { background: rgba(255,255,255,.06); } .pay-drag:disabled { cursor: not-allowed; opacity: .4; }
.pay-drag svg { width: 16px; height: 16px; }
.pay-checkout { margin: 0; font-size: 13px; color: var(--adm-ink, #ebf0f5); }
.pay-danger { color: var(--adm-accent-soft-ink, #ff8a76); }
.pay-notify { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.pay-mono { font-family: var(--font-mono); font-size: 11.5px; word-break: break-all; }
.pay-tabs .is-active { background: rgba(255,77,46,.1); }
</style>

