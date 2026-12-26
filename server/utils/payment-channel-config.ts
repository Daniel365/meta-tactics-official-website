import type { DatabaseSync } from 'node:sqlite'
import { useDb } from './db'
import {
  cfgValue,
  decryptConfigSecret,
  encryptConfigSecret,
  getConfigDef,
  maskConfigSecret,
  validateConfigValue,
  writeConfigAudit,
} from './config'

/**
 * 支付渠道配置专用表 payment_channel_configs（与元弈梦媒 / 元弈网关同一 schema，
 * 方便三端同步；形态参考神泉 PaymentChannelConfig，只学形态不抄代码）。
 *
 * 通用渠道维护，不写死平台：channel_type / checkout_kind 自由填写（后台表单维护，
 * 下拉只是建议），一行一渠道，app_code='official' + channel_type 唯一；
 * status 1 启用 / 0 禁用，sort_order 数值越大越靠前，name/description 进主表（不建翻译表），
 * 商户参数整段 JSON 以现有配置中心主密钥 AES-256-GCM 加密存 config_encrypted，
 * extra 存扩展 JSON。主密钥机制不变（.data/config-master.key 自动生成 0600，
 * 备份 DB 须连密钥文件一起带走）。
 *
 * wechat/alipay 只是迁移进来的两行数据：首次建表时把配置中心旧键
 * payment.wechat.* 与 payment.alipay.* 现值迁入（密钥加密搬运、绝不回传明文），
 * 迁移只跑一次（settings 标记），此后删行/改名不复活；读表优先，旧键仅在整段
 * 解密失败时双读回落一版。运行时适配器按 channel_type 匹配已有实现
 * （wechat Native / alipay 跳转），未知渠道只维护配置、明示无适配器、不假装可用。
 * 通用项（手工开通 / 事件密钥）仍归配置中心。
 */

export const PAYMENT_CHANNEL_APP_CODE = 'official'
/** channel_type 自由填写，不锁枚举；只要求是可作标识的 slug */
export type PaymentChannelType = string
export type PaymentChannelConfigValue = string | number | boolean

/** 已有运行时适配器的渠道（其余渠道只维护配置） */
export const PAYMENT_ADAPTER_CHANNELS = ['wechat', 'alipay'] as const
export const hasPaymentAdapter = (channel: string) =>
  (PAYMENT_ADAPTER_CHANNELS as readonly string[]).includes(channel)

/** 迁移种子与旧键字段元数据（仅 wechat/alipay 两行历史数据用，不限制新渠道） */
const LEGACY_CHANNEL_META: Record<string, {
  name: string
  description: string
  checkout_kind: string
  sort_order: number
  fields: string[]
}> = {
  wechat: {
    name: '微信支付',
    description: 'Native 扫码支付商户参数',
    checkout_kind: 'native_qr',
    sort_order: 20,
    // 神泉 console 表单顺序
    fields: [
      'app_id', 'mch_id', 'cert_serial_no', 'api_v3_key', 'private_key',
      'platform_public_key', 'platform_cert_serial_no', 'notify_url',
      'refund_notify_url', 'webhook_tolerance_seconds',
    ],
  },
  alipay: {
    name: '支付宝',
    description: '电脑网站支付商户参数',
    checkout_kind: 'official_payment',
    sort_order: 10,
    // 神泉 console 表单顺序（沙箱/卖家编号为本端附加项，排最后）
    fields: [
      'mode', 'app_id', 'private_key', 'alipay_public_key', 'gateway_url',
      'notify_url', 'return_url', 'sandbox', 'seller_id',
    ],
  },
}


/** 商户参数人话标签：后台只展示中文名，不展示英文键名（键名只留在 JSON 里） */
const CONFIG_FIELD_LABELS: Record<string, string> = {
  app_id: 'App ID', mch_id: '商户号', merchant_id: '商户号',
  api_v3_key: 'API v3 Key', api_key: '接口密钥', access_key: '访问密钥',
  private_key: '商户私钥', alipay_public_key: '支付宝公钥',
  platform_public_key: '平台公钥 / 证书', platform_cert_serial_no: '平台证书序列号',
  cert_serial_no: '商户证书序列号', notify_url: '支付回调地址',
  return_url: '同步返回地址', seller_id: '卖家编号',
  sandbox: '沙箱模式', secret: '密钥', client_id: '客户端编号',
  client_secret: '客户端密钥', token: '访问令牌', webhook_url: '回调地址',
  gateway_url: '网关地址',
  refund_notify_url: '退款回调地址', webhook_tolerance_seconds: '回调容差（秒）',
  mode: '接入方式', sign_type: '签名方式',
}
/**
 * 配置键一律 snake_case 且三端 canonical 对齐（cert_serial_no /
 * platform_cert_serial_no / alipay_public_key）：历史 camelCase 与旧 snake 键
 * （cert_serial / platform_serial / public_key）只作读入兼容，归一化后保存/导出只写 canonical。微信 API Base 地址已删除（运行时用官方默认
 * https://api.mch.weixin.qq.com，不再配置），存量旧键读入即剥离、不回写。
 */
const CONFIG_KEY_ALIASES: Record<string, string> = {
  apiV3Key: 'api_v3_key', appId: 'app_id',
  certSerialNo: 'cert_serial_no', serialNo: 'cert_serial_no', cert_serial: 'cert_serial_no',
  mchId: 'mch_id', merchantId: 'mch_id', notifyUrl: 'notify_url',
  platformCertSerialNo: 'platform_cert_serial_no', platformSerial: 'platform_cert_serial_no',
  platform_serial: 'platform_cert_serial_no',
  platformPublicKey: 'platform_public_key',
  privateKey: 'private_key', refundNotifyUrl: 'refund_notify_url',
  webhookToleranceSeconds: 'webhook_tolerance_seconds',
  gatewayUrl: 'gateway_url', publicKey: 'alipay_public_key', public_key: 'alipay_public_key',
  alipayPublicKey: 'alipay_public_key', returnUrl: 'return_url', sellerId: 'seller_id',
}
/** 已删除的微信 API Base 地址旧键（snake/camel 各种写法都剥离） */
const REMOVED_CONFIG_FIELDS = new Set(['api_base', 'apiBase', 'apiBaseUrl', 'base_url', 'baseUrl'])
export const isRemovedConfigField = (field: string) => REMOVED_CONFIG_FIELDS.has(field)
export function normalizeConfigFieldKey(field: string): string {
  if (CONFIG_KEY_ALIASES[field]) return CONFIG_KEY_ALIASES[field]
  // 通用 camelCase → snake_case（自定义参数同样统一），已是下划线原样返回
  return field
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1_$2')
    .toLowerCase()
}
/** extra 顶层键同样归一化下划线、剥离已删除键；规范键非空优先 */
function normalizeExtra(raw: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(raw ?? {})) {
    if (isRemovedConfigField(k)) continue
    const key = normalizeConfigFieldKey(k)
    if (key in out && k !== key && String(out[key] ?? '').trim() !== '') continue
    out[key] = v
  }
  return out
}
const CHANNEL_LABELS: Record<string, string> = { wechat: '微信支付', alipay: '支付宝' }
export const paymentChannelLabel = (channel: string) => CHANNEL_LABELS[channel] ?? '自定义渠道'

