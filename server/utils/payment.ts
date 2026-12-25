import {
  createDecipheriv,
  createHash,
  createHmac,
  createSign,
  createVerify,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { useDb } from './db'
import { cfgBool, cfgString, listConfig } from './config'
import {
  ensurePaymentChannelConfigSchema,
  getPaymentChannelConfig,
  hasPaymentAdapter,
  listPaymentChannelConfigs,
  paymentChannelAdminView,
  paymentChannelLabel,
  paymentCheckoutAdminMeta,
  paymentCheckoutLabel,
  paymentCheckoutOption,
  paymentConfigFieldLabel,
  PAYMENT_CHANNEL_APP_CODE,
} from './payment-channel-config'
import { ensureContentSchema } from './content'

/**
 * 官网支付：统一支付契约（PAY2）+ 真实渠道适配器（PAY4）。
 *
 * 官网只管业务侧三件事：建单核价、事件消费履约、退款审核。
 * - app_code='official'，biz_order_no 前缀 OF，payment_no 前缀 PAYOF，金额一律整数分；
 * - 商品快照建单时锁定（名称/单价/数量/权益版本 + snapshot_hash），事后改价不影响存量单；
 * - 履约只认验签回调（微信/支付宝 notify）或主动查单的渠道结果，不认支付成功页跳转；
 * - 渠道开关默认关、未配置不假下单：个人收款码 + 后台手工开通保留为补录通道；
 * - 各项目独立商户主体：官网商户参数进支付渠道专用表 payment_channel_configs
 *   （app_code='official'，整段加密；旧 payment.wechat.* 与 payment.alipay.* 键仅双读回落一版），不复制别项目密钥，
 *   密钥不进日志/响应（错误信息只报渠道 code 与配置键名，绝不回显值）。
 * - 微信 Native（APIv3 签名下单拿 code_url）/ 支付宝电脑网站支付
 *   （alipay.trade.page.pay 签名跳转 URL）形态参考梦媒 meta-payment-core，
 *   逻辑按官网配置键（cert_serial_no / alipay_public_key 等既有命名）独立实现。
 */

export const PAY_APP_CODE = 'official'
export const PAY_ORDER_PREFIX = 'OF'
export type PayChannel = string
export type OrderStatus = 'pending' | 'paid' | 'closed' | 'refunding' | 'refunded' | 'failed'

export function ensurePaymentSchema(db: DatabaseSync = useDb()) {
  ensureContentSchema(db)
  ensurePaymentChannelConfigSchema(db)
  db.exec(`
CREATE TABLE IF NOT EXISTS pay_orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  app_code TEXT NOT NULL DEFAULT 'official',
  biz_order_no TEXT NOT NULL UNIQUE,
  payment_no TEXT UNIQUE,
  channel TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  user_key TEXT NOT NULL,
  collection_id INTEGER REFERENCES collections(id) ON DELETE SET NULL,
  post_id INTEGER REFERENCES posts(id) ON DELETE SET NULL,
  subject TEXT NOT NULL,
  amount_fen INTEGER NOT NULL,
  snapshot TEXT NOT NULL,
  snapshot_hash TEXT NOT NULL,
  idempotency_key TEXT NOT NULL UNIQUE,
  channel_trade_no TEXT,
  entitlement_id INTEGER,
  paid_at TEXT,
  expires_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_pay_orders_user ON pay_orders(user_key, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_pay_orders_status ON pay_orders(status, created_at DESC);

CREATE TABLE IF NOT EXISTS pay_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id TEXT NOT NULL UNIQUE,
  type TEXT NOT NULL,
  biz_order_no TEXT NOT NULL,
  payment_no TEXT NOT NULL DEFAULT '',
  channel TEXT NOT NULL DEFAULT '',
  amount_fen INTEGER,
  refund_no TEXT,
  payload TEXT NOT NULL,
  result TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_pay_events_order ON pay_events(biz_order_no, id);

CREATE TABLE IF NOT EXISTS pay_refunds (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  refund_no TEXT NOT NULL UNIQUE,
  biz_order_no TEXT NOT NULL,
  payment_no TEXT NOT NULL DEFAULT '',
  amount_fen INTEGER NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending_review',
  requested_by TEXT NOT NULL DEFAULT '',
  reviewed_by TEXT NOT NULL DEFAULT '',
  review_note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_pay_refunds_status ON pay_refunds(status, id DESC);
`)
  // PAY4：存渠道支付参数（微信 code_url / 支付宝跳转 URL），幂等重放直接回同一参数，
  // 不重复向渠道下单。存量库增量加列，新库同样走这里补齐。
  const cols = db.prepare('PRAGMA table_info(pay_orders)').all() as { name: string }[]
  if (!cols.some((c) => c.name === 'pay_url'))
    db.exec('ALTER TABLE pay_orders ADD COLUMN pay_url TEXT')
}

/* ---------------------------------------------------------- 渠道开关 */

/**
 * 可用判定按「渠道 + 结算方式」分发：必填项随结算方式走（如微信扫码要商户号与证书
 * 序列号，支付宝跳转要应用私钥与支付宝公钥），缺回调地址就算下单成功也收不到回调。
 * 不支持的组合 available 恒 false 并明示原因，下单直接 409，不假下单。
 */
export function channelState(channel: string) {
  const view = getPaymentChannelConfig(channel)
  const adapter = hasPaymentAdapter(channel)
  const option = paymentCheckoutOption(channel, view?.checkout_kind ?? '')
  const enabled = view?.status === 1
  const missing = option
    ? option.required_fields
      .filter((f) => !String(view?.config[f] ?? '').trim())
      .map((f) => paymentConfigFieldLabel(channel, f))
    : []
  // 接口密钥必须是 32 字节，否则回调解密必失败——配置阶段就明示不可用
  if (channel === 'wechat' && option) {
    const k = String(view?.config.api_v3_key ?? '').trim()
    if (k && Buffer.byteLength(k, 'utf8') !== 32)
      missing.push(`${paymentConfigFieldLabel(channel, 'api_v3_key')}（须为 32 字节）`)
  }
  const unsupported_reason = !adapter
    ? '该渠道暂未接通结算，仅维护配置'
    : !option
      ? `${paymentChannelLabel(channel)}「${paymentCheckoutLabel(channel, view?.checkout_kind ?? '')}」暂未接通，请在后台支付配置里改成受支持的结算方式`
      : null
  return {
    channel,
    channel_type: channel,
    name: view?.name ?? paymentChannelLabel(channel),
    channel_label: paymentChannelLabel(channel),
    checkout_kind: view?.checkout_kind ?? '',
    checkout_label: paymentCheckoutLabel(channel, view?.checkout_kind ?? ''),
    checkout_supported: !!option,
    presentation: option?.presentation ?? null,
    presentation_label: option?.presentation_label ?? null,
    unsupported_reason,
    status: view?.status ?? 0,
    sort_order: view?.sort_order ?? 0,
    enabled,
    has_adapter: adapter,
    adapter_label: option ? `可结算 · ${option.presentation_label}` : unsupported_reason,
    configured: !!option && !!view && missing.length === 0,
    missing,
    available: !!option && enabled && missing.length === 0,
  }
}

export function paymentChannels() {
  ensurePaymentSchema()
  return {
    app_code: PAY_APP_CODE,
    // 按表 sort_order 降序展示（数值越大越靠前）
    channels: listPaymentChannelConfigs().map((view) => {
      const { missing, ...rest } = channelState(view.channel)
      return {
        ...rest,
        description: view.description,
        // 只明示缺几项，不回显任何商户参数值
        missing_count: missing.length,
      }
    }),
    manual: {
      enabled: cfgBool('payment.manual_enabled'),
      hint: cfgString('payment.manual_hint'),
    },
    event_secret_configured: Boolean(cfgString('payment.event_secret').trim()),
  }
}

/** 后台支付配置页数据：渠道双卡走表接口，通用宽卡仍走配置中心项 */
export function adminPaymentChannelsView() {
  ensurePaymentSchema()
  // 通用项在本接口统一输出 snake_case（配置中心列表本身仍是全站共用形状）
  const general = (listConfig().groups.find((g) => g.id === 'payment')?.items
    .filter((i) => !i.key.startsWith('payment.wechat.') && !i.key.startsWith('payment.alipay.')) ?? [])
    .map((i: any) => ({
      key: i.key, group: i.group, label: i.label, description: i.description,
      type: i.type, options: i.options, min: i.min, max: i.max,
      placeholder: i.placeholder, env_name: i.envName, default_value: i.defaultValue,
      value: i.value, configured: i.configured, has_db_value: i.hasDbValue,
      source: i.source, source_label: i.sourceLabel, env_error: i.envError,
      decrypt_error: i.decryptError, restart_required: i.restartRequired,
      updated_at: i.updatedAt, updated_by: i.updatedBy,
    }))
  return {
    ok: true,
    app_code: PAYMENT_CHANNEL_APP_CODE,
    channels: listPaymentChannelConfigs().map((view) => ({
      ...paymentChannelAdminView(view),
      state: (() => {
        const { missing, ...rest } = channelState(view.channel)
        return { ...rest, missing, missing_count: missing.length }
      })(),
    })),
    general,
    ...paymentCheckoutAdminMeta(),
  }
}

/* ---------------------------------------------------------- 建单核价 */

function stamp(now = new Date()) {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}${p(now.getHours())}${p(now.getMinutes())}${p(now.getSeconds())}`
}
export const genBizOrderNo = () => `${PAY_ORDER_PREFIX}${stamp()}${randomBytes(6).toString('hex').toUpperCase()}`
export const genPaymentNo = () => `PAY${PAY_ORDER_PREFIX}${stamp()}${randomBytes(6).toString('hex').toUpperCase()}`
export const genRefundNo = () => `RF${PAY_ORDER_PREFIX}${stamp()}${randomBytes(6).toString('hex').toUpperCase()}`

export type OrderRow = {
  id: number; app_code: string; biz_order_no: string; payment_no: string | null
  channel: string; status: OrderStatus; user_key: string
  collection_id: number | null; post_id: number | null; subject: string
  amount_fen: number; snapshot: string; snapshot_hash: string; idempotency_key: string
  channel_trade_no: string | null; entitlement_id: number | null
  paid_at: string | null; expires_at: string | null; created_at: string; updated_at: string
  pay_url: string | null
}

export function getOrder(bizOrderNo: string, db: DatabaseSync = useDb()): OrderRow | undefined {
  ensurePaymentSchema(db)
  return db.prepare('SELECT * FROM pay_orders WHERE biz_order_no = ?').get(bizOrderNo) as OrderRow | undefined
}

export function publicOrder(o: OrderRow) {
  return {
    appCode: o.app_code, bizOrderNo: o.biz_order_no, paymentNo: o.payment_no,
    channel: o.channel, status: o.status, subject: o.subject, amountFen: o.amount_fen,
    snapshot: JSON.parse(o.snapshot), snapshotHash: o.snapshot_hash,
    idempotencyKey: o.idempotency_key, paidAt: o.paid_at, expiresAt: o.expires_at,
    createdAt: o.created_at,
  }
}

export type ChannelPayment = {
  channel: 'wechat' | 'alipay'
  checkout_kind: string
  checkout_label: string
  presentation: 'qr' | 'redirect'
  mode: 'qr' | 'redirect'
  /** 微信 Native 二维码内容，前端渲染二维码 */
  code_url?: string
  /** 支付宝电脑网站支付跳转地址 */
  redirect_url?: string
}

/**
 * 建业务订单：服务端按现价核价并锁定快照，前端传来的金额一律不采信。
 * 同一 idempotencyKey 重放返回同一订单（参数不一致则 409）及同一支付参数。
 * 真实渠道未开通/未配置直接 409 不建单（不假下单）；渠道 available 时真下单：
 * 先落 pending 单再调渠道，渠道失败把单置 failed 并 502 明示（可换新单重试），
 * 绝不留一笔「以为能付」的假单。manual 建待手工确认单。
 */
export async function createOrder(input: {
  userKey: string; channel: PayChannel; collectionId?: number | null; postId?: number | null
  idempotencyKey?: string; attempt?: number
  /** 支付宝支付完成跳回的站内路径（只认 /paid、/courses 开头，域名取配置中心） */
  returnPath?: string
}, db: DatabaseSync = useDb()): Promise<{ order: OrderRow; replayed: boolean; payment: ChannelPayment | null }> {
  ensurePaymentSchema(db)
  const userKey = String(input.userKey ?? '').trim()
  if (!userKey || userKey.length > 200) throw createError({ statusCode: 400, message: '请填写购买凭证（邮箱或凭证号）' })
  const channel = String(input.channel ?? '').trim().toLowerCase()
  if (!/^[a-z][a-z0-9_-]{0,31}$/.test(channel))
    throw createError({ statusCode: 400, message: '支付渠道无效' })
  const collectionId = input.collectionId ? Number(input.collectionId) : null
  const postId = input.postId ? Number(input.postId) : null
  if (!collectionId && !postId) throw createError({ statusCode: 400, message: '请选择合集或单篇' })
  if (collectionId && postId) throw createError({ statusCode: 400, message: '合集与单篇只能选一个' })

  // 服务端核价：合集看 collections.price，单篇看 posts.price（均为整数分）
  let subject = ''
  let amountFen = 0
  let snapshot: Record<string, unknown>
  if (collectionId) {
    const c = db.prepare('SELECT id, slug, title, access, price, status FROM collections WHERE id = ?').get(collectionId) as any
    if (!c || c.status !== 'published') throw createError({ statusCode: 404, message: '合集不存在' })
    if (c.access !== 'paid' || !(c.price > 0)) throw createError({ statusCode: 400, message: '该合集无需付费' })
    subject = c.title; amountFen = c.price
    snapshot = { kind: 'collection', collectionId: c.id, slug: c.slug, title: c.title, unitPriceFen: c.price, quantity: 1, entitlementVersion: 1 }
  } else {
    const p = db.prepare('SELECT id, slug, title, access, price, status, collection_id FROM posts WHERE id = ?').get(postId) as any
    if (!p || p.status !== 'published') throw createError({ statusCode: 404, message: '文章不存在' })
    if (!(p.price > 0)) throw createError({ statusCode: 400, message: '该单篇未单独售价，请购买所属合集' })
    subject = p.title; amountFen = p.price
    snapshot = { kind: 'post', postId: p.id, slug: p.slug, title: p.title, unitPriceFen: p.price, quantity: 1, entitlementVersion: 1 }
  }
  if (!Number.isInteger(amountFen) || amountFen <= 0)
    throw createError({ statusCode: 400, message: '商品价格无效（须为正整数分）' })

  if (channel === 'manual') {
    if (!cfgBool('payment.manual_enabled'))
      throw createError({ statusCode: 409, message: '手工开通通道已关闭' })
  } else {
    const st = channelState(channel)
    if (!st.checkout_supported)
      throw createError({ statusCode: 409, message: `${st.unsupported_reason}，不能下单；请走个人收款码 + 后台手工开通` })
    if (!st.available)
      throw createError({ statusCode: 409, message: `${st.name}未开通（开关未开或商户参数未填齐${st.missing.length ? `，还缺：${st.missing.join('、')}` : ''}），请走个人收款码 + 后台手工开通` })
  }

  const attempt = Number.isInteger(input.attempt) && (input.attempt as number) >= 1 ? (input.attempt as number) : 1
  const bizOrderNo = genBizOrderNo()
  const idempotencyKey = String(input.idempotencyKey ?? '').trim() || `${bizOrderNo}:${channel}:${attempt}`
  const existing = db.prepare('SELECT * FROM pay_orders WHERE idempotency_key = ?').get(idempotencyKey) as OrderRow | undefined
  if (existing) {
    if (existing.user_key !== userKey || existing.channel !== channel || existing.amount_fen !== amountFen
      || existing.collection_id !== collectionId || existing.post_id !== postId)
      throw createError({ statusCode: 409, message: '幂等键已用于另一笔订单' })
    if (existing.status === 'failed' || existing.status === 'closed')
      throw createError({ statusCode: 409, message: '该订单已失效，请重新下单' })
    // 重放：已有支付参数直接回；pending 但无参数（上次调渠道中途崩）则补调一次
    let payment: ChannelPayment | null = null
    if (channel !== 'manual' && existing.status === 'pending') {
      payment = existing.pay_url
        ? paymentFromStored(channel, existing.pay_url)
        : await placeChannelOrder(existing, input.returnPath, db)
    }
    return { order: getOrder(existing.biz_order_no, db)!, replayed: true, payment }
  }
  const snapshotText = JSON.stringify(snapshot)
  const snapshotHash = createHash('sha256').update(snapshotText).digest('hex')
  const expiresAt = new Date(Date.now() + 30 * 60_000).toISOString()
  db.prepare(
    `INSERT INTO pay_orders(app_code, biz_order_no, payment_no, channel, status, user_key,
       collection_id, post_id, subject, amount_fen, snapshot, snapshot_hash, idempotency_key, expires_at)
     VALUES('official', ?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(bizOrderNo, channel === 'manual' ? null : genPaymentNo(), channel, userKey,
    collectionId, postId, subject, amountFen, snapshotText, snapshotHash, idempotencyKey, expiresAt)
  const order = getOrder(bizOrderNo, db)!
  if (channel === 'manual') return { order, replayed: false, payment: null }
  const payment = await placeChannelOrder(order, input.returnPath, db)
  return { order: getOrder(bizOrderNo, db)!, replayed: false, payment }
}

function paymentFromStored(channel: 'wechat' | 'alipay', payUrl: string): ChannelPayment {
  const option = paymentCheckoutOption(channel, getPaymentChannelConfig(channel)?.checkout_kind ?? '')
  const presentation = option?.presentation ?? (channel === 'wechat' ? 'qr' : 'redirect')
  return {
    channel,
    checkout_kind: option?.value ?? '',
    checkout_label: option?.label ?? paymentChannelLabel(channel),
    presentation,
    mode: presentation,
    ...(presentation === 'qr' ? { code_url: payUrl } : { redirect_url: payUrl }),
  }
}

/** 向真实渠道下单并把支付参数落库；失败置 failed + 502（不留假单） */
async function placeChannelOrder(
  order: OrderRow, returnPath: string | undefined, db: DatabaseSync,
): Promise<ChannelPayment> {
  const channel = order.channel as 'wechat' | 'alipay'
  // 按渠道 + 结算方式分发呈现：微信扫码出二维码，支付宝电脑网站跳转
  const option = paymentCheckoutOption(channel, getPaymentChannelConfig(channel)?.checkout_kind ?? '')
  if (!option)
    throw createError({
      statusCode: 409,
      message: `${paymentChannelLabel(channel)}当前结算方式暂未接通，不能下单；请走个人收款码 + 后台手工开通`,
    })
  try {
    const payment = option.channel === 'wechat' && option.value === 'native_qr'
      ? await wechatNativeOrder(order)
      : option.channel === 'alipay' && option.value === 'face_to_face'
        ? await alipayFaceToFaceOrder(order)
        : alipayPagePayOrder(order, returnPath)
    const payUrl = payment.code_url ?? payment.redirect_url ?? ''
    db.prepare("UPDATE pay_orders SET pay_url = ?, updated_at = datetime('now') WHERE biz_order_no = ?")
      .run(payUrl, order.biz_order_no)
    return payment
  } catch (e: any) {
    db.prepare("UPDATE pay_orders SET status = 'failed', updated_at = datetime('now') WHERE biz_order_no = ? AND status = 'pending'")
      .run(order.biz_order_no)
    throw createError({
      statusCode: 502,
      message: `${paymentChannelLabel(channel)}下单失败：${String(e?.message ?? e).slice(0, 300)}`,
    })
  }
}

/* ---------------------------------------------------------- 渠道适配器（PAY4） */

/** 配置里粘贴的密钥常只有 base64 正文或带字面量 \n，统一规整成 PEM */
export function normalizePemKey(raw: string, kind: 'PRIVATE KEY' | 'PUBLIC KEY'): string {
  const text = String(raw ?? '').trim()
  if (!text) return ''
  if (text.includes('-----BEGIN')) return text.replace(/\\n/g, '\n')
  const lines = text.replace(/\s+/g, '').match(/.{1,64}/g) ?? []
  return `-----BEGIN ${kind}-----\n${lines.join('\n')}\n-----END ${kind}-----\n`
}

/** 分转元字符串（整数运算）：1050 → '10.50' */
export function fenToYuan(fen: number): string {
  if (!Number.isInteger(fen) || fen <= 0) throw new Error(`金额必须是正整数分，收到 ${fen}`)
  return `${Math.floor(fen / 100)}.${String(fen % 100).padStart(2, '0')}`
}

/** 元字符串转分（字符串解析防浮点）：'10.5' → 1050 */
export function yuanToFen(yuan: string | number): number {
  const text = String(yuan ?? '').trim()
  const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(text)
  if (!m) throw new Error(`金额格式非法（元）：${text || '(空)'}`)
  const fen = Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0') || '0')
  if (!Number.isSafeInteger(fen)) throw new Error(`金额超出安全范围：${text}`)
  return fen
}

const CHANNEL_HTTP_TIMEOUT_MS = 10_000

/* ---- 微信 APIv3 ---- */

const WECHAT_API_HOST = 'https://api.mch.weixin.qq.com'

function wechatCfg() {
  const c = getPaymentChannelConfig('wechat')?.config ?? {}
  const str = (f: string) => String(c[f] ?? '').trim()
  return {
    app_id: str('app_id'),
    mch_id: str('mch_id'),
    api_v3_key: str('api_v3_key'),
    private_key: str('private_key'),
    cert_serial_no: str('cert_serial_no'),
    platform_public_key: str('platform_public_key'),
    platform_cert_serial_no: str('platform_cert_serial_no'),
    notify_url: str('notify_url'),
    webhook_tolerance_seconds: Number(c.webhook_tolerance_seconds) || 300,
  }
}

function rsaSha256Sign(private_key_pem: string, message: string): string {
  return createSign('RSA-SHA256').update(message, 'utf8')
    .sign(normalizePemKey(private_key_pem, 'PRIVATE KEY'), 'base64')
}

function rsaSha256Verify(public_key_pem: string, message: string, signatureBase64: string): boolean {
  try {
    return createVerify('RSA-SHA256').update(message, 'utf8')
      .verify(normalizePemKey(public_key_pem, 'PUBLIC KEY'), signatureBase64, 'base64')
  } catch {
    return false
  }
}

/** 带 WECHATPAY2-SHA256-RSA2048 签名的 APIv3 请求；应答带签名头时验签 */
async function wechatRequest(method: 'GET' | 'POST', urlPath: string, bodyObj?: Record<string, unknown>) {
  const c = wechatCfg()
  const body = bodyObj ? JSON.stringify(bodyObj) : ''
  const timestamp = String(Math.floor(Date.now() / 1000))
  const nonce = randomBytes(16).toString('hex')
  const signature = rsaSha256Sign(c.private_key, `${method}\n${urlPath}\n${timestamp}\n${nonce}\n${body}\n`)
  const authorization =
    `WECHATPAY2-SHA256-RSA2048 mchid="${c.mch_id}",nonce_str="${nonce}",` +
    `timestamp="${timestamp}",serial_no="${c.cert_serial_no}",signature="${signature}"`
  let res: Response
  // API Base 地址不再配置：固定微信官方默认地址
  try {
    res = await fetch(`${WECHAT_API_HOST}${urlPath}`, {
      method,
      headers: {
        Authorization: authorization,
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'User-Agent': 'meta-tactics-official-website/1.0',
      },
      body: method === 'POST' ? body : undefined,
      signal: AbortSignal.timeout(CHANNEL_HTTP_TIMEOUT_MS),
    })
  } catch (e: any) {
    throw new Error(`微信接口网络请求失败：${String(e?.message ?? e).slice(0, 200)}`)
  }
  const text = await res.text()
  const respSignature = res.headers.get('wechatpay-signature')
  if (respSignature) {
    const ok = rsaSha256Verify(
      c.platform_public_key,
      `${res.headers.get('wechatpay-timestamp') ?? ''}\n${res.headers.get('wechatpay-nonce') ?? ''}\n${text}\n`,
      respSignature,
    )
    if (!ok) throw new Error('微信应答验签失败（平台公钥配置错误或应答被篡改）')
  }
  let json: any = null
  if (text) { try { json = JSON.parse(text) } catch { /* 非 JSON 按 HTTP 状态报错 */ } }
  if (!res.ok)
    throw new Error(`${json?.code ?? `HTTP_${res.status}`}：${String(json?.message ?? text).slice(0, 200)}`)
  return json ?? {}
}

async function wechatNativeOrder(order: OrderRow): Promise<ChannelPayment> {
  const c = wechatCfg()
  const res = await wechatRequest('POST', '/v3/pay/transactions/native', {
    appid: c.app_id,
    mchid: c.mch_id,
    description: order.subject.slice(0, 120),
    out_trade_no: order.biz_order_no,
    notify_url: c.notify_url,
    // 与订单 expires_at 对齐，过期未付自动关单
    ...(order.expires_at ? { time_expire: new Date(order.expires_at).toISOString().replace(/\.\d{3}Z$/, '+00:00') } : {}),
    amount: { total: order.amount_fen, currency: 'CNY' },
  })
  if (!res?.code_url) throw new Error('Native 下单成功但未返回 code_url')
  return { channel: 'wechat', checkout_kind: 'native_qr', checkout_label: 'Native二维码', presentation: 'qr', mode: 'qr', code_url: String(res.code_url) }
}

/** 解密微信回调 resource：AES-256-GCM，key=APIv3 密钥 UTF-8 字节，末 16 字节为 tag */
export function decryptWechatResource(
  api_v3_key: string,
  resource: { ciphertext: string; nonce: string; associated_data?: string },
): any {
  const key = Buffer.from(String(api_v3_key ?? ''), 'utf8')
  if (key.length !== 32) throw new Error(`API v3 Key 必须是 32 字节，当前 ${key.length} 字节`)
  const ciphertext = Buffer.from(String(resource?.ciphertext ?? ''), 'base64')
  if (ciphertext.length <= 16) throw new Error('回调 resource.ciphertext 异常（过短）')
  const decipher = createDecipheriv(
    'aes-256-gcm', key, Buffer.from(String(resource.nonce ?? ''), 'utf8'),
  )
  decipher.setAuthTag(ciphertext.subarray(ciphertext.length - 16))
  if (resource.associated_data) decipher.setAAD(Buffer.from(resource.associated_data, 'utf8'))
  const plain = Buffer.concat([
    decipher.update(ciphertext.subarray(0, ciphertext.length - 16)),
    decipher.final(),
  ]).toString('utf8')
  return JSON.parse(plain)
}

/* ---- 支付宝 RSA2 ---- */

function alipayCfg() {
  const c = getPaymentChannelConfig('alipay')?.config ?? {}
  const str = (f: string) => String(c[f] ?? '').trim()
  return {
    app_id: str('app_id'),
    private_key: str('private_key'),
    alipay_public_key: str('alipay_public_key'),
    notify_url: str('notify_url'),
    return_url: str('return_url'),
    seller_id: str('seller_id'),
    sandbox: c.sandbox === true,
    gateway_url: str('gateway_url'),
  }
}

function alipayGateway() {
  const c = alipayCfg()
  if (c.sandbox) return 'https://openapi-sandbox.dl.alipaydev.com/gateway.do'
  // 模板预填的官方网关可改，但只认支付宝域名，防把签名请求发去别处
  if (/^https:\/\/[a-z0-9.-]+\.alipay\.com\/gateway\.do$/i.test(c.gateway_url)) return c.gateway_url
  return 'https://openapi.alipay.com/gateway.do'
}

/** 请求签名内容：排除 sign 与空值，sign_type 参与签名 */
export function alipaySignContent(params: Record<string, unknown>): string {
  return Object.keys(params)
    .filter((k) => k !== 'sign' && params[k] !== undefined && params[k] !== null && params[k] !== '')
    .sort()
    .map((k) => `${k}=${typeof params[k] === 'object' ? JSON.stringify(params[k]) : String(params[k])}`)
    .join('&')
}

/** 回调验签内容：再排除 sign_type */
export function alipayNotifySignContent(params: Record<string, unknown>): string {
  const rest: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(params ?? {})) if (k !== 'sign_type') rest[k] = v
  return alipaySignContent(rest)
}

