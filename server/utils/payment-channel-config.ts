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
  checkoutKind: string
  sortOrder: number
  fields: string[]
}> = {
  wechat: {
    name: '微信支付',
    description: 'Native 扫码支付商户参数',
    checkoutKind: 'native_qr',
    sortOrder: 20,
    fields: [
      'app_id', 'mch_id', 'api_v3_key', 'private_key',
      'cert_serial', 'platform_public_key', 'platform_serial', 'notify_url',
    ],
  },
  alipay: {
    name: '支付宝',
    description: '电脑网站支付商户参数',
    checkoutKind: 'official_payment',
    sortOrder: 10,
    fields: [
      'app_id', 'private_key', 'public_key',
      'notify_url', 'return_url', 'seller_id', 'sandbox',
    ],
  },
}

export const legacyChannelKey = (channel: string, field: string) =>
  `payment.${channel}.${field}`

/** 校验并规整 channel_type：小写 slug，自由填写但不接受空格/点号（防与旧键混淆） */
export function normalizeChannelType(raw: unknown): string {
  const channel = String(raw ?? '').trim().toLowerCase()
  if (!/^[a-z][a-z0-9_-]{0,31}$/.test(channel))
    throw createError({
      statusCode: 400,
      message: 'channel_type 须为小写字母开头、仅含字母/数字/下划线/连字符的标识（最长 32 位）',
    })
  return channel
}

/** 解析旧配置键 payment.wechat.xxx / payment.alipay.xxx，非历史渠道键返回 null */
export function parseLegacyPaymentChannelKey(key: string): { channel: string, field: string } | null {
  const m = /^payment\.(wechat|alipay)\.([a-z0-9_]+)$/.exec(key)
  if (!m) return null
  const channel = m[1]!
  const field = m[2]!
  if (field !== 'enabled' && !LEGACY_CHANNEL_META[channel]!.fields.includes(field)) return null
  return { channel, field }
}