/** 参数人话名：历史渠道优先用配置中心中文标签并去掉英文尾巴，通用键查映射表 */
export function paymentConfigFieldLabel(channel: string, fieldRaw: string): string {
  const field = normalizeConfigFieldKey(fieldRaw)
  if (channel === 'wechat') {
    const labels: Record<string, string> = {
      app_id: 'App ID', mch_id: '商户号', cert_serial_no: '商户证书序列号',
      api_v3_key: 'API v3 Key', private_key: '商户私钥',
      platform_public_key: '平台公钥 / 证书', platform_cert_serial_no: '平台证书序列号',
      notify_url: '支付回调地址',
      refund_notify_url: '退款回调地址', webhook_tolerance_seconds: '回调容差（秒）',
    }
    if (labels[field]) return labels[field]
  }
  if (channel === 'alipay') {
    const labels: Record<string, string> = {
      mode: '接入方式', app_id: '应用 App ID', private_key: '应用私钥',
      alipay_public_key: '支付宝公钥', gateway_url: '网关地址',
      notify_url: '异步回调地址', return_url: '同步返回地址',
      sandbox: '沙箱模式', seller_id: '卖家编号',
    }
    if (labels[field]) return labels[field]
  }
  return CONFIG_FIELD_LABELS[field] ?? '自定义参数'
}
export const paymentConfigFieldLabels = () => ({ ...CONFIG_FIELD_LABELS })

/**
 * 表单控件元数据（对齐神泉 console）：私钥/公钥/证书文本域（rows=4），
 * 接入方式下拉，沙箱开关，其余普通输入框（不用密码框）；
 * placeholder/maxlength 同神泉表单。
 */
export function paymentConfigFieldInput(channel: string, fieldRaw: string) {
  const field = normalizeConfigFieldKey(fieldRaw)
  const meta: Record<string, [string, number | null]> = {
    app_id: [channel === 'alipay' ? '请输入应用 App ID' : '请输入 App ID', 64],
    mch_id: ['请输入商户号', 32],
    cert_serial_no: ['请输入商户证书序列号', 64],
    api_v3_key: ['请输入 32 字节 API v3 Key', 32],
    platform_cert_serial_no: ['请输入平台证书序列号', 64],
    notify_url: [channel === 'alipay' ? '请输入异步回调地址' : '请输入支付回调地址', 200],
    refund_notify_url: ['请输入退款回调地址', 200],
    webhook_tolerance_seconds: ['请输入回调容差（秒）', 10],
    gateway_url: ['请输入网关地址', 200],
    return_url: ['请输入同步返回地址', 200],
  }
  if (field === 'mode') return { input_type: 'select' as const, placeholder: '请选择接入方式', maxlength: null, rows: null }
  if (field === 'sandbox') return { input_type: 'switch' as const, placeholder: '', maxlength: null, rows: null }
  if (field === 'private_key') return {
    input_type: 'textarea' as const, rows: 4, maxlength: null,
    placeholder: channel === 'alipay' ? '请输入应用私钥内容' : '请输入 API 证书私钥内容，也可填私钥文件路径',
  }
  if (field === 'platform_public_key') return {
    input_type: 'textarea' as const, rows: 4, maxlength: null, placeholder: '请输入微信支付平台公钥或平台证书',
  }
  if (field === 'alipay_public_key') return {
    input_type: 'textarea' as const, rows: 4, maxlength: null, placeholder: '请输入支付宝公钥内容',
  }
  const [placeholder, maxlength] = meta[field] ?? [`请输入${paymentConfigFieldLabel(channel, field)}`, null]
  return { input_type: 'input' as const, placeholder, maxlength, rows: null }
}

/** 已知渠道字段表单顺序（神泉顺序；未知键排最后） */
export const paymentConfigFieldOrder = (channel: string): string[] =>
  LEGACY_CHANNEL_META[channel]?.fields ?? []

export type PaymentCheckoutPresentation = 'qr' | 'redirect'
export type PaymentCheckoutOption = {
  channel: string
  channel_label: string
  value: string
  label: string
  description: string
  presentation: PaymentCheckoutPresentation
  presentation_label: string
  required_fields: string[]
  optional_fields: string[]
}
/**
 * 结算方式注册表：只有真接通的组合才在这里。
 * 微信 Native 扫码 / 支付宝电脑网站支付跳转；其余组合保存与下单都明示不支持，不假下单。
 * 必填项随结算方式走，收银台呈现（扫码/跳转）也由这里分发。
 */
export const PAYMENT_CHECKOUT_OPTIONS: PaymentCheckoutOption[] = [
  {
    channel: 'wechat', channel_label: '微信支付', value: 'native_qr',
    label: 'Native二维码', description: '收银台展示二维码，买家用微信扫一扫付款',
    presentation: 'qr', presentation_label: '扫码付款',
    required_fields: ['app_id', 'mch_id', 'cert_serial_no', 'api_v3_key', 'private_key', 'platform_public_key', 'notify_url'],
    optional_fields: ['platform_cert_serial_no', 'refund_notify_url', 'webhook_tolerance_seconds'],
  },
  {
    channel: 'alipay', channel_label: '支付宝', value: 'official_payment',
    label: '官方支付', description: '收银台跳转到支付宝页面付款，付完跳回本站',
    presentation: 'redirect', presentation_label: '跳转付款',
    required_fields: ['app_id', 'private_key', 'alipay_public_key', 'notify_url'],
    optional_fields: ['mode', 'gateway_url', 'return_url', 'sandbox', 'seller_id'],
  },
  {
    channel: 'alipay', channel_label: '支付宝', value: 'face_to_face',
    label: '当面付', description: '收银台展示支付宝二维码，买家扫一扫付款',
    presentation: 'qr', presentation_label: '扫码付款',
    required_fields: ['app_id', 'private_key', 'alipay_public_key', 'notify_url'],
    optional_fields: ['mode', 'gateway_url', 'sandbox', 'seller_id'],
  },
]
/**
 * 结算方式全集（对齐神泉 console）：微信官方支付/当面付/Native二维码，
 * 支付宝官方支付/当面付。未接通的只展示并明示，保存/启用/下单都 409，不假下单。
 */
