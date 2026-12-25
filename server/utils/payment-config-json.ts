/**
 * 支付配置 JSON 导入/导出（与元弈梦媒 / 元弈网关同一契约，app_code=official 防串项目）。
 * 导出密钥一律掩码 ********，绝不明文；导入白名单校验、掩码/空保留原密钥、
 * 预览 diff 后确认，落库走配置中心 updateConfig（加密 + 审计 + 热生效）。
 */
import { CONFIG_DEFS, cfgValue, updateConfig } from './config'

export const PAYMENT_JSON_VERSION = 1
export const PAYMENT_APP_CODE = 'official'
const MASK = '********'

/** JSON 路径 → 配置键（字段以官网 payment 注册表为准） */
const FIELD_MAP: Record<string, string> = {
  'general.manual_enabled': 'payment.manual_enabled',
  'general.manual_hint': 'payment.manual_hint',
  'general.event_secret': 'payment.event_secret',
  'channels.wechat.enabled': 'payment.wechat.enabled',
  'channels.wechat.app_id': 'payment.wechat.app_id',
  'channels.wechat.mch_id': 'payment.wechat.mch_id',
  'channels.wechat.api_v3_key': 'payment.wechat.api_v3_key',
  'channels.wechat.private_key': 'payment.wechat.private_key',
  'channels.wechat.cert_serial': 'payment.wechat.cert_serial',
  'channels.wechat.platform_public_key': 'payment.wechat.platform_public_key',
  'channels.wechat.platform_serial': 'payment.wechat.platform_serial',
  'channels.wechat.notify_url': 'payment.wechat.notify_url',
  'channels.alipay.enabled': 'payment.alipay.enabled',
  'channels.alipay.app_id': 'payment.alipay.app_id',
  'channels.alipay.private_key': 'payment.alipay.private_key',
  'channels.alipay.public_key': 'payment.alipay.public_key',
  'channels.alipay.notify_url': 'payment.alipay.notify_url',
  'channels.alipay.return_url': 'payment.alipay.return_url',
  'channels.alipay.seller_id': 'payment.alipay.seller_id',
  'channels.alipay.sandbox': 'payment.alipay.sandbox',
}
const DEF_BY_KEY = new Map(CONFIG_DEFS.map((d) => [d.key, d]))
const isSecret = (key: string) => DEF_BY_KEY.get(key)?.type === 'secret'

export function exportPaymentConfigJson() {
  const data: any = { version: PAYMENT_JSON_VERSION, app_code: PAYMENT_APP_CODE, channels: { wechat: {}, alipay: {} }, general: {} }
  for (const [path, key] of Object.entries(FIELD_MAP)) {
    const [a, b, c] = path.split('.')
    const value = cfgValue(key)
    const out = isSecret(key) ? (String(value) !== '' ? MASK : '') : value
    if (a === 'general') data.general[b] = out
    else data.channels[b][c] = out
  }
  return data
}

type Entry = { key: string; label: string; secret: boolean; action: 'update' | 'keep' | 'unchanged'; current: string; next: string; value?: unknown }

function parsePaymentConfigJson(data: unknown): Entry[] {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw createError({ statusCode: 400, message: '导入内容必须是 JSON 对象' })
  }
  const root = data as Record<string, unknown>
  if (root.version !== PAYMENT_JSON_VERSION) throw createError({ statusCode: 400, message: `version 必须是 ${PAYMENT_JSON_VERSION}` })
  if (root.app_code !== PAYMENT_APP_CODE) {
    throw createError({ statusCode: 400, message: `app_code 必须是 ${PAYMENT_APP_CODE}（收到 ${JSON.stringify(root.app_code)}），拒绝串项目导入` })
  }
  const unknown: string[] = []
  for (const k of Object.keys(root)) if (!['version', 'app_code', 'channels', 'general'].includes(k)) unknown.push(k)
  const flat: Record<string, unknown> = {}
  const collect = (obj: unknown, prefix: string) => {
    if (obj === undefined) return
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) throw createError({ statusCode: 400, message: `${prefix} 必须是对象` })
    for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
      const path = `${prefix}.${k}`
      if (prefix === 'channels') {
        if (!['wechat', 'alipay'].includes(k)) { unknown.push(path); continue }
        collect(v, path)
      } else if (FIELD_MAP[path]) flat[path] = v
      else unknown.push(path)
    }
  }
  collect(root.channels, 'channels')
  collect(root.general, 'general')
  if (unknown.length) throw createError({ statusCode: 400, message: `存在未知键，已拒绝导入：${unknown.join('、')}` })
  if (!Object.keys(flat).length) throw createError({ statusCode: 400, message: '导入内容没有任何支付配置项' })

  const entries: Entry[] = []
  for (const [path, raw] of Object.entries(flat)) {
    const key = FIELD_MAP[path]
    const def = DEF_BY_KEY.get(key)!
    const secret = isSecret(key)
    const current = cfgValue(key)
    if (secret) {
      const configured = String(current) !== ''
      const keep = typeof raw === 'string' && (raw.trim() === '' || /^\*+$/.test(raw.trim()) || raw.includes(MASK))
      if (!keep && typeof raw !== 'string') throw createError({ statusCode: 400, message: `${path} 必须是字符串` })
      entries.push({
        key, label: def.label, secret,
        action: keep ? 'keep' : 'update',
        current: configured ? '已配置（掩码）' : '未配置',
        next: keep ? '保留原密钥' : '将更新密钥',
        value: keep ? undefined : raw,
      })
      continue
    }
    let value: unknown = raw
    if (def.type === 'boolean') {
      if (typeof raw === 'string' && ['true', '1'].includes(raw.trim().toLowerCase())) value = true
      else if (typeof raw === 'string' && ['false', '0'].includes(raw.trim().toLowerCase())) value = false
      else if (raw === 1) value = true
      else if (raw === 0) value = false
      else if (typeof raw !== 'boolean') throw createError({ statusCode: 400, message: `${path} 必须是布尔值` })
    } else if (typeof raw !== 'string') {
      throw createError({ statusCode: 400, message: `${path} 必须是字符串` })
    }
    const unchanged = value === current
    entries.push({
      key, label: def.label, secret,
      action: unchanged ? 'unchanged' : 'update',
      current: String(current) === '' ? '（空）' : String(current),
      next: String(value) === '' ? '（空）' : String(value),
      value,
    })
  }
  return entries
}

const summarize = (entries: Entry[]) => ({
  update: entries.filter((e) => e.action === 'update').length,
  keep: entries.filter((e) => e.action === 'keep').length,
  unchanged: entries.filter((e) => e.action === 'unchanged').length,
})

export function previewPaymentConfigJson(data: unknown) {
  const entries = parsePaymentConfigJson(data)
  return { ok: true, summary: summarize(entries), entries: entries.map(({ value, ...rest }) => rest) }
}

export function importPaymentConfigJson(data: unknown, reason: unknown, actor: string) {
  const r = typeof reason === 'string' ? reason.trim() : ''
  if (!r) throw createError({ statusCode: 400, message: '导入原因必填（记审计）' })
  const entries = parsePaymentConfigJson(data)
  const values: Record<string, unknown> = {}
  for (const e of entries) if (e.action === 'update') values[e.key] = e.value
  const applied = Object.keys(values).length ? updateConfig(values, `${actor}（JSON导入：${r.slice(0, 80)}）`).changed : []
  return { ok: true, applied, summary: summarize(entries) }
}
