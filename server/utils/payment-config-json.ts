/**
 * 支付配置 JSON 导入/导出（app_code=official 防串项目）。
 * 结构 {version, app_code, channels, general}；channels 为通用 map，键是任意
 * channel_type（不锁 wechat/alipay），每渠道含 enabled/name/description/
 * checkout_kind/sort_order/config/extra，历史渠道另平铺字段兼容旧结构，
 * 导入也接受旧平铺写法（channels.wechat.app_id 等）。
 * 导出密钥一律掩码 ********，绝不明文；导入白名单校验、掩码/空保留原密钥、
 * 预览 diff 后确认。渠道项写 payment_channel_configs 专用表
 * （整段加密 + 审计 + 热生效），通用项仍走配置中心 updateConfig。
 */
import { CONFIG_DEFS, cfgValue, updateConfig } from './config'
import {
  getPaymentChannelConfig,
  isSecretConfigField,
  listPaymentChannelConfigs,
  normalizeChannelType,
  paymentCheckoutLabel,
  paymentConfigFieldLabel,
  savePaymentChannelConfig,
} from './payment-channel-config'

export const PAYMENT_JSON_VERSION = 1
export const PAYMENT_APP_CODE = 'official'
const MASK = '********'

/** 通用项 JSON 路径 → 配置键 */
const GENERAL_MAP: Record<string, string> = {
  'general.manual_enabled': 'payment.manual_enabled',
  'general.manual_hint': 'payment.manual_hint',
  'general.event_secret': 'payment.event_secret',
}
const DEF_BY_KEY = new Map(CONFIG_DEFS.map((d) => [d.key, d]))
const RESERVED_CHANNEL_KEYS = ['enabled', 'status', 'name', 'description', 'checkout_kind', 'sort_order', 'config', 'extra']

export function exportPaymentConfigJson() {
  const channels: Record<string, any> = {}
  for (const view of listPaymentChannelConfigs()) {
    const config: Record<string, unknown> = {}
    for (const [field, value] of Object.entries(view.config))
      config[field] = isSecretConfigField(view.channel, field)
        ? (String(value) !== '' ? MASK : '')
        : value
    channels[view.channel] = {
      enabled: view.enabled,
      name: view.name,
      description: view.description,
      checkout_kind: view.checkoutKind,
      sort_order: view.sortOrder,
      config,
      extra: view.extra,
      // 历史渠道平铺字段兼容旧结构（与 config 同值，密钥同样掩码）
      ...(view.channel === 'wechat' || view.channel === 'alipay' ? config : {}),
    }
  }
  const general: Record<string, unknown> = {}
  for (const [path, key] of Object.entries(GENERAL_MAP)) {
    const value = cfgValue(key)
    general[path.split('.')[1]!] = DEF_BY_KEY.get(key)?.type === 'secret'
      ? (String(value) !== '' ? MASK : '')
      : value
  }
  return { version: PAYMENT_JSON_VERSION, app_code: PAYMENT_APP_CODE, channels, general }
}

type Entry = {
  key: string
  label: string
  secret: boolean
  action: 'update' | 'keep' | 'unchanged'
  current: string
  next: string
  value?: unknown
  channel?: string
  kind: 'config' | 'meta' | 'general'
  field: string
}

const isMask = (raw: unknown) =>
  typeof raw === 'string' && (raw.trim() === '' || /^\*+$/.test(raw.trim()) || raw.includes(MASK))

function parseBool(raw: unknown, path: string): boolean {
  if (typeof raw === 'boolean') return raw
  if (typeof raw === 'string' && ['true', '1'].includes(raw.trim().toLowerCase())) return true
  if (typeof raw === 'string' && ['false', '0'].includes(raw.trim().toLowerCase())) return false
  if (raw === 1) return true
  if (raw === 0) return false
  throw createError({ statusCode: 400, message: `${path} 必须是布尔值` })
}