/** 敏感字段判定：历史渠道看注册表，通用渠道按字段名启发式（回显掩码、保存掩码保留） */
export function isSecretConfigField(channel: string, field: string): boolean {
  const def = getConfigDef(legacyChannelKey(channel, field))
  if (def) return def.type === 'secret'
  return /(secret|private|password|passwd|token|api_?key|access_?key)/i.test(field)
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
  appCode: string
  channel: string
  checkoutKind: string
  name: string
  description: string
  status: number
  enabled: boolean
  sortOrder: number
  /** 商户参数明文（仅服务端内部使用，绝不进响应；响应走 admin 视图脱敏） */
  config: Record<string, PaymentChannelConfigValue>
  extra: Record<string, unknown>
  hasAdapter: boolean
  source: 'table' | 'legacy-fallback'
  decryptError: boolean
  updatedAt: string | null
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
  for (const [field, v] of Object.entries(raw ?? {})) {
    if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') out[field] = v
  }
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
    raw[field] = cfgValue(legacyChannelKey(channel, field))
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
      meta.checkoutKind,
      meta.name,
      meta.description,
      legacy.enabled ? 1 : 0,
      meta.sortOrder,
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
  let decryptError = false
  if (row.config_encrypted) {
    const plain = decryptConfigSecret(row.config_encrypted)
    if (plain === null) decryptError = true
    else {
      try { config = normalizeConfig(channel, JSON.parse(plain)) } catch { decryptError = true }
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
    appCode: row.app_code,
    channel,
    checkoutKind: row.checkout_kind || meta?.checkoutKind || '',
    name: row.name || meta?.name || channel,
    description: row.description || meta?.description || '',
    status: row.status === 1 ? 1 : 0,
    enabled: row.status === 1,
    sortOrder: Number.isInteger(row.sort_order) ? row.sort_order : meta?.sortOrder ?? 0,
    config,
    extra,
    hasAdapter: hasPaymentAdapter(channel),
    source,
    decryptError,
    updatedAt: row.updated_at ?? null,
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
    throw createError({ statusCode: 400, message: `config 字段名无效：${field}` })
  const def = getConfigDef(legacyChannelKey(channel, field))
  if (def) {
    const value = validateConfigValue(legacyChannelKey(channel, field), raw)
    return typeof value === 'boolean' || typeof value === 'number' ? value : String(value)
  }
  if (typeof raw === 'boolean' || typeof raw === 'number') {
    if (typeof raw === 'number' && !Number.isFinite(raw))
      throw createError({ statusCode: 400, message: `config.${field} 必须是有限数字` })
    return raw
  }
  if (typeof raw !== 'string')
    throw createError({ statusCode: 400, message: `config.${field} 必须是文本/数字/布尔` })
  const v = raw.trim()
  if (v.length > 8000)
    throw createError({ statusCode: 400, message: `config.${field} 不能超过 8000 字` })
  return v
}

export type SavePaymentChannelOptions = {
  /** 新增模式：渠道已存在则 409 */
  createOnly?: boolean
  /** config 对象写入方式：replace=表单全量（删掉的键消失），merge=JSON 导入局部合并 */
  configMode?: 'replace' | 'merge'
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
  let sortOrder: number | undefined
  const metaValues: Partial<Record<'name' | 'description' | 'checkout_kind', string>> = {}
  // config 变更：field -> 值；null = 删除；'keep' = 掩码保留
  const configChanges = new Map<string, PaymentChannelConfigValue | null | 'keep'>()
  let extraValue: Record<string, unknown> | undefined
  let configObjectSeen = false

  const planConfigEntry = (field: string, raw: unknown, fromObject: boolean) => {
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

  for (const [field, raw] of entries) {
    if (field === 'channel_type') {
      nextChannel = normalizeChannelType(raw)
      continue
    }
    if (field === 'enabled' || field === 'status') {
      if (raw === null) status = 0
      else if (field === 'status') {
        if (raw !== 0 && raw !== 1 && raw !== '0' && raw !== '1')
          throw createError({ statusCode: 400, message: 'status 必须是 0 或 1' })
        status = Number(raw)
      } else if (typeof raw === 'boolean') status = raw ? 1 : 0
      else if (typeof raw === 'string' && ['true', '1'].includes(raw.trim().toLowerCase())) status = 1
      else if (typeof raw === 'string' && ['false', '0'].includes(raw.trim().toLowerCase())) status = 0
      else throw createError({ statusCode: 400, message: 'enabled 必须是布尔值' })
      continue
    }
    if (field === 'sort_order') {
      if (raw === null) sortOrder = meta?.sortOrder ?? 0
      else {
        const n = typeof raw === 'number' ? raw : typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : NaN
        if (!Number.isInteger(n) || n < -9999 || n > 9999)
          throw createError({ statusCode: 400, message: 'sort_order 必须是 -9999 到 9999 的整数' })
        sortOrder = n
      }
      continue
    }
    if (field === 'name' || field === 'description' || field === 'checkout_kind') {
      const fallback = field === 'name' ? meta?.name ?? channel
        : field === 'description' ? meta?.description ?? '' : meta?.checkoutKind ?? ''
      if (raw === null) { metaValues[field] = fallback; continue }
      if (typeof raw !== 'string')
        throw createError({ statusCode: 400, message: `${field} 必须是文本` })
      const v = raw.trim()
      if (v.length > (field === 'description' ? 300 : 100))
        throw createError({ statusCode: 400, message: `${field} 过长` })
      metaValues[field] = v || fallback
      continue
    }
    if (field === 'config') {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw))
        throw createError({ statusCode: 400, message: 'config 必须是对象（键值）' })
      configObjectSeen = true
      for (const [k, v] of Object.entries(raw as Record<string, unknown>))
        planConfigEntry(k, v, true)
      continue
    }
    if (field === 'extra') {
      if (raw === null) { extraValue = {}; continue }
      if (!raw || typeof raw !== 'object' || Array.isArray(raw))
        throw createError({ statusCode: 400, message: 'extra 必须是 JSON 对象' })
      extraValue = raw as Record<string, unknown>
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
    if (opts.createOnly && row)
      throw createError({ statusCode: 409, message: `渠道 ${channel} 已存在，请直接编辑` })
    if (nextChannel !== channel && getRow(nextChannel, db))
      throw createError({ statusCode: 409, message: `渠道 ${nextChannel} 已存在，不能改名覆盖` })
    const before: PaymentChannelConfigView = row ? rowToView(row) : {
      id: `${PAYMENT_CHANNEL_APP_CODE}:${channel}`,
      appCode: PAYMENT_CHANNEL_APP_CODE,
      channel,
      checkoutKind: meta?.checkoutKind ?? '',
      name: meta?.name ?? channel,
      description: meta?.description ?? '',
      status: 0,
      enabled: false,
      sortOrder: meta?.sortOrder ?? 0,
      config: normalizeConfig(channel, {}),
      extra: {},
      hasAdapter: hasPaymentAdapter(channel),
      source: 'table',
      decryptError: false,
      updatedAt: null,
    }

    // config 全量替换时，未出现的旧键删除（掩码保留的键除外）
    const nextConfig: Record<string, PaymentChannelConfigValue> =
      configObjectSeen && opts.configMode !== 'merge' ? {} : { ...before.config }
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
    const nextSort = sortOrder ?? before.sortOrder
    if (nextSort !== before.sortOrder) {
      audit(`payment.${channel}.sort_order`, String(before.sortOrder), String(nextSort))
      changed.push(`payment.${channel}.sort_order`)
    }
    const nextName = metaValues.name ?? before.name
    const nextDescription = metaValues.description ?? before.description
    const nextCheckoutKind = metaValues.checkout_kind ?? before.checkoutKind
    for (const [column, cur, next] of [
      ['name', before.name, nextName],
      ['description', before.description, nextDescription],
      ['checkout_kind', before.checkoutKind, nextCheckoutKind],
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
        if (configObjectSeen && opts.configMode !== 'merge' && field in before.config) {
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
  const configEntries = Object.entries(view.config).map(([field, raw]) => {
    const secret = isSecretConfigField(view.channel, field)
    return {
      key: field,
      value: secret ? (String(raw) !== '' ? '********' : '') : raw,
      secret,
      configured: String(raw) !== '',
    }
  })
  const maskedConfig: Record<string, PaymentChannelConfigValue> = {}
  for (const e of configEntries) maskedConfig[e.key] = e.value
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
      label: def?.label ?? field,
      description: def?.description ?? '',
      type: def?.type ?? (secret ? 'secret' : typeof raw === 'boolean' ? 'boolean' : 'string'),
      placeholder: def?.placeholder ?? null,
      envName: def?.env ?? null,
      value: secret ? maskConfigSecret(String(raw)) : raw,
      configured: secret ? String(raw) !== '' : true,
      hasDbValue: true,
      source: view.source,
      sourceLabel: view.source === 'table'
        ? '支付渠道表 payment_channel_configs'
        : '旧配置键双读回落（整段解密失败）',
      decryptError: secret && view.decryptError,
    }
  })
  return {
    id: view.id,
    app_code: view.appCode,
    channel: view.channel,
    channel_type: view.channel,
    checkout_kind: view.checkoutKind,
    name: view.name,
    description: view.description,
    status: view.status,
    enabled: view.enabled,
    sort_order: view.sortOrder,
    config: maskedConfig,
    configEntries,
    extra: view.extra,
    hasAdapter: view.hasAdapter,
    adapterLabel: view.hasAdapter ? '已有运行时适配器' : '无运行时适配器，仅维护配置',
    source: view.source,
    decryptError: view.decryptError,
    updated_at: view.updatedAt,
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
    item.hasDbValue = true
    item.source = f.source
    item.sourceLabel = f.sourceLabel
    item.decryptError = f.decryptError
  }
  return data
}