export const PAYMENT_CHECKOUT_CHOICES: {
  channel: string; channel_label: string; value: string; label: string; supported: boolean
}[] = [
  { channel: 'wechat', channel_label: '微信支付', value: 'official_payment', label: '官方支付', supported: false },
  { channel: 'wechat', channel_label: '微信支付', value: 'face_to_face', label: '当面付', supported: false },
  { channel: 'wechat', channel_label: '微信支付', value: 'native_qr', label: 'Native二维码', supported: true },
  { channel: 'alipay', channel_label: '支付宝', value: 'official_payment', label: '官方支付', supported: true },
  { channel: 'alipay', channel_label: '支付宝', value: 'face_to_face', label: '当面付', supported: true },
]
/** 历史/口语别名归一到注册表值，保存时落规范值 */
const CHECKOUT_ALIASES: Record<string, Record<string, string>> = {
  wechat: { qr: 'native_qr', native: 'native_qr', scan: 'native_qr' },
  alipay: { redirect: 'official_payment', page_pay: 'official_payment', computer: 'official_payment', web: 'official_payment' },
}
export function normalizeCheckoutKind(channel: string, raw: unknown): string {
  const kind = String(raw ?? '').trim().toLowerCase()
  if (!kind) return LEGACY_CHANNEL_META[channel]?.checkout_kind ?? ''
  return CHECKOUT_ALIASES[channel]?.[kind] ?? kind
}
export function paymentCheckoutOption(channel: string, rawKind: unknown): PaymentCheckoutOption | null {
  const kind = normalizeCheckoutKind(channel, rawKind)
  return PAYMENT_CHECKOUT_OPTIONS.find((o) => o.channel === channel && o.value === kind) ?? null
}
export function paymentCheckoutLabel(channel: string, rawKind: unknown): string {
  const kind = normalizeCheckoutKind(channel, rawKind)
  const choice = PAYMENT_CHECKOUT_CHOICES.find((o) => o.channel === channel && o.value === kind)
  if (choice) return choice.label
  return String(rawKind ?? '').trim() ? '不受支持的结算方式' : '未选择结算方式（仅维护配置）'
}
/** 已有适配器的渠道只认注册表组合；未知渠道可维护配置，但结算时同样明示不支持 */
export function assertSupportedCheckoutCombo(channel: string, rawKind: unknown): PaymentCheckoutOption | null {
  const option = paymentCheckoutOption(channel, rawKind)
  if (option) return option
  if (hasPaymentAdapter(channel)) {
    const supported = PAYMENT_CHECKOUT_OPTIONS.filter((o) => o.channel === channel)
      .map((o) => o.label).join('、')
    const picked = paymentCheckoutLabel(channel, rawKind)
    throw createError({
      statusCode: 409,
      message: `${paymentChannelLabel(channel)}「${picked}」暂未接通，不能保存为结算方式，请改选「${supported}」`,
    })
  }
  return null
}
/** 后台表单用：结算下拉（全集+是否接通）+ 渠道模板（神泉表单顺序、网关地址预填官方默认、密钥空） */
export function paymentCheckoutAdminMeta() {
  const templateDefaults: Record<string, Record<string, string | number | boolean>> = {
    wechat: { webhook_tolerance_seconds: 300 },
    alipay: { gateway_url: 'https://openapi.alipay.com/gateway.do', mode: 'official', sandbox: false },
  }
  const templateOptionByChannel = new Map<string, PaymentCheckoutOption>()
  for (const o of PAYMENT_CHECKOUT_OPTIONS)
    if (!templateOptionByChannel.has(o.channel)) templateOptionByChannel.set(o.channel, o)
  return {
    checkout_options: PAYMENT_CHECKOUT_OPTIONS.map((o) => ({
      channel_type: o.channel, channel_label: o.channel_label, value: o.value,
      label: o.label, description: o.description,
      presentation: o.presentation, presentation_label: o.presentation_label,
      required_fields: o.required_fields, optional_fields: o.optional_fields, supported: true,
    })),
    checkout_choices: PAYMENT_CHECKOUT_CHOICES.map((o) => ({
      channel_type: o.channel, channel_label: o.channel_label, value: o.value,
      label: o.label, supported: o.supported,
    })),
    templates: [...templateOptionByChannel.values()].map((o) => {
      // 模板字段 = 该渠道全部已知参数（必填+可选），按神泉表单顺序
      const known = new Set([...o.required_fields, ...o.optional_fields,
        ...(o.channel === 'alipay' ? ['return_url'] : [])])
      const allFields = paymentConfigFieldOrder(o.channel).filter((f) => known.has(f))
      return {
        channel_type: o.channel, channel_label: o.channel_label,
        checkout_kind: o.value, checkout_label: o.label,
        name: o.channel_label, description: o.description,
        fields: allFields.map((field) => {
          const def = getConfigDef(legacyChannelKey(o.channel, field))
          return {
            key: field,
            label: paymentConfigFieldLabel(o.channel, field),
            required: o.required_fields.includes(field),
            secret: isSecretConfigField(o.channel, field),
            type: def?.type === 'boolean' || field === 'sandbox' ? 'boolean' : 'string',
            ...paymentConfigFieldInput(o.channel, field),
            default_value: templateDefaults[o.channel]?.[field]
              ?? (def?.type === 'boolean' ? false : ''),
          }
        }),
      }
    }),
    config_field_labels: paymentConfigFieldLabels(),
  }
}

export const legacyChannelKey = (channel: string, field: string) =>
  `payment.${channel}.${field}`