function formatAlipayTimestamp(date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())} `
    + `${p(date.getHours())}:${p(date.getMinutes())}:${p(date.getSeconds())}`
}

function alipaySignedParams(
  method: string, bizContent: Record<string, unknown>, extra: Record<string, string> = {},
): Record<string, string> {
  const c = alipayCfg()
  const params: Record<string, string> = {
    app_id: c.app_id,
    method,
    format: 'JSON',
    charset: 'utf-8',
    sign_type: 'RSA2',
    timestamp: formatAlipayTimestamp(),
    version: '1.0',
    biz_content: JSON.stringify(bizContent),
    ...extra,
  }
  params.sign = rsaSha256Sign(c.private_key, alipaySignContent(params))
  return params
}

/** 同步跳回地址：前端只给站内路径，域名取配置的 return_url / notify_url，防开放重定向 */
function alipayReturnAddress(returnPath?: string): string {
  const c = alipayCfg()
  const path = String(returnPath ?? '').trim()
  if (/^\/(paid|courses)\/[A-Za-z0-9\-_/]+$/.test(path)) {
    for (const base of [c.return_url, c.notify_url]) {
      try { return new URL(path, new URL(base).origin).toString() } catch { /* 继续试下一个 */ }
    }
  }
  return c.return_url
}

function alipayPagePayOrder(order: OrderRow, returnPath?: string): ChannelPayment {
  const c = alipayCfg()
  const return_url = alipayReturnAddress(returnPath)
  const params = alipaySignedParams(
    'alipay.trade.page.pay',
    {
      out_trade_no: order.biz_order_no,
      product_code: 'FAST_INSTANT_TRADE_PAY',
      total_amount: fenToYuan(order.amount_fen),
      subject: order.subject.slice(0, 120),
      timeout_express: '30m',
    },
    { notify_url: c.notify_url, ...(return_url ? { return_url } : {}) },
  )
  return {
    channel: 'alipay', checkout_kind: 'official_payment', checkout_label: '官方支付',
    presentation: 'redirect', mode: 'redirect',
    redirect_url: `${alipayGateway()}?${new URLSearchParams(params).toString()}`,
  }
}

/** 支付宝当面付：trade.precreate 拿 qr_code，收银台展示二维码扫码付款 */
async function alipayFaceToFaceOrder(order: OrderRow): Promise<ChannelPayment> {
  const c = alipayCfg()
  const node = await alipayCallGateway(
    'alipay.trade.precreate',
    {
      out_trade_no: order.biz_order_no,
      total_amount: fenToYuan(order.amount_fen),
      subject: order.subject.slice(0, 120),
      timeout_express: '30m',
    },
    { notify_url: c.notify_url },
  )
  if (!node?.qr_code) throw new Error('当面付下单成功但未返回二维码')
  return {
    channel: 'alipay', checkout_kind: 'face_to_face', checkout_label: '当面付',
    presentation: 'qr', mode: 'qr', code_url: String(node.qr_code),
  }
}

/** 截取网关应答 `<method>_response` 节点原始 JSON（应答签名覆盖原文，禁止重序列化） */
export function extractAlipayResponseNode(rawText: string, nodeKey: string): string | null {
  const marker = `"${nodeKey}"`
  const keyAt = rawText.indexOf(marker)
  if (keyAt < 0) return null
  const start = rawText.indexOf('{', keyAt + marker.length)
  if (start < 0) return null
  let depth = 0; let inString = false; let escaped = false
  for (let i = start; i < rawText.length; i++) {
    const ch = rawText[i]!
    if (inString) {
      if (escaped) escaped = false
      else if (ch === '\\') escaped = true
      else if (ch === '"') inString = false
      continue
    }
    if (ch === '"') inString = true
    else if (ch === '{') depth++
    else if (ch === '}') { depth--; if (depth === 0) return rawText.slice(start, i + 1) }
  }
  return null
}

async function alipayCallGateway(
  method: string, bizContent: Record<string, unknown>, extra: Record<string, string> = {},
): Promise<any> {
  const c = alipayCfg()
  let res: Response
  try {
    res = await fetch(alipayGateway(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=utf-8' },
      body: new URLSearchParams(alipaySignedParams(method, bizContent, extra)).toString(),
      signal: AbortSignal.timeout(CHANNEL_HTTP_TIMEOUT_MS),
    })
  } catch (e: any) {
    throw new Error(`支付宝接口网络请求失败：${String(e?.message ?? e).slice(0, 200)}`)
  }
  const text = await res.text()
  let json: any = null
  try { json = JSON.parse(text) } catch {
    throw new Error(`支付宝应答非 JSON（HTTP ${res.status}）`)
  }
  const nodeKey = `${method.replace(/\./g, '_')}_response`
  const node = json?.[nodeKey] ?? json?.error_response
  if (!node) throw new Error(`支付宝应答缺少 ${nodeKey} 节点`)
  if (json.sign) {
    const nodeText = extractAlipayResponseNode(text, json[nodeKey] ? nodeKey : 'error_response')
    if (nodeText && !rsaSha256Verify(c.alipay_public_key, nodeText, String(json.sign)))
      throw new Error('支付宝应答验签失败（支付宝公钥配置错误或应答被篡改）')
  }
  if (String(node.code) !== '10000') {
    const err = new Error(
      `${method} 失败 ${node.code ?? ''} ${node.sub_code ?? ''}：${node.sub_msg ?? node.msg ?? ''}`,
    ) as Error & { raw?: any }
    err.raw = node
    throw err
  }
  return node
}

/* ---------------------------------------------------------- 主动查单同步 */

type ChannelQuery = {
  status: 'pending' | 'paid' | 'closed' | 'failed' | 'refunded'
  tradeNo?: string; paidFen?: number; paidAt?: string
}

async function queryChannel(order: OrderRow): Promise<ChannelQuery> {
  if (order.channel === 'wechat') {
    const c = wechatCfg()
    const res = await wechatRequest(
      'GET',
      `/v3/pay/transactions/out-trade-no/${encodeURIComponent(order.biz_order_no)}?mchid=${encodeURIComponent(c.mch_id)}`,
    )
    const state = String(res?.trade_state ?? '')
    return {
      status: state === 'SUCCESS' ? 'paid'
        : state === 'REFUND' ? 'refunded'
          : state === 'CLOSED' || state === 'REVOKED' ? 'closed'
            : state === 'PAYERROR' ? 'failed' : 'pending',
      tradeNo: res?.transaction_id ? String(res.transaction_id) : undefined,
      paidFen: typeof res?.amount?.total === 'number' ? res.amount.total : undefined,
      paidAt: res?.success_time ? String(res.success_time) : undefined,
    }
  }
  let node: any
  try {
    node = await alipayCallGateway('alipay.trade.query', { out_trade_no: order.biz_order_no })
  } catch (e: any) {
    // page pay 在用户打开收银台前支付宝侧无此交易，轮询视为待支付而非失败
    if (e?.raw?.sub_code === 'ACQ.TRADE_NOT_EXIST') return { status: 'pending' }
    throw e
  }
  const tradeStatus = String(node?.trade_status ?? '')
  return {
    status: tradeStatus === 'TRADE_SUCCESS' || tradeStatus === 'TRADE_FINISHED' ? 'paid'
      : tradeStatus === 'TRADE_CLOSED' ? 'closed' : 'pending',
    tradeNo: node?.trade_no ? String(node.trade_no) : undefined,
    paidFen: node?.total_amount ? yuanToFen(String(node.total_amount)) : undefined,
    paidAt: node?.send_pay_date ? String(node.send_pay_date) : undefined,
  }
}

/** 查单节流：前端 3 秒轮询，同一订单 2.5 秒内只真查一次渠道 */
const lastChannelSync = new Map<string, number>()

/**
 * 轮询时主动向渠道查单并同步履约（回调的兜底：notify 域名未通时也能解锁）。
 * 只对 pending 的真实渠道单动作；金额与快照不一致绝不履约（applyPaymentEvent 再核一遍）。
 * 渠道查单失败抛错给调用方明示，但不改变本地订单状态。
 */
export async function syncOrderFromChannel(
  order: OrderRow, db: DatabaseSync = useDb(),
): Promise<OrderRow> {
  if (order.status !== 'pending' || (order.channel !== 'wechat' && order.channel !== 'alipay'))
    return order
  if (!channelState(order.channel as 'wechat' | 'alipay').available) return order
  const now = Date.now()
  if (now - (lastChannelSync.get(order.biz_order_no) ?? 0) < 2500) return order
  lastChannelSync.set(order.biz_order_no, now)
  const q = await queryChannel(order)
  if (q.status === 'paid') {
    if (q.paidFen !== undefined && q.paidFen !== order.amount_fen)
      throw new Error('渠道实付金额与订单快照不一致，拒绝履约')
    applyPaymentEvent({
      eventId: `channel-query:${order.channel}:${order.biz_order_no}:${q.tradeNo ?? ''}`,
      type: 'payment.paid', appCode: PAY_APP_CODE, bizOrderNo: order.biz_order_no,
      paymentNo: order.payment_no ?? '', channel: order.channel,
      channelTradeNo: q.tradeNo, amountFen: order.amount_fen, paidAt: q.paidAt,
    }, db)
  } else if (q.status === 'closed') {
    applyPaymentEvent({
      eventId: `channel-query-closed:${order.channel}:${order.biz_order_no}`,
      type: 'payment.closed', appCode: PAY_APP_CODE, bizOrderNo: order.biz_order_no,
      paymentNo: order.payment_no ?? '', channel: order.channel,
      channelTradeNo: q.tradeNo, amountFen: order.amount_fen,
    }, db)
  }
  return getOrder(order.biz_order_no, db) ?? order
}

/* ---------------------------------------------------------- 渠道回调履约 */

/**
 * 微信 notify：原始字节验签（平台公钥）→ AES-GCM 解密 → 核 appid/mchid/金额 →
 * applyPaymentEvent 幂等履约。非 SUCCESS 事件确认收到但不履约（回 SUCCESS 停重试）。
 * 验签/解密失败抛错，端点回 FAIL 让微信退避重试。
 */
export function handleWechatNotify(
  headers: Record<string, unknown>, rawBody: string, db: DatabaseSync = useDb(),
) {
  const c = wechatCfg()
  if (!channelState('wechat').available)
    throw createError({ statusCode: 503, message: '微信支付未开通，拒绝处理回调' })
  const lower: Record<string, string> = {}
  for (const [k, v] of Object.entries(headers ?? {})) lower[k.toLowerCase()] = String(v ?? '')
  const timestamp = lower['wechatpay-timestamp'] ?? ''
  const nonce = lower['wechatpay-nonce'] ?? ''
  const signature = lower['wechatpay-signature'] ?? ''
  const serial = lower['wechatpay-serial'] ?? ''
  if (!timestamp || !nonce || !signature || !serial)
    throw createError({ statusCode: 400, message: '回调缺少 Wechatpay-* 头' })
  const ts = Number(timestamp)
  if (!Number.isFinite(ts) || Math.abs(Date.now() / 1000 - ts) > Math.min(3600, Math.max(0, c.webhook_tolerance_seconds)))
    throw createError({ statusCode: 400, message: '回调时间戳超出允许偏移' })
  if (c.platform_cert_serial_no && serial !== c.platform_cert_serial_no)
    throw createError({ statusCode: 401, message: '回调平台证书序列号与配置不一致' })
  // 验签覆盖原始字节，绝不能用重序列化的 JSON 代替
  if (!rsaSha256Verify(c.platform_public_key, `${timestamp}\n${nonce}\n${rawBody}\n`, signature))
    throw createError({ statusCode: 401, message: '回调验签失败' })
  let payload: any
  try { payload = JSON.parse(rawBody) } catch {
    throw createError({ statusCode: 400, message: '回调不是合法 JSON' })
  }
  if (String(payload?.event_type ?? '') !== 'TRANSACTION.SUCCESS')
    return { ok: true, ignored: true, eventType: String(payload?.event_type ?? '') }
  if (!payload?.resource?.ciphertext)
    throw createError({ statusCode: 400, message: '回调缺少 resource.ciphertext' })
  const txn = decryptWechatResource(c.api_v3_key, payload.resource)
  if (txn?.appid !== c.app_id || txn?.mchid !== c.mch_id)
    throw createError({ statusCode: 400, message: '回调的 App ID/商户号与配置不一致，拒绝履约' })
  if (txn?.trade_state && txn.trade_state !== 'SUCCESS')
    return { ok: true, ignored: true, eventType: String(txn.trade_state) }
  const paidFen = txn?.amount?.total
  if (!txn?.out_trade_no || !Number.isInteger(paidFen))
    throw createError({ statusCode: 400, message: '回调解密结果缺少 out_trade_no 或 amount.total' })
  const order = getOrder(String(txn.out_trade_no), db)
  if (!order) throw createError({ statusCode: 404, message: '业务订单不存在' })
  return applyPaymentEvent({
    eventId: `wechat:${String(payload.id ?? txn.transaction_id ?? txn.out_trade_no)}`,
    type: 'payment.paid', appCode: PAY_APP_CODE, bizOrderNo: order.biz_order_no,
    paymentNo: order.payment_no ?? '', channel: 'wechat',
    channelTradeNo: txn.transaction_id ? String(txn.transaction_id) : undefined,
    amountFen: paidFen,
    paidAt: txn.success_time ? String(txn.success_time) : undefined,
  }, db)
}

/**
 * 支付宝 notify：RSA2 验签（排除 sign/sign_type）→ 核 app_id/seller_id/金额 → 履约。
 * WAIT_BUYER_PAY 只确认不履约；TRADE_CLOSED 同步关单。端点按结果回 success/failure。
 */
export function handleAlipayNotify(
  paramsIn: Record<string, unknown>, db: DatabaseSync = useDb(),
) {
  const c = alipayCfg()
  if (!channelState('alipay').available)
    throw createError({ statusCode: 503, message: '支付宝未开通，拒绝处理回调' })
  const params: Record<string, string> = {}
  for (const [k, v] of Object.entries(paramsIn ?? {}))
    params[k] = Array.isArray(v) ? String(v[0] ?? '') : String(v ?? '')
  const sign = params.sign ?? ''
  if (!sign) throw createError({ statusCode: 400, message: '回调缺少 sign' })
  if (!rsaSha256Verify(c.alipay_public_key, alipayNotifySignContent(params), sign))
    throw createError({ statusCode: 401, message: '回调验签失败' })
  if (String(params.app_id ?? '') !== c.app_id)
    throw createError({ statusCode: 400, message: '回调的应用 App ID 与配置不一致，拒绝履约' })
  if (c.seller_id && String(params.seller_id ?? '') !== c.seller_id)
    throw createError({ statusCode: 400, message: '回调的卖家编号与配置不一致，拒绝履约' })
  const outTradeNo = params.out_trade_no ?? ''
  const totalAmount = params.total_amount ?? ''
  if (!outTradeNo || !totalAmount)
    throw createError({ statusCode: 400, message: '回调缺少 out_trade_no 或 total_amount' })
  const order = getOrder(outTradeNo, db)
  if (!order) throw createError({ statusCode: 404, message: '业务订单不存在' })
  const paidFen = yuanToFen(totalAmount)
  const tradeStatus = String(params.trade_status ?? '')
  if (tradeStatus === 'WAIT_BUYER_PAY')
    return { ok: true, ignored: true, eventType: tradeStatus }
  if (tradeStatus === 'TRADE_CLOSED') {
    return applyPaymentEvent({
      eventId: `alipay-closed:${params.out_trade_no}`,
      type: 'payment.closed', appCode: PAY_APP_CODE, bizOrderNo: order.biz_order_no,
      paymentNo: order.payment_no ?? '', channel: 'alipay',
      channelTradeNo: params.trade_no || undefined, amountFen: paidFen,
    }, db)
  }
  if (tradeStatus !== 'TRADE_SUCCESS' && tradeStatus !== 'TRADE_FINISHED')
    return { ok: true, ignored: true, eventType: tradeStatus }
  return applyPaymentEvent({
    eventId: `alipay:${String(params.notify_id ?? params.trade_no ?? params.out_trade_no)}`,
    type: 'payment.paid', appCode: PAY_APP_CODE, bizOrderNo: order.biz_order_no,
    paymentNo: order.payment_no ?? '', channel: 'alipay',
    channelTradeNo: params.trade_no || undefined,
    amountFen: paidFen,
    paidAt: params.gmt_payment || undefined,
  }, db)
}

/* ---------------------------------------------------------- 事件验签与履约 */

export const PAY_SIGNATURE_HEADER = 'x-meta-pay-signature'
export const PAY_TIMESTAMP_HEADER = 'x-meta-pay-timestamp'

/** 与共享内核 event-signature 同构：HMAC-SHA256(secret, timestamp + '.' + rawBody) hex，5 分钟窗 */
export function verifyEventSignature(rawBody: string, timestamp: string, signature: string): boolean {
  const secret = cfgString('payment.event_secret').trim()
  if (!secret || !signature) return false
  const ts = Number(timestamp)
  if (!Number.isFinite(ts) || Math.abs(Math.floor(Date.now() / 1000) - ts) > 300) return false
  const expected = createHmac('sha256', secret).update(`${timestamp}.${rawBody}`, 'utf8').digest('hex')
  const got = signature.trim().toLowerCase()
  if (!/^[0-9a-f]{64}$/.test(got)) return false
  return timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(got, 'hex'))
}

export type PaymentEvent = {
  eventId: string; type: 'payment.paid' | 'payment.refunded' | 'payment.closed'
  appCode: string; bizOrderNo: string; paymentNo: string; channel: string
  channelTradeNo?: string; amountFen: number; paidAt?: string
  refundNo?: string; refundAmountFen?: number; occurredAt?: string
}

/**
 * 消费签名事件做履约。调用方必须先验签（原始字节），这里再核 app_code/金额/状态机。
 * 幂等：event_id 唯一落库，重复事件直接回放结果；paid 重复到达不重复写 entitlement。
 */
export function applyPaymentEvent(ev: PaymentEvent, db: DatabaseSync = useDb()) {
  ensurePaymentSchema(db)
  if (ev.appCode !== PAY_APP_CODE) throw createError({ statusCode: 400, message: 'app_code 不是 official' })
  if (!['payment.paid', 'payment.refunded', 'payment.closed'].includes(ev.type))
    throw createError({ statusCode: 400, message: '未知事件类型' })
  if (!ev.eventId || !ev.bizOrderNo) throw createError({ statusCode: 400, message: '事件缺 eventId/bizOrderNo' })
  const seen = db.prepare('SELECT result FROM pay_events WHERE event_id = ?').get(ev.eventId) as { result: string } | undefined
  if (seen) return { ok: true, duplicate: true, result: seen.result }
  const order = getOrder(ev.bizOrderNo, db)
  if (!order) throw createError({ statusCode: 404, message: '业务订单不存在' })
  if (!Number.isInteger(ev.amountFen) || ev.amountFen !== order.amount_fen)
    throw createError({ statusCode: 400, message: '事件金额与订单快照不一致，拒绝履约' })

  let result = ''
  db.exec('BEGIN')
  try {
    if (ev.type === 'payment.paid') {
      if (order.status === 'paid') {
        result = 'already_paid'
      } else if (order.status === 'pending') {
        // 写 entitlement（与手工开通同表）；已有同项授权则复用，不重复授权
        const dup = db.prepare(
          `SELECT id FROM entitlements WHERE user_key = ? AND
           ((collection_id IS NULL AND ? IS NULL) OR collection_id = ?) AND
           ((post_id IS NULL AND ? IS NULL) OR post_id = ?)`,
        ).get(order.user_key, order.collection_id, order.collection_id, order.post_id, order.post_id) as { id: number } | undefined
        let entitlementId = dup?.id ?? null
        if (!entitlementId) {
          const r = db.prepare('INSERT INTO entitlements(user_key, post_id, collection_id) VALUES(?, ?, ?)')
            .run(order.user_key, order.post_id, order.collection_id)
          entitlementId = Number(r.lastInsertRowid)
        }
        db.prepare(
          `UPDATE pay_orders SET status = 'paid', payment_no = COALESCE(payment_no, ?),
             channel_trade_no = COALESCE(?, channel_trade_no), entitlement_id = ?,
             paid_at = COALESCE(?, datetime('now')), updated_at = datetime('now') WHERE biz_order_no = ?`,
        ).run(ev.paymentNo || null, ev.channelTradeNo ?? null, entitlementId, ev.paidAt ?? null, order.biz_order_no)
        result = 'fulfilled'
      } else {
        result = `ignored_status_${order.status}`
      }
    } else if (ev.type === 'payment.closed') {
      if (order.status === 'pending') {
        db.prepare("UPDATE pay_orders SET status = 'closed', updated_at = datetime('now') WHERE biz_order_no = ?")
          .run(order.biz_order_no)
        result = 'closed'
      } else result = `ignored_status_${order.status}`
    } else {
      // payment.refunded：回收本单写入的 entitlement（手工开通的授权不误删：只删 entitlement_id 指向的那条）
      if (!ev.refundNo || !Number.isInteger(ev.refundAmountFen) || (ev.refundAmountFen as number) <= 0)
        throw createError({ statusCode: 400, message: '退款事件缺 refundNo/refundAmountFen' })
      if (order.status === 'refunded') {
        result = 'already_refunded'
      } else if (order.status === 'paid' || order.status === 'refunding') {
        if (order.entitlement_id)
          db.prepare('DELETE FROM entitlements WHERE id = ?').run(order.entitlement_id)
        db.prepare("UPDATE pay_orders SET status = 'refunded', updated_at = datetime('now') WHERE biz_order_no = ?")
          .run(order.biz_order_no)
        db.prepare(
          "UPDATE pay_refunds SET status = 'success', updated_at = datetime('now') WHERE refund_no = ?",
        ).run(ev.refundNo)
        result = 'refunded_entitlement_revoked'
      } else result = `ignored_status_${order.status}`
    }
    db.prepare(
      `INSERT INTO pay_events(event_id, type, biz_order_no, payment_no, channel, amount_fen, refund_no, payload, result)
       VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(ev.eventId, ev.type, ev.bizOrderNo, ev.paymentNo ?? '', ev.channel ?? '', ev.amountFen,
      ev.refundNo ?? null, JSON.stringify(ev), result)
    db.exec('COMMIT')
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
  return { ok: true, duplicate: false, result, order: publicOrder(getOrder(order.biz_order_no, db)!) }
}

