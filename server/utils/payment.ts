import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { useDb } from './db'
import { cfgBool, cfgString } from './config'
import { ensureContentSchema } from './content'

/**
 * 官网 PAY2：统一支付契约接入（方案 C，见《元弈支付中心 vs 各项目自维护》§3/§8 PAY2）。
 *
 * 官网只管业务侧三件事：建单核价、事件消费履约、退款审核。
 * - app_code='official'，biz_order_no 前缀 OF，payment_no 前缀 PAYOF，金额一律整数分；
 * - 商品快照建单时锁定（名称/单价/数量/权益版本 + snapshot_hash），事后改价不影响存量单；
 * - 履约只认验签事件 payment.paid/refunded/closed，不认支付成功页跳转；
 * - 渠道开关默认关、未配置不假下单：个人收款码 + 后台手工开通保留为补录通道；
 * - 各项目独立商户主体：官网商户参数只进官网后台配置中心（payment.*），不复制别项目密钥。
 * 真实渠道下单适配器（微信 Native / 支付宝电脑网站）待资质齐后 PAY4 接入共享内核，
 * 本期配置齐全时也明示 501，绝不生成假二维码/假跳转。
 */

export const PAY_APP_CODE = 'official'
export const PAY_ORDER_PREFIX = 'OF'
export type PayChannel = 'wechat' | 'alipay' | 'manual'
export type OrderStatus = 'pending' | 'paid' | 'closed' | 'refunding' | 'refunded' | 'failed'

export function ensurePaymentSchema(db: DatabaseSync = useDb()) {
  ensureContentSchema(db)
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
}

/* ---------------------------------------------------------- 渠道开关 */

const CHANNEL_REQUIRED: Record<'wechat' | 'alipay', string[]> = {
  wechat: ['payment.wechat.app_id', 'payment.wechat.mch_id', 'payment.wechat.api_v3_key', 'payment.wechat.private_key', 'payment.wechat.cert_serial'],
  alipay: ['payment.alipay.app_id', 'payment.alipay.private_key', 'payment.alipay.public_key'],
}

export function channelState(channel: 'wechat' | 'alipay') {
  const enabled = cfgBool(`payment.${channel}.enabled`)
  const missing = CHANNEL_REQUIRED[channel].filter((k) => !cfgString(k).trim())
  return { channel, enabled, configured: missing.length === 0, missing, available: enabled && missing.length === 0 }
}

export function paymentChannels() {
  ensurePaymentSchema()
  return {
    appCode: PAY_APP_CODE,
    channels: [channelState('wechat'), channelState('alipay')].map(({ missing, ...rest }) => ({
      ...rest,
      // 只明示缺几项，不回显任何商户参数值
      missingCount: missing.length,
    })),
    manual: {
      enabled: cfgBool('payment.manual_enabled'),
      hint: cfgString('payment.manual_hint'),
    },
    eventSecretConfigured: Boolean(cfgString('payment.event_secret').trim()),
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

/**
 * 建业务订单：服务端按现价核价并锁定快照，前端传来的金额一律不采信。
 * 同一 idempotencyKey 重放返回同一订单（参数不一致则 409）。
 * 真实渠道未开通/未配置直接 409 不建单（不假下单）；manual 建待手工确认单。
 */
export function createOrder(input: {
  userKey: string; channel: PayChannel; collectionId?: number | null; postId?: number | null
  idempotencyKey?: string; attempt?: number
}, db: DatabaseSync = useDb()) {
  ensurePaymentSchema(db)
  const userKey = String(input.userKey ?? '').trim()
  if (!userKey || userKey.length > 200) throw createError({ statusCode: 400, message: '请填写购买凭证（邮箱或凭证号）' })
  const channel = input.channel
  if (!['wechat', 'alipay', 'manual'].includes(channel))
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
    if (!st.available)
      throw createError({ statusCode: 409, message: `${channel === 'wechat' ? '微信' : '支付宝'}支付未开通（渠道开关默认关/商户参数未配置），请走个人收款码 + 后台手工开通` })
    // 配置齐全但真实下单适配器待 PAY4：明示未接入，不生成假支付参数
    throw createError({ statusCode: 501, message: '真实渠道下单适配器待商户资质齐后接入（PAY4），当前请走个人收款码 + 手工开通' })
  }

  const attempt = Number.isInteger(input.attempt) && (input.attempt as number) >= 1 ? (input.attempt as number) : 1
  const bizOrderNo = genBizOrderNo()
  const idempotencyKey = String(input.idempotencyKey ?? '').trim() || `${bizOrderNo}:${channel}:${attempt}`
  const existing = db.prepare('SELECT * FROM pay_orders WHERE idempotency_key = ?').get(idempotencyKey) as OrderRow | undefined
  if (existing) {
    if (existing.user_key !== userKey || existing.channel !== channel || existing.amount_fen !== amountFen
      || existing.collection_id !== collectionId || existing.post_id !== postId)
      throw createError({ statusCode: 409, message: '幂等键已用于另一笔订单' })
    return { order: existing, replayed: true }
  }
  const snapshotText = JSON.stringify(snapshot)
  const snapshotHash = createHash('sha256').update(snapshotText).digest('hex')
  const expiresAt = new Date(Date.now() + 30 * 60_000).toISOString()
  db.prepare(
    `INSERT INTO pay_orders(app_code, biz_order_no, payment_no, channel, status, user_key,
       collection_id, post_id, subject, amount_fen, snapshot, snapshot_hash, idempotency_key, expires_at)
     VALUES('official', ?, NULL, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(bizOrderNo, channel, userKey, collectionId, postId, subject, amountFen, snapshotText, snapshotHash, idempotencyKey, expiresAt)
  return { order: getOrder(bizOrderNo, db)!, replayed: false }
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
 * reject 回到 paid。执行原路退款归支付内核/中心（PAY4），这里不假装已退款。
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