/** 校验并规整 channel_type：小写 slug，自由填写但不接受空格/点号（防与旧键混淆） */
export function normalizeChannelType(raw: unknown): string {
  const channel = String(raw ?? '').trim().toLowerCase()
  if (!/^[a-z][a-z0-9_-]{0,31}$/.test(channel))
    throw createError({
      statusCode: 400,
      message: '渠道标识须为小写字母开头、仅含字母/数字/下划线/连字符（最长 32 位）',
    })
  return channel
}

/** 解析旧配置键 payment.wechat.xxx / payment.alipay.xxx，非历史渠道键返回 null */
export function parseLegacyPaymentChannelKey(key: string): { channel: string, field: string } | null {
  const m = /^payment\.(wechat|alipay)\.([A-Za-z0-9_]+)$/.exec(key)
  if (!m) return null
  const channel = m[1]!
  const field = normalizeConfigFieldKey(m[2]!)
  // api_base 已删除：仍认这个旧键并分流到渠道保存处剥离，避免配置中心报未知项
  if (field !== 'enabled' && field !== 'api_base'
    && !LEGACY_CHANNEL_META[channel]!.fields.includes(field)) return null
  return { channel, field }
}

/** 敏感字段判定：历史渠道看注册表，通用渠道按字段名启发式（回显掩码、保存掩码保留） */
export function isSecretConfigField(channel: string, fieldRaw: string): boolean {
  const field = normalizeConfigFieldKey(fieldRaw)
  const def = getConfigDef(legacyChannelKey(channel, field))
  if (def) return def.type === 'secret'
  return /(secret|private|public_key|password|passwd|token|api_?v?3?_?key|access_?key)/i.test(field)
}

type ChannelRow = {
  id: string
  app_code: string
  channel_type: string
  checkout_kind: string | null
  name: string | null
  description: string | null
  status: number
  sort_order: number
  config_encrypted: string | null
  extra: string | null
  created_at: string
  updated_at: string
}

export type PaymentChannelConfigView = {
  id: string
  app_code: string
  channel: string
  checkout_kind: string
  name: string
  description: string
  status: number
  enabled: boolean
  sort_order: number
  /** 商户参数明文（仅服务端内部使用，绝不进响应；响应走 admin 视图脱敏） */
  config: Record<string, PaymentChannelConfigValue>
  extra: Record<string, unknown>
  has_adapter: boolean
  source: 'table' | 'legacy-fallback'
  decrypt_error: boolean
  updated_at: string | null
}

function defaultFieldValue(channel: string, field: string): PaymentChannelConfigValue {
  const def = getConfigDef(legacyChannelKey(channel, field))
  return def?.type === 'boolean' ? false : ''
}

function normalizeConfig(
  channel: string,
  raw: Record<string, unknown> | null | undefined,
): Record<string, PaymentChannelConfigValue> {
  const out: Record<string, PaymentChannelConfigValue> = {}
  for (const [fieldRaw, v] of Object.entries(raw ?? {})) {
    if (typeof v !== 'string' && typeof v !== 'number' && typeof v !== 'boolean') continue
    if (isRemovedConfigField(fieldRaw)) continue
    const field = normalizeConfigFieldKey(fieldRaw)
    // 历史 camelCase 与规范 snake_case 同存时，规范键非空优先，空则用别名值
    const existing = out[field]
    if (existing === undefined || String(existing).trim() === '' || String(v).trim() !== '')
      if (fieldRaw === field || existing === undefined || String(existing).trim() === '') out[field] = v
  }
  if (out.mode === 'official_payment') out.mode = 'official'
  if (out.mode === 'face') out.mode = 'face_to_face'
  // 历史渠道已知字段补默认并规整类型，通用字段原样保留
  for (const field of LEGACY_CHANNEL_META[channel]?.fields ?? []) {
    const def = getConfigDef(legacyChannelKey(channel, field))
    const v = out[field]
    if (def?.type === 'boolean') out[field] = v === true
    else out[field] = typeof v === 'string' ? v : v == null ? '' : String(v)
  }
  return out
}

/** 旧键现值（配置中心 DB > env 回落 > 默认），迁移种子与解密失败回落共用 */
function legacyChannelConfig(channel: string) {
  const meta = LEGACY_CHANNEL_META[channel]
  const raw: Record<string, unknown> = {}
  for (const field of meta?.fields ?? [])
    // 未在配置中心登记的渠道字段（refund_notify_url 等）无旧键现值，按空迁移，不让新库种子崩
    raw[field] = getConfigDef(legacyChannelKey(channel, field))
      ? cfgValue(legacyChannelKey(channel, field)) : ''
  return {
    enabled: meta ? cfgValue(legacyChannelKey(channel, 'enabled')) === true : false,
    config: normalizeConfig(channel, raw),
  }
}

const SEEDED_MARKER = 'payment_channel_configs_seeded'