function parsePaymentConfigJson(data: unknown): Entry[] {
  if (!data || typeof data !== 'object' || Array.isArray(data))
    throw createError({ statusCode: 400, message: '导入内容必须是 JSON 对象' })
  const root = data as Record<string, unknown>
  if (root.version !== PAYMENT_JSON_VERSION)
    throw createError({ statusCode: 400, message: `version 必须是 ${PAYMENT_JSON_VERSION}` })
  if (root.app_code !== PAYMENT_APP_CODE) {
    throw createError({
      statusCode: 400,
      message: `app_code 必须是 ${PAYMENT_APP_CODE}（收到 ${JSON.stringify(root.app_code)}），拒绝串项目导入`,
    })
  }
  const unknown: string[] = []
  for (const k of Object.keys(root))
    if (!['version', 'app_code', 'channels', 'general'].includes(k)) unknown.push(k)

  const entries: Entry[] = []
  const pushEntry = (e: Entry) => {
    // 同一渠道字段平铺与 config 内重复出现时以 config 为准，避免重复 diff
    const at = entries.findIndex((x) => x.key === e.key)
    if (at >= 0) entries[at] = e
    else entries.push(e)
  }

  // ---- channels 通用 map ----
  if (root.channels !== undefined) {
    if (!root.channels || typeof root.channels !== 'object' || Array.isArray(root.channels))
      throw createError({ statusCode: 400, message: '渠道配置必须是对象' })
    for (const [channelRaw, channelObj] of Object.entries(root.channels as Record<string, unknown>)) {
      const channel = normalizeChannelType(channelRaw)
      if (!channelObj || typeof channelObj !== 'object' || Array.isArray(channelObj))
        throw createError({ statusCode: 400, message: `channels.${channel} 必须是对象` })
      const obj = channelObj as Record<string, unknown>
      const view = getPaymentChannelConfig(channel)
      const channelLabel = view?.name ?? channel

      const metaEntry = (field: string, label: string, current: unknown, next: unknown) => {
        const unchanged = JSON.stringify(current ?? null) === JSON.stringify(next ?? null)
        pushEntry({
          key: `payment.${channel}.${field}`,
          label: `${channelLabel} ${label}`,
          secret: false,
          action: unchanged ? 'unchanged' : 'update',
          current: current === undefined || current === '' ? '（空）' : String(
            typeof current === 'object' ? JSON.stringify(current) : current),
          next: next === undefined || next === '' ? '（空）' : String(
            typeof next === 'object' ? JSON.stringify(next) : next),
          value: next,
          channel,
          kind: 'meta',
          field,
        })
      }
      const configEntry = (field: string, raw: unknown) => {
        if (!/^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(field)) {
          unknown.push(`channels.${channel}.${field}`)
          return
        }
        const secret = isSecretConfigField(channel, field)
        const def = DEF_BY_KEY.get(`payment.${channel}.${field}`)
        const current = view?.config[field]
        if (secret) {
          const keep = isMask(raw)
          if (!keep && typeof raw !== 'string')
            throw createError({ statusCode: 400, message: `channels.${channel}.${field} 必须是字符串` })
          pushEntry({
            key: `payment.${channel}.${field}`,
            label: paymentConfigFieldLabel(channel, field),
            secret,
            action: keep ? 'keep' : 'update',
            current: current ? '已配置（掩码）' : '未配置',
            next: keep ? '保留原密钥' : '将更新密钥',
            value: keep ? undefined : raw,
            channel,
            kind: 'config',
            field,
          })
          return
        }
        let value: unknown = raw
        if (def?.type === 'boolean') value = parseBool(raw, `channels.${channel}.${field}`)
        else if (typeof raw !== 'string' && typeof raw !== 'number' && typeof raw !== 'boolean')
          throw createError({ statusCode: 400, message: `channels.${channel}.${field} 必须是文本/数字/布尔` })
        const unchanged = value === current
        pushEntry({
          key: `payment.${channel}.${field}`,
          label: paymentConfigFieldLabel(channel, field),
          secret,
          action: unchanged ? 'unchanged' : 'update',
          current: current === undefined || current === '' ? '（空）' : String(current),
          next: value === '' ? '（空）' : String(value),
          value,
          channel,
          kind: 'config',
          field,
        })
      }

      for (const [k, v] of Object.entries(obj)) {
        if (k === 'enabled') metaEntry('enabled', '启用开关', view?.enabled ?? false, parseBool(v, `channels.${channel}.enabled`))
        else if (k === 'status') {
          const n = v === 1 || v === '1' ? 1 : v === 0 || v === '0' ? 0 : NaN
          if (Number.isNaN(n)) throw createError({ statusCode: 400, message: `channels.${channel}.status 必须是 0 或 1` })
          metaEntry('enabled', '启用开关', view?.enabled ?? false, n === 1)
        } else if (k === 'name' || k === 'description' || k === 'checkout_kind') {
          if (typeof v !== 'string')
            throw createError({ statusCode: 400, message: `channels.${channel}.${k} 必须是字符串` })
          const current = k === 'name' ? view?.name : k === 'description' ? view?.description : view?.checkoutKind
          const metaLabel = k === 'name' ? '渠道名称' : k === 'description' ? '渠道说明' : '结算方式'
          // 结算方式预览显示人话名，落库仍是原值
          if (k === 'checkout_kind') {
            const unchanged = (current ?? '') === v.trim()
            pushEntry({
              key: `payment.${channel}.checkout_kind`, label: `${channelLabel} ${metaLabel}`,
              secret: false, action: unchanged ? 'unchanged' : 'update',
              current: paymentCheckoutLabel(channel, current ?? ''),
              next: paymentCheckoutLabel(channel, v.trim()),
              value: v.trim(), channel, kind: 'meta', field: k,
            })
          } else metaEntry(k, metaLabel, current ?? '', v.trim())
        } else if (k === 'sort_order') {
          const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN
          if (!Number.isInteger(n))
            throw createError({ statusCode: 400, message: `channels.${channel}.sort_order 必须是整数` })
          metaEntry('sort_order', '排序权重', view?.sortOrder ?? 0, n)
        } else if (k === 'extra') {
          if (!v || typeof v !== 'object' || Array.isArray(v))
            throw createError({ statusCode: 400, message: `channels.${channel}.extra 必须是 JSON 对象` })
          metaEntry('extra', '扩展数据', view?.extra ?? {}, v)
        } else if (k === 'config') {
          if (!v || typeof v !== 'object' || Array.isArray(v))
            throw createError({ statusCode: 400, message: `channels.${channel}.config 必须是对象` })
          for (const [field, raw] of Object.entries(v as Record<string, unknown>))
            configEntry(field, raw)
        } else {
          // 平铺 config 字段（旧结构兼容，通用渠道同样接受任意字段名）
          configEntry(k, v)
        }
      }
    }
  }

  // ---- general 通用项（白名单不变） ----
  if (root.general !== undefined) {
    if (!root.general || typeof root.general !== 'object' || Array.isArray(root.general))
      throw createError({ statusCode: 400, message: 'general 必须是对象' })
    for (const [k, raw] of Object.entries(root.general as Record<string, unknown>)) {
      const path = `general.${k}`
      const key = GENERAL_MAP[path]
      if (!key) { unknown.push(path); continue }
      const def = DEF_BY_KEY.get(key)!
      const secret = def.type === 'secret'
      const current = cfgValue(key)
      if (secret) {
        const keep = isMask(raw)
        if (!keep && typeof raw !== 'string')
          throw createError({ statusCode: 400, message: `${path} 必须是字符串` })
        pushEntry({
          key, label: def.label, secret,
          action: keep ? 'keep' : 'update',
          current: String(current) !== '' ? '已配置（掩码）' : '未配置',
          next: keep ? '保留原密钥' : '将更新密钥',
          value: keep ? undefined : raw,
          kind: 'general', field: k,
        })
        continue
      }
      let value: unknown = raw
      if (def.type === 'boolean') value = parseBool(raw, path)
      else if (typeof raw !== 'string')
        throw createError({ statusCode: 400, message: `${path} 必须是字符串` })
      pushEntry({
        key, label: def.label, secret,
        action: value === current ? 'unchanged' : 'update',
        current: String(current) === '' ? '（空）' : String(current),
        next: String(value) === '' ? '（空）' : String(value),
        value, kind: 'general', field: k,
      })
    }
  }

  if (unknown.length)
    throw createError({ statusCode: 400, message: `存在未知键，已拒绝导入：${unknown.join('、')}` })
  if (!entries.length)
    throw createError({ statusCode: 400, message: '导入内容没有任何支付配置项' })
  return entries
}