/* ---------------------------------------------------------- 退款审核 */

export function listOrders(db: DatabaseSync = useDb(), limit = 100) {
  ensurePaymentSchema(db)
  return (db.prepare('SELECT * FROM pay_orders ORDER BY id DESC LIMIT ?').all(limit) as OrderRow[])
    .map((o) => ({ ...publicOrder(o), userKey: o.user_key, channelTradeNo: o.channel_trade_no }))
}

export function requestRefund(bizOrderNo: string, reason: string, requestedBy: string, db: DatabaseSync = useDb()) {
  ensurePaymentSchema(db)
  const order = getOrder(bizOrderNo, db)
  if (!order) throw createError({ statusCode: 404, message: '业务订单不存在' })
  if (order.status !== 'paid') throw createError({ statusCode: 409, message: `订单状态 ${order.status} 不能申请退款` })
  const open = db.prepare(
    "SELECT id FROM pay_refunds WHERE biz_order_no = ? AND status IN ('pending_review', 'approved', 'processing')",
  ).get(bizOrderNo)
  if (open) throw createError({ statusCode: 409, message: '该订单已有进行中的退款申请' })
  const refundNo = genRefundNo()
  db.prepare(
    `INSERT INTO pay_refunds(refund_no, biz_order_no, payment_no, amount_fen, reason, status, requested_by)
     VALUES(?, ?, ?, ?, ?, 'pending_review', ?)`,
  ).run(refundNo, bizOrderNo, order.payment_no ?? '', order.amount_fen, reason.slice(0, 500), requestedBy)
  return { refundNo, status: 'pending_review', amountFen: order.amount_fen }
}