export function ensurePaymentChannelConfigSchema(db: DatabaseSync = useDb()) {
  db.exec(`
CREATE TABLE IF NOT EXISTS payment_channel_configs (
  id TEXT PRIMARY KEY,
  app_code TEXT NOT NULL,
  channel_type TEXT NOT NULL,
  checkout_kind TEXT,
  name TEXT,
  description TEXT,
  status INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  config_encrypted TEXT,
  extra TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_payment_channel_configs_app_channel
  ON payment_channel_configs(app_code, channel_type);
CREATE INDEX IF NOT EXISTS idx_payment_channel_configs_status
  ON payment_channel_configs(status);
CREATE INDEX IF NOT EXISTS idx_payment_channel_configs_sort
  ON payment_channel_configs(sort_order);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`)
  // 种子迁移只跑一次：旧键现值迁入 wechat/alipay 两行，之后删行/改名不复活。
  // 迁移前备份由运维脚本完成（.data/wiki.db + config-master.key 一起带走，勿读密钥值）。
  const seeded = db.prepare('SELECT value FROM settings WHERE key = ?').get(SEEDED_MARKER)
  if (seeded) return
  for (const [channel, meta] of Object.entries(LEGACY_CHANNEL_META)) {
    const exists = db.prepare(
      'SELECT id FROM payment_channel_configs WHERE app_code = ? AND channel_type = ?',
    ).get(PAYMENT_CHANNEL_APP_CODE, channel)
    if (exists) continue
    const legacy = legacyChannelConfig(channel)
    let encrypted: string | null = null
    try {
      encrypted = encryptConfigSecret(JSON.stringify(legacy.config))
    } catch {
      // 主密钥暂不可用：先建行、config 留空，读取走旧键双读回落；保存时再明示报错
      encrypted = null
    }
    db.prepare(
      `INSERT OR IGNORE INTO payment_channel_configs
         (id, app_code, channel_type, checkout_kind, name, description, status, sort_order, config_encrypted, extra)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      `${PAYMENT_CHANNEL_APP_CODE}:${channel}`,
      PAYMENT_CHANNEL_APP_CODE,
      channel,
      meta.checkout_kind,
      meta.name,
      meta.description,
      legacy.enabled ? 1 : 0,
      meta.sort_order,
      encrypted,
      JSON.stringify({ migrated_from: 'config_center', migrated_at: new Date().toISOString() }),
    )
    writeConfigAudit(
      `payment.${channel}`, 'migrate_to_table', 'config_center', 'payment_channel_configs', 'system',
    )
  }
  db.prepare(
    'INSERT OR IGNORE INTO settings(key, value) VALUES(?, ?)',
  ).run(SEEDED_MARKER, new Date().toISOString())
}

function rowToView(row: ChannelRow): PaymentChannelConfigView {
  const channel = row.channel_type
  const meta = LEGACY_CHANNEL_META[channel]
  let config: Record<string, PaymentChannelConfigValue> | null = null
  let decrypt_error = false
  if (row.config_encrypted) {
    const plain = decryptConfigSecret(row.config_encrypted)
    if (plain === null) decrypt_error = true
    else {
      try { config = normalizeConfig(channel, JSON.parse(plain)) } catch { decrypt_error = true }
    }
  }
  // 整段解密失败/未加密落库：历史渠道旧键双读回落一版，不让坏密文把渠道打成未配置
  const source = config ? 'table' as const : 'legacy-fallback' as const
  if (!config) config = legacyChannelConfig(channel).config
  let extra: Record<string, unknown> = {}
  try { extra = row.extra ? JSON.parse(row.extra) : {} } catch { extra = {} }
  if (!extra || typeof extra !== 'object' || Array.isArray(extra)) extra = {}
  return {
    id: row.id,
    app_code: row.app_code,
    channel,
    checkout_kind: normalizeCheckoutKind(channel, row.checkout_kind || meta?.checkout_kind || ''),
    name: row.name || meta?.name || channel,
    description: row.description || meta?.description || '',
    status: row.status === 1 ? 1 : 0,
    enabled: row.status === 1,
    sort_order: Number.isInteger(row.sort_order) ? row.sort_order : meta?.sort_order ?? 0,
    config,
    extra: normalizeExtra(extra),
    has_adapter: hasPaymentAdapter(channel),
    source,
    decrypt_error,
    updated_at: row.updated_at ?? null,
  }
}

function getRow(channel: string, db: DatabaseSync): ChannelRow | undefined {
  return db.prepare(
    'SELECT * FROM payment_channel_configs WHERE app_code = ? AND channel_type = ?',
  ).get(PAYMENT_CHANNEL_APP_CODE, channel) as ChannelRow | undefined
}

/** 读表优先：每次现查 DB，保存即热生效。行不存在返回 null（删行后不靠旧键复活） */
export function getPaymentChannelConfig(
  channelRaw: string,
  db: DatabaseSync = useDb(),
): PaymentChannelConfigView | null {
  const channel = normalizeChannelType(channelRaw)
  ensurePaymentChannelConfigSchema(db)
  const row = getRow(channel, db)
  return row ? rowToView(row) : null
}

/** 全部渠道按 sort_order 降序（数值越大越靠前），收银台与后台同序 */
export function listPaymentChannelConfigs(db: DatabaseSync = useDb()): PaymentChannelConfigView[] {
  ensurePaymentChannelConfigSchema(db)
  const rows = db.prepare(
    'SELECT * FROM payment_channel_configs WHERE app_code = ? ORDER BY sort_order DESC, channel_type ASC',
  ).all(PAYMENT_CHANNEL_APP_CODE) as unknown as ChannelRow[]
  return rows.map(rowToView)
}

function displayConfigValue(channel: string, field: string, v: PaymentChannelConfigValue): string {
  if (isSecretConfigField(channel, field)) return maskConfigSecret(String(v))
  return String(v).slice(0, 200)
}

const isMaskValue = (raw: unknown) =>
  typeof raw === 'string' && (raw.trim() === '' || /^\*+$/.test(raw.trim())
    || raw.includes('********') || /^•+$/.test(raw.trim()))

function validateConfigEntry(
  channel: string,
  field: string,
  raw: unknown,
): PaymentChannelConfigValue {
  if (!/^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(field))
    throw createError({ statusCode: 400, message: '商户参数标识无效，请用字母开头、仅含字母/数字/下划线/连字符' })
  const def = getConfigDef(legacyChannelKey(channel, normalizeConfigFieldKey(field)))
  if (def) {
    const value = validateConfigValue(legacyChannelKey(channel, normalizeConfigFieldKey(field)), raw)
    return typeof value === 'boolean' || typeof value === 'number' ? value : String(value)
  }
  if (typeof raw === 'boolean' || typeof raw === 'number') {
    if (typeof raw === 'number' && !Number.isFinite(raw))
      throw createError({ statusCode: 400, message: `「${paymentConfigFieldLabel(channel, field)}」必须是有限数字` })
    return raw
  }
  if (typeof raw !== 'string')
    throw createError({ statusCode: 400, message: `「${paymentConfigFieldLabel(channel, field)}」必须是文本、数字或开关` })
  const v = raw.trim()
  if (v.length > 8000)
    throw createError({ statusCode: 400, message: `「${paymentConfigFieldLabel(channel, field)}」不能超过 8000 字` })
  return v
}

export type SavePaymentChannelOptions = {
  /** 新增模式：渠道已存在则 409 */
  create_only?: boolean
  /** config 对象写入方式：replace=表单全量（删掉的键消失），merge=JSON 导入局部合并 */
  config_mode?: 'replace' | 'merge'
}

/**
 * 写表（新增/编辑共用）：values 键为
 * channel_type（改名）/ name / description / checkout_kind / enabled / status /
 * sort_order / config（对象）/ extra（对象），历史渠道也可平铺字段名（app_id 等）。
 * 敏感项传空/掩码 = 保留原值；平铺字段传 null = 清空恢复默认；config 里传 null = 删该键。
 * 先全量校验再事务落库，每项变更写 config_audit（敏感项脱敏），返回变更键名清单。
 */
export function savePaymentChannelConfig(
  channelRaw: string,
  values: Record<string, unknown>,
  actor: string,
  db: DatabaseSync = useDb(),
  opts: SavePaymentChannelOptions = {},
): { changed: string[], channel: string } {
  const channel = normalizeChannelType(channelRaw)
  const entries = Object.entries(values ?? {})
  if (!entries.length) throw createError({ statusCode: 400, message: '没有要保存的支付渠道配置' })
  const meta = LEGACY_CHANNEL_META[channel]

  let nextChannel = channel
  let status: number | undefined
  let sort_order_value: number | undefined
  const metaValues: Partial<Record<'name' | 'description' | 'checkout_kind', string>> = {}
  // config 变更：field -> 值；null = 删除；'keep' = 掩码保留
  const configChanges = new Map<string, PaymentChannelConfigValue | null | 'keep'>()
  const plannedCanonicalFields = new Set<string>()
  let extraValue: Record<string, unknown> | undefined
  let configObjectSeen = false
  let checkoutTouched = false

  const planConfigEntry = (fieldRaw: string, raw: unknown, fromObject: boolean) => {
    // 旧 camelCase 键归一化为下划线再落库；已删除的 API Base 旧键直接剥离不回写
    if (isRemovedConfigField(fieldRaw)) return
    const field = normalizeConfigFieldKey(fieldRaw)
    // 同字段规范键与旧驼峰别名同现时规范键优先，别名不覆盖
    if (fieldRaw !== field && plannedCanonicalFields.has(field)) return
    if (fieldRaw === field) plannedCanonicalFields.add(field)
    if (raw === null) {
      configChanges.set(field, fromObject ? null : defaultFieldValue(channel, field))
      return
    }
    if (isSecretConfigField(channel, field) && isMaskValue(raw)) {
      if (!configChanges.has(field)) configChanges.set(field, 'keep')
      return
    }
    configChanges.set(field, validateConfigEntry(channel, field, raw))
  }

  for (const [fieldRaw, raw] of entries) {
    // 顶层元数据旧 camelCase 写法兼容读入，落库/回显一律下划线
    const field = fieldRaw === 'channelType' ? 'channel_type'
      : fieldRaw === 'checkoutKind' ? 'checkout_kind'
        : fieldRaw === 'sortOrder' ? 'sort_order' : fieldRaw
    if (field === 'app_code' || fieldRaw === 'appCode') {
      if (String(raw ?? '') !== PAYMENT_CHANNEL_APP_CODE)
        throw createError({ statusCode: 400, message: `app_code 必须是 ${PAYMENT_CHANNEL_APP_CODE}，拒绝串项目保存` })
      continue
    }
    if (field === 'channel_type') {
      nextChannel = normalizeChannelType(raw)
      checkoutTouched = true
      continue
    }
    if (field === 'enabled' || field === 'status') {
      if (raw === null) status = 0
      else if (field === 'status') {
        if (raw !== 0 && raw !== 1 && raw !== '0' && raw !== '1')
          throw createError({ statusCode: 400, message: '启用状态无效' })
        status = Number(raw)
      } else if (typeof raw === 'boolean') status = raw ? 1 : 0
      else if (typeof raw === 'string' && ['true', '1'].includes(raw.trim().toLowerCase())) status = 1
      else if (typeof raw === 'string' && ['false', '0'].includes(raw.trim().toLowerCase())) status = 0
      else throw createError({ statusCode: 400, message: '启用开关必须是开或关' })
      continue
    }
    if (field === 'sort_order') {
      if (raw === null) sort_order_value = meta?.sort_order ?? 0
      else {
        const n = typeof raw === 'number' ? raw : typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : NaN
        if (!Number.isInteger(n) || n < -9999 || n > 9999)
          throw createError({ statusCode: 400, message: '排序权重必须是 -9999 到 9999 的整数' })
        sort_order_value = n
      }
      continue
    }
    if (field === 'name' || field === 'description' || field === 'checkout_kind') {
      if (field === 'checkout_kind') checkoutTouched = true
      const fallback = field === 'name' ? meta?.name ?? channel
        : field === 'description' ? meta?.description ?? '' : meta?.checkout_kind ?? ''
      if (raw === null) { metaValues[field] = fallback; continue }
      if (typeof raw !== 'string')
        throw createError({ statusCode: 400, message: '渠道名称、说明与结算方式必须是文本' })
      const v = raw.trim()
      if (v.length > (field === 'description' ? 300 : 100))
        throw createError({ statusCode: 400, message: '渠道名称、说明或结算方式过长' })
      metaValues[field] = v || fallback
      continue
    }
    if (field === 'config') {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw))
        throw createError({ statusCode: 400, message: '商户参数必须是键值对象' })
      configObjectSeen = true
      for (const [k, v] of Object.entries(raw as Record<string, unknown>))
        planConfigEntry(k, v, true)
      continue
    }
    if (field === 'extra') {
      if (raw === null) { extraValue = {}; continue }
      if (!raw || typeof raw !== 'object' || Array.isArray(raw))
        throw createError({ statusCode: 400, message: '扩展数据必须是 JSON 对象' })
      extraValue = normalizeExtra(raw as Record<string, unknown>)
      continue
    }
    // 平铺 config 字段（历史渠道字段或通用键，兼容双卡/JSON 旧结构）
    planConfigEntry(field, raw, false)
  }
  // 落库前先确认主密钥可用（整段 config 加密），避免事务写一半才失败
  encryptConfigSecret('probe')

  ensurePaymentChannelConfigSchema(db)
  const changed: string[] = []
  db.exec('BEGIN IMMEDIATE')
  try {
    const row = getRow(channel, db)
    if (opts.create_only && row)
      throw createError({ statusCode: 409, message: '该渠道已存在，请直接编辑' })
    if (nextChannel !== channel && getRow(nextChannel, db))
      throw createError({ statusCode: 409, message: '目标渠道标识已存在，不能改名覆盖' })
    const before: PaymentChannelConfigView = row ? rowToView(row) : {
      id: `${PAYMENT_CHANNEL_APP_CODE}:${channel}`,
      app_code: PAYMENT_CHANNEL_APP_CODE,
      channel,
      checkout_kind: meta?.checkout_kind ?? '',
      name: meta?.name ?? channel,
      description: meta?.description ?? '',
      status: 0,
      enabled: false,
      sort_order: meta?.sort_order ?? 0,
      config: normalizeConfig(channel, {}),
      extra: {},
      has_adapter: hasPaymentAdapter(channel),
      source: 'table',
      decrypt_error: false,
      updated_at: null,
    }

    // config 全量替换时，未出现的旧键删除（掩码保留的键除外）
    const nextConfig: Record<string, PaymentChannelConfigValue> =
      configObjectSeen && opts.config_mode !== 'merge' ? {} : { ...before.config }
    const audits: [string, string, string, string][] = [] // key, action, old, new
    const audit = (key: string, oldV: string, newV: string) =>
      audits.push([key, row ? 'update' : 'create', oldV, newV])

    if (nextChannel !== channel) {
      audit(`payment.${channel}.channel_type`, channel, nextChannel)
      changed.push(`payment.${channel}.channel_type`)
    }
    const nextStatus = status ?? before.status
    if (nextStatus !== before.status || !row) {
      if (nextStatus !== before.status) {
        audit(legacyChannelKey(channel, 'enabled'), String(before.enabled), String(nextStatus === 1))
        changed.push(legacyChannelKey(channel, 'enabled'))
      }
    }
    const nextSort = sort_order_value ?? before.sort_order
    if (nextSort !== before.sort_order) {
      audit(`payment.${channel}.sort_order`, String(before.sort_order), String(nextSort))
      changed.push(`payment.${channel}.sort_order`)
    }
    const nextName = metaValues.name ?? before.name
    const nextDescription = metaValues.description ?? before.description
    const nextCheckoutKind = normalizeCheckoutKind(nextChannel, metaValues.checkout_kind ?? before.checkout_kind)
    // 保存校验组合：表单改了渠道/结算方式、或正要启用时，不支持的组合直接 409，不落库
    if (checkoutTouched || nextStatus === 1) {
      assertSupportedCheckoutCombo(nextChannel, nextCheckoutKind)
    }
    for (const [column, cur, next] of [
      ['name', before.name, nextName],
      ['description', before.description, nextDescription],
      ['checkout_kind', before.checkout_kind, nextCheckoutKind],
    ] as const) {
      if (cur === next) continue
      audit(`payment.${channel}.${column}`, cur, next)
      changed.push(`payment.${channel}.${column}`)
    }

    const configKeys = new Set([...Object.keys(before.config), ...configChanges.keys()])
    for (const field of configKeys) {
      const change = configChanges.get(field)
      const hasChange = configChanges.has(field)
      if (hasChange && change === 'keep') {
        if (field in before.config) nextConfig[field] = before.config[field]!
        continue
      }
      if (!hasChange) {
        // 全量替换且未出现：通用键删除，历史已知字段回落默认值
        if (configObjectSeen && opts.config_mode !== 'merge' && field in before.config) {
          if (meta?.fields.includes(field)) {
            const def = defaultFieldValue(channel, field)
            if (before.config[field] !== def) {
              audit(legacyChannelKey(channel, field),
                displayConfigValue(channel, field, before.config[field]!),
                displayConfigValue(channel, field, def))
              changed.push(legacyChannelKey(channel, field))
            }
            nextConfig[field] = def
          } else {
            audit(legacyChannelKey(channel, field),
              displayConfigValue(channel, field, before.config[field]!), '（删除）')
            changed.push(legacyChannelKey(channel, field))
          }
        } else if (field in before.config) {
          nextConfig[field] = before.config[field]!
        }
        continue
      }
      if (change === null) {
        if (meta?.fields.includes(field)) {
          const def = defaultFieldValue(channel, field)
          if (field in before.config && before.config[field] !== def) {
            audit(legacyChannelKey(channel, field),
              displayConfigValue(channel, field, before.config[field]!),
              displayConfigValue(channel, field, def))
            changed.push(legacyChannelKey(channel, field))
          }
          nextConfig[field] = def
        } else {
          if (field in before.config) {
            audit(legacyChannelKey(channel, field),
              displayConfigValue(channel, field, before.config[field]!), '（删除）')
            changed.push(legacyChannelKey(channel, field))
          }
          delete nextConfig[field]
        }
        continue
      }
      const value = change as PaymentChannelConfigValue
      if (before.config[field] !== value) {
        audit(legacyChannelKey(channel, field),
          field in before.config ? displayConfigValue(channel, field, before.config[field]!) : '（空）',
          displayConfigValue(channel, field, value))
        changed.push(legacyChannelKey(channel, field))
      }
      nextConfig[field] = value
    }
    // 历史已知字段始终补齐默认值，保证适配器读字段不缺键
    const finalConfig = normalizeConfig(nextChannel, nextConfig)

    const nextExtra = extraValue ?? before.extra
    if (JSON.stringify(nextExtra) !== JSON.stringify(before.extra)) {
      audit(`payment.${channel}.extra`, '（extra）', '（extra 已更新）')
      changed.push(`payment.${channel}.extra`)
    }

    if (!row && !changed.length) {
      // 新增渠道即使全是默认值也要落行
      audit(`payment.${channel}`, '（不存在）', 'payment_channel_configs')
      changed.push(`payment.${channel}`)
    }
    if (changed.length || !row) {
      if (row && nextChannel !== channel)
        db.prepare('DELETE FROM payment_channel_configs WHERE app_code = ? AND channel_type = ?')
          .run(PAYMENT_CHANNEL_APP_CODE, channel)
      db.prepare(
        `INSERT INTO payment_channel_configs
           (id, app_code, channel_type, checkout_kind, name, description, status, sort_order, config_encrypted, extra, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
         ON CONFLICT(app_code, channel_type) DO UPDATE SET
           id = excluded.id, checkout_kind = excluded.checkout_kind, name = excluded.name,
           description = excluded.description, status = excluded.status,
           sort_order = excluded.sort_order, config_encrypted = excluded.config_encrypted,
           extra = excluded.extra, updated_at = excluded.updated_at`,
      ).run(
        `${PAYMENT_CHANNEL_APP_CODE}:${nextChannel}`,
        PAYMENT_CHANNEL_APP_CODE,
        nextChannel,
        nextCheckoutKind || null,
        nextName,
        nextDescription || null,
        nextStatus,
        nextSort,
        encryptConfigSecret(JSON.stringify(finalConfig)),
        JSON.stringify(nextExtra ?? {}),
      )
      for (const [key, action, oldValue, newValue] of audits)
        writeConfigAudit(key, action, oldValue, newValue, actor)
    }
    db.exec('COMMIT')
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
  return { changed, channel: nextChannel }
}

/** 删除渠道行（历史渠道删后不靠旧键复活；旧键本身保留作双读回落一版） */
export function deletePaymentChannelConfig(
  channelRaw: string,
  actor: string,
  db: DatabaseSync = useDb(),
): { deleted: boolean } {
  const channel = normalizeChannelType(channelRaw)
  ensurePaymentChannelConfigSchema(db)
  const row = getRow(channel, db)
  if (!row) return { deleted: false }
  db.prepare('DELETE FROM payment_channel_configs WHERE app_code = ? AND channel_type = ?')
    .run(PAYMENT_CHANNEL_APP_CODE, channel)
  writeConfigAudit(`payment.${channel}`, 'delete', 'payment_channel_configs', '（已删除）', actor)
  return { deleted: true }
}

/**
 * 配置中心页保存时分流：历史渠道旧键写表，其余键原样返回走 updateConfig。
 * 先校验其余键再写表，避免一半落库一半报错（校验在调用方做）。
 */
export function splitPaymentChannelValues(values: Record<string, unknown>) {
  const channelValues: Record<string, Record<string, unknown>> = {}
  const rest: Record<string, unknown> = {}
  for (const [key, raw] of Object.entries(values ?? {})) {
    const parsed = parseLegacyPaymentChannelKey(key)
    if (parsed) (channelValues[parsed.channel] ??= {})[parsed.field] = raw
    else rest[key] = raw
  }
  return { channelValues, rest }
}

/** 后台视图：通用表单数据，敏感 config 值只回掩码 + 是否已配置 */
export function paymentChannelAdminView(view: PaymentChannelConfigView) {
  const meta = LEGACY_CHANNEL_META[view.channel]
  const checkoutOption = paymentCheckoutOption(view.channel, view.checkout_kind)
  const fieldOrder = paymentConfigFieldOrder(view.channel)
  const config_entries = Object.entries(view.config)
    .sort(([a], [b]) => {
      const ia = fieldOrder.indexOf(a); const ib = fieldOrder.indexOf(b)
      return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib)
    })
    .map(([field, raw]) => {
      const secret = isSecretConfigField(view.channel, field)
      return {
        key: field,
        label: paymentConfigFieldLabel(view.channel, field),
        ...paymentConfigFieldInput(view.channel, field),
        required: checkoutOption?.required_fields.includes(field) ?? false,
        value: secret ? (String(raw) !== '' ? '********' : '') : raw,
        secret,
        configured: String(raw) !== '',
      }
    })
  const maskedConfig: Record<string, PaymentChannelConfigValue> = {}
  for (const e of config_entries) maskedConfig[e.key] = e.value
  // 历史渠道字段元数据（配置中心 overlay / 旧表单兼容），通用渠道按 config 键生成
  const fieldNames = meta ? ['enabled', ...meta.fields] : Object.keys(view.config)
  const fields = fieldNames.map((field) => {
    const key = legacyChannelKey(view.channel, field)
    const def = getConfigDef(key)
    const secret = isSecretConfigField(view.channel, field)
    const raw = field === 'enabled' ? view.enabled : view.config[field] ?? ''
    return {
      key,
      field,
      group: 'payment',
      label: field === 'enabled' ? `${paymentChannelLabel(view.channel)}开关` : paymentConfigFieldLabel(view.channel, field),
      description: def?.description ?? '',
      type: def?.type ?? (secret ? 'secret' : typeof raw === 'boolean' ? 'boolean' : 'string'),
      placeholder: def?.placeholder ?? null,
      env_name: def?.env ?? null,
      value: secret ? maskConfigSecret(String(raw)) : raw,
      configured: secret ? String(raw) !== '' : true,
      has_db_value: true,
      source: view.source,
      source_label: view.source === 'table' ? '支付渠道表' : '旧配置双读回落（解密失败）',
      decrypt_error: secret && view.decrypt_error,
    }
  })
  return {
    id: view.id,
    app_code: view.app_code,
    channel: view.channel,
    channel_type: view.channel,
    checkout_kind: view.checkout_kind,
    checkout_label: paymentCheckoutLabel(view.channel, view.checkout_kind),
    checkout_supported: !!checkoutOption,
    presentation: checkoutOption?.presentation ?? null,
    presentation_label: checkoutOption?.presentation_label ?? null,
    channel_label: paymentChannelLabel(view.channel),
    name: view.name,
    description: view.description,
    status: view.status,
    enabled: view.enabled,
    sort_order: view.sort_order,
    config: maskedConfig,
    config_entries,
    extra: view.extra,
    has_adapter: view.has_adapter,
    adapter_label: checkoutOption ? `可结算 · ${checkoutOption.presentation_label}` : view.has_adapter ? '结算方式不受支持' : '仅维护配置，暂不能结算',
    source: view.source,
    decrypt_error: view.decrypt_error,
    updated_at: view.updated_at,
    fields,
  }
}

/**
 * 配置中心列表 overlay：历史渠道旧键现值以表为准回显，
 * 避免配置中心页看到迁移前的影子值；保存已由 config.put 分流写表。
 */
export function overlayPaymentChannelConfigItems<T extends { groups: { id: string, items: any[] }[] }>(data: T): T {
  const group = data.groups.find((g) => g.id === 'payment')
  if (!group) return data
  const byKey = new Map<string, any>()
  for (const view of listPaymentChannelConfigs()) {
    if (!LEGACY_CHANNEL_META[view.channel]) continue
    for (const f of paymentChannelAdminView(view).fields) byKey.set(f.key, f)
  }
  for (const item of group.items) {
    const f = byKey.get(item.key)
    if (!f) continue
    item.value = f.value
    item.configured = f.configured
    // 配置中心列表项是全站共用形状（camelCase），此处只做字段映射
    item.hasDbValue = true
    item.source = f.source
    item.sourceLabel = f.source_label
    item.decryptError = f.decrypt_error
  }
  return data
}