const summarize = (entries: Entry[]) => ({
  update: entries.filter((e) => e.action === 'update').length,
  keep: entries.filter((e) => e.action === 'keep').length,
  unchanged: entries.filter((e) => e.action === 'unchanged').length,
})

export function previewPaymentConfigJson(data: unknown) {
  const entries = parsePaymentConfigJson(data)
  return {
    ok: true,
    summary: summarize(entries),
    entries: entries.map(({ value, channel, kind, field, ...rest }) => rest),
  }
}

export function importPaymentConfigJson(data: unknown, reason: unknown, actor: string) {
  const r = typeof reason === 'string' ? reason.trim() : ''
  if (!r) throw createError({ statusCode: 400, message: '导入原因必填（记审计）' })
  const entries = parsePaymentConfigJson(data)
  const actorWithReason = `${actor}（JSON导入：${r.slice(0, 80)}）`
  // 渠道项按 channel_type 分组写表（config 局部合并），通用项走配置中心；
  // 掩码/空保留已在 parse 阶段判为 keep，不进写入
  const channelValues = new Map<string, Record<string, unknown>>()
  const generalValues: Record<string, unknown> = {}
  for (const e of entries) {
    if (e.action !== 'update') continue
    if (e.kind === 'general') {
      generalValues[e.key] = e.value
      continue
    }
    const values = channelValues.get(e.channel!) ?? {}
    if (e.kind === 'config') {
      const config = (values.config ?? {}) as Record<string, unknown>
      config[e.field] = e.value
      values.config = config
    } else {
      values[e.field] = e.value
    }
    channelValues.set(e.channel!, values)
  }
  const appliedSet = new Set<string>()
  for (const [channel, values] of channelValues) {
    const { changed } = savePaymentChannelConfig(channel, values, actorWithReason, undefined, { configMode: 'merge' })
    for (const k of changed) appliedSet.add(k)
  }
  if (Object.keys(generalValues).length)
    for (const k of updateConfig(generalValues, actorWithReason).changed) appliedSet.add(k)
  const applied = entries.filter((e) => appliedSet.has(e.key)).map((e) => e.key)
  return { ok: true, applied, summary: summarize(entries) }
}