export function listRefunds(db: DatabaseSync = useDb(), limit = 100) {
  ensurePaymentSchema(db)
  return db.prepare('SELECT * FROM pay_refunds ORDER BY id DESC LIMIT ?').all(limit)
}

/**
 * 退款审核：approve 只把订单置 refunding 并等渠道 payment.refunded 事件回收权益
 * （手工单无渠道时管理员 approve 后可直接走事件同路径回收，见 decide 的 manualSettle）；
 * reject 回到 paid。真实渠道原路退款执行尚未接入（下单/回调/查单已 PAY4），
 * 这里不假装已退款——管理员在商户平台退款后以事件/手工回收权益。
 */
export function decideRefund(id: number, approve: boolean, reviewer: string, note = '', db: DatabaseSync = useDb()) {
  ensurePaymentSchema(db)
  const refund = db.prepare('SELECT * FROM pay_refunds WHERE id = ?').get(id) as any
  if (!refund) throw createError({ statusCode: 404, message: '退款申请不存在' })
  if (refund.status !== 'pending_review') throw createError({ statusCode: 409, message: '该退款申请已审核' })
  const order = getOrder(refund.biz_order_no, db)
  if (!approve) {
    db.prepare("UPDATE pay_refunds SET status = 'rejected', reviewed_by = ?, review_note = ?, updated_at = datetime('now') WHERE id = ?")
      .run(reviewer, note.slice(0, 500), id)
    return { ok: true, status: 'rejected' }
  }
  db.exec('BEGIN')
  try {
    db.prepare("UPDATE pay_refunds SET status = 'approved', reviewed_by = ?, review_note = ?, updated_at = datetime('now') WHERE id = ?")
      .run(reviewer, note.slice(0, 500), id)
    if (order?.channel === 'manual') {
      // 个人收款码单：管理员已线下退款，审核通过即回收权益（与 refunded 事件同一回收口径）
      if (order.entitlement_id) db.prepare('DELETE FROM entitlements WHERE id = ?').run(order.entitlement_id)
      db.prepare("UPDATE pay_orders SET status = 'refunded', updated_at = datetime('now') WHERE biz_order_no = ?").run(order.biz_order_no)
      db.prepare("UPDATE pay_refunds SET status = 'success', updated_at = datetime('now') WHERE id = ?").run(id)
      db.exec('COMMIT')
      return { ok: true, status: 'success', manualSettled: true }
    }
    db.prepare("UPDATE pay_orders SET status = 'refunding', updated_at = datetime('now') WHERE biz_order_no = ?")
      .run(refund.biz_order_no)
    db.exec('COMMIT')
    return { ok: true, status: 'approved', manualSettled: false, note: '等待渠道退款执行与 payment.refunded 事件回收权益' }
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
}
