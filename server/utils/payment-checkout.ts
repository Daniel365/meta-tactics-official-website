/**
 * 元弈官网收银台适配器（P2）：/api/paid/checkout 四接口的业务实现。
 * 契约 1.2：quote 只报价不建单 → confirm 建单 → get_order 查单恢复 → close_order 显式关单。
 * - 购买前登录，订单/权益归 user_id；无手工、无凭证邮箱；
 * - entry_source 只由服务端签发的 entry_token 派生，校验失败记 unknown 不阻断支付；
 * - 模拟支付非生产开放、生产强制关，履约真开通但不计收入（ledger 明示）；
 * - 字段全下划线，错误按契约错误码返回。
 */
import { createHash, randomBytes } from 'node:crypto'
import type { H3Event } from 'h3'
import { useDb } from './db'
import {
  CONTRACT_VERSION, PAYMENT_ERRORS, paymentErrorBody, validateIntentForApp,
  type CashierIntent, type Channel, type PaymentErrorCode,
} from '../../packages/shared/payment-client/index.ts'
import {
  deriveEntrySource, entrySourceLabel, evaluateChannels,
} from '../../packages/shared/payment-core/index.ts'
import {
  applyPaymentEvent, cashierEnabled, channelState, closeChannelOrder, createOrder,
  ensurePaymentSchema, expireOrderIfNeeded, getOrder, issueMockPayment, paymentChannels,
  paymentEnabled, paymentIsProduction, paymentMockConfigEnabled, paymentMockEnabled,
  pricePaidProduct, publicOrder, resumeChannelOrder, syncOrderFromChannel,
  userOwnsProduct, verifyMockToken, type OrderRow,
} from './payment'
import { auditIdentity, currentGuest, currentUser, GUEST_COOKIE, USER_COOKIE } from './identity'

export class CheckoutError extends Error {
  code: PaymentErrorCode
  http: number
  details?: Record<string, unknown>
  constructor(code: PaymentErrorCode, message?: string, details?: Record<string, unknown>) {
    super(message || PAYMENT_ERRORS[code].message)
    this.code = code
    this.http = PAYMENT_ERRORS[code].http
    this.details = details
  }
}
const fail = (code: PaymentErrorCode, message?: string, details?: Record<string, unknown>): never => {
  throw new CheckoutError(code, message, details)
}

/** 路由统一出口：契约错误体原样返回，不被 Nitro 包裹改形。 */
export async function handleCheckout(event: H3Event, fn: () => Promise<unknown> | unknown) {
  try {
    return await fn()
  } catch (e: any) {
    if (e instanceof CheckoutError) {
      setResponseStatus(event, e.http)
      return paymentErrorBody(e.code, e.message, e.details)
    }
    const status = Number(e?.statusCode ?? 500)
    const code: PaymentErrorCode = status === 401 ? 'AUTH_REQUIRED'
      : status === 403 ? 'CASHIER_DISABLED'
        : status === 404 ? 'PRODUCT_NOT_FOUND'
          : status === 422 ? 'CHANNEL_UNAVAILABLE'
            : status === 502 ? 'CHANNEL_CREATE_FAILED'
              : status === 409 ? 'PENDING_ORDER_EXISTS'
                : status === 400 ? 'REQUEST_INVALID' : 'INTERNAL_ERROR'
    if (code === 'INTERNAL_ERROR') console.error('[checkout]', e)
    setResponseStatus(event, PAYMENT_ERRORS[code].http)
    return paymentErrorBody(code, String(e?.message ?? PAYMENT_ERRORS[code].message))
  }
}

function requireCheckoutUser(event: H3Event) {
  const user = currentUser(event)
  if (!user) fail('AUTH_REQUIRED', '请先登录后再购买')
  return user!
}
function checkContractVersion(body: any) {
  const v = body?.contract_version
  if (v !== undefined && v !== CONTRACT_VERSION)
    fail('CONTRACT_VERSION_UNSUPPORTED', '收银台版本已更新，请刷新页面')
}
function sha256(text: string) {
  return createHash('sha256').update(text).digest('hex')
}
function acquisitionSource(event: H3Event): string {
  // 服务端观测 referer 派生，前端不传自由文本；拿不到记 unknown
  const ref = String(getHeader(event, 'referer') ?? '')
  try {
    const host = new URL(ref).hostname
    if (/(baidu|google|bing|sogou|so)\./.test(host)) return 'search_engine'
    if (host.includes('weixin') || host.includes('wechat')) return 'wechat'
    if (host && host !== String(getHeader(event, 'host') ?? '')) return 'referral'
    return 'direct'
  } catch {
    return 'unknown'
  }
}

/* ---------------------------------------------------------- entry_token 签发/派生 */
/**
 * 服务端在渲染可购买页面/商品响应时签发不透明 entry_token（只存哈希，30 分钟）。
 * 不提供「前端报 entry_source 换 token」接口。
 */
export function issueCheckoutEntry(event: H3Event, input: {
  entry_source: string; intent_type: string; subject_type: string; subject_id: string | number
}) {
  ensurePaymentSchema()
  const user = currentUser(event)
  const guest = user ? null : currentGuest(event, false)
  const token = `et_${randomBytes(24).toString('base64url')}`
  const expires_at = new Date(Date.now() + 30 * 60_000).toISOString()
  const session_raw = getCookie(event, USER_COOKIE) || getCookie(event, GUEST_COOKIE) || ''
  useDb().prepare(
    `INSERT INTO checkout_entry_contexts(token_hash, app_code, entry_source, intent_type,
       subject_type, subject_id, user_id, guest_id, session_id_hash, expires_at)
     VALUES(?, 'official', ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(sha256(token), input.entry_source, input.intent_type, input.subject_type,
    String(input.subject_id), user?.id ?? null, guest?.id ?? null,
    session_raw ? sha256(session_raw) : '', expires_at)
  // 顺手清理过期上下文（小表，低频）
  useDb().prepare("DELETE FROM checkout_entry_contexts WHERE expires_at < datetime('now', '-1 day')").run()
  return { entry_token: token, expires_at }
}

function deriveEntry(event: H3Event, userId: number, intent: CashierIntent, body: any) {
  if (body?.intent && 'entry_source' in body.intent || body && 'entry_source' in body) {
    // 前端自报来源：忽略并记审计，不作任何判定
    auditIdentity('user', userId, 'checkout_entry_source_self_reported', 'ignored')
  }
  const subject_type = intent.intent_type === 'paid_collection' ? 'collection'
    : intent.intent_type === 'paid_post' ? 'post' : 'order'
  const subject_id = intent.intent_type === 'paid_collection' ? String((intent as any).collection_id)
    : intent.intent_type === 'paid_post' ? String((intent as any).post_id)
      : String((intent as any).biz_order_no ?? '')
  const token = String((intent as any).entry_token ?? '')
  let record: any = null
  let guest_merged_user_id: number | null = null
  if (token) {
    record = useDb().prepare('SELECT * FROM checkout_entry_contexts WHERE token_hash = ?')
      .get(sha256(token)) as any
    if (record?.guest_id) {
      const g = useDb().prepare('SELECT merged_into_user_id FROM guests WHERE id = ?')
        .get(record.guest_id) as any
      guest_merged_user_id = g?.merged_into_user_id ?? null
    }
  }
  const derived = deriveEntrySource({
    app_code: 'official', intent_type: intent.intent_type, subject_type, subject_id,
    user_id: userId, guest_merged_user_id, record,
  })
  if (derived.audit)
    auditIdentity('user', userId, 'checkout_entry_token_invalid', `intent=${intent.intent_type}`)
  return derived
}

/* ---------------------------------------------------------- 幂等 */
function idempotentReplay(userId: number, action: string, key: string, requestHash: string) {
  if (!key) return null
  const row = useDb().prepare(
    'SELECT request_hash, response_json FROM checkout_idempotency WHERE app_code = ? AND user_id = ? AND action = ? AND idempotency_key = ?',
  ).get('official', userId, action, key) as any
  if (!row) return null
  if (row.request_hash !== requestHash)
    fail('IDEMPOTENCY_CONFLICT', '同一幂等键已用于不同请求')
  return JSON.parse(row.response_json)
}
function idempotentStore(userId: number, action: string, key: string, requestHash: string, response: unknown) {
  if (!key) return
  useDb().prepare(
    `INSERT OR IGNORE INTO checkout_idempotency(app_code, user_id, action, idempotency_key, request_hash, response_json)
     VALUES('official', ?, ?, ?, ?, ?)`,
  ).run(userId, action, key, requestHash, JSON.stringify(response))
}

/* ---------------------------------------------------------- 渠道（契约形状） */
export function contractChannels() {
  const raw = paymentChannels()
  const inputs = (raw.channels as any[])
    .filter((c) => c.channel === 'wechat' || c.channel === 'alipay')
    .map((c, i) => {
      const st: any = channelState(c.channel)
      return {
        channel: c.channel as Channel,
        label: c.channel === 'wechat' ? '微信支付' : '支付宝',
        icon: c.channel,
        checkout_kind: (c.channel === 'wechat' ? 'wechat_native'
          : st.checkout_kind === 'face_to_face' ? 'alipay_face_to_face' : 'alipay_page') as any,
        checkout_label: c.channel === 'wechat' || st.checkout_kind === 'face_to_face' ? '扫码付款' : '跳转付款',
        sort: (i + 1) * 10,
        enabled: Boolean(st.enabled),
        configured: Boolean(st.configured),
        supported: Boolean(st.checkout_supported),
        missing_labels: st.missing ?? [],
        unsupported_reason: st.unsupported_reason ?? null,
      }
    })
  // 完全未配置的真实渠道也可下发禁用明示（官网付费墙形态完整）；evaluateChannels 统一判定
  if (!inputs.some((c) => c.channel === 'wechat'))
    inputs.push({
      channel: 'wechat', label: '微信支付', icon: 'wechat', checkout_kind: 'wechat_native' as any,
      checkout_label: '扫码付款', sort: 10, enabled: false, configured: false, supported: true,
      missing_labels: [], unsupported_reason: null,
    })
  if (!inputs.some((c) => c.channel === 'alipay'))
    inputs.push({
      channel: 'alipay', label: '支付宝', icon: 'alipay', checkout_kind: 'alipay_page' as any,
      checkout_label: '跳转付款', sort: 20, enabled: false, configured: false, supported: true,
      missing_labels: [], unsupported_reason: null,
    })
  return evaluateChannels({
    cashier_enabled: cashierEnabled(),
    payment_enabled: paymentEnabled(),
    payment_mock_enabled: paymentMockConfigEnabled(),
    node_env: process.env.NODE_ENV,
    channels: inputs,
  })
}

function pendingOrderShape(o: any) {
  const pub = publicOrder(o)
  return {
    biz_order_no: pub.biz_order_no, intent_type: pub.intent_type, subject: pub.subject,
    amount_fen: pub.amount_fen, currency: 'CNY', status: pub.status,
    channel: pub.channel, checkout_kind: pub.checkout_kind || null,
    presentation: pub.presentation || null, expires_at: pub.expires_at,
  }
}
function findPendingOrder(userId: number, collectionId: number | null, postId: number | null) {
  const row = useDb().prepare(
    `SELECT * FROM pay_orders WHERE user_id = ? AND status IN ('pending', 'failed')
       AND ((? IS NOT NULL AND collection_id = ?) OR (? IS NOT NULL AND post_id = ?))
     ORDER BY id DESC LIMIT 1`,
  ).get(userId, collectionId, collectionId, postId, postId) as any
  if (!row) return null
  if (expireOrderIfNeeded(row)) return null
  return getOrder(row.biz_order_no)
}
function ownedOrder(userId: number, bizOrderNo: string) {
  const order = getOrder(bizOrderNo) as any
  if (!order || order.user_id !== userId) fail('ORDER_NOT_FOUND', '订单不存在')
  return order as OrderRow & Record<string, any>
}
function confirmShape(order: any, payment: any) {
  const pub = publicOrder(order)
  return {
    contract_version: CONTRACT_VERSION, app_code: 'official',
    biz_order_no: pub.biz_order_no, payment_no: pub.payment_no,
    intent_type: pub.intent_type, entry_source: pub.entry_source,
    entry_source_label: pub.entry_source_label, acquisition_source: pub.acquisition_source,
    is_mock: pub.is_mock, fulfillment_status: pub.fulfillment_status,
    subject: pub.subject, amount_fen: pub.amount_fen, currency: 'CNY',
    status: pub.status, channel: pub.channel, checkout_kind: pub.checkout_kind,
    presentation: pub.presentation,
    pay_params: payment
      ? payment.presentation === 'qr_code' ? { code_url: payment.code_url }
        : payment.presentation === 'redirect' ? { redirect_url: payment.redirect_url }
          : { mock_confirm_token: payment.mock_confirm_token }
      : null,
    expires_at: pub.expires_at, created_at: pub.created_at,
  }
}
function orderShape(order: any, channel_sync_error: string | null = null) {
  const pub = publicOrder(order)
  let pay_params: any = null
  if (pub.status === 'pending') {
    if (order.channel === 'mock') {
      // 查单恢复时轮换模拟令牌，旧令牌失效
      if (paymentMockEnabled()) pay_params = { mock_confirm_token: issueMockPayment(order).mock_confirm_token }
    } else if (order.pay_url) {
      pay_params = pub.presentation === 'qr_code' ? { code_url: order.pay_url } : { redirect_url: order.pay_url }
    }
  }
  return {
    ...confirmShape(order, null),
    pay_params,
    entry_source_label: pub.entry_source_label,
    acquisition_source: pub.acquisition_source,
    paid_amount_fen: pub.paid_amount_fen, paid_at: pub.paid_at,
    channel_sync_error, fulfillment_status: pub.fulfillment_status, is_mock: pub.is_mock,
  }
}

/* ---------------------------------------------------------- Quote */
export async function checkoutQuote(event: H3Event, body: any) {
  ensurePaymentSchema()
  checkContractVersion(body)
  const user = requireCheckoutUser(event)
  if (!cashierEnabled()) fail('CASHIER_DISABLED', '收银台暂未开放')
  const intent = body?.intent as CashierIntent
  const invalid = validateIntentForApp('official', intent)
  if (invalid) fail(invalid)
  const idempotency_key = String(body?.idempotency_key ?? '')
  const request_hash = sha256(JSON.stringify({ intent: { ...intent, entry_token: undefined } }))
  const replay = idempotentReplay(user.id, 'quote', idempotency_key, request_hash)
  if (replay) return replay

  const channels = contractChannels()
  let response: any
  if (intent.intent_type === 'resume_order') {
    const order = ownedOrder(user.id, String((intent as any).biz_order_no))
    expireOrderIfNeeded(order)
    const fresh = getOrder(order.biz_order_no)!
    const pub = publicOrder(fresh)
    response = {
      contract_version: CONTRACT_VERSION,
      quote_id: `q_${randomBytes(16).toString('base64url')}`,
      app_code: 'official', intent_type: 'resume_order',
      entry_source: pub.entry_source, entry_source_label: pub.entry_source_label,
      subject: pub.subject, description: '继续支付',
      amount_fen: pub.amount_fen, currency: 'CNY',
      lines: [{ label: pub.subject, amount_fen: pub.amount_fen }],
      already_owned: pub.status === 'paid',
      expires_at: pub.expires_at ?? new Date(Date.now() + 10 * 60_000).toISOString(),
      channels,
      pending_order: pub.status === 'pending' ? pendingOrderShape(fresh) : null,
      resume_order: pendingOrderShape(fresh),
    }
  } else {
    const collectionId = intent.intent_type === 'paid_collection' ? Number((intent as any).collection_id) : null
    const postId = intent.intent_type === 'paid_post' ? Number((intent as any).post_id) : null
    if ((collectionId !== null && (!Number.isInteger(collectionId) || collectionId <= 0))
      || (postId !== null && (!Number.isInteger(postId) || postId <= 0)))
      fail('INTENT_INVALID', '商品标识无效')
    let priced: ReturnType<typeof pricePaidProduct>
    try {
      priced = pricePaidProduct({ collectionId, postId })
    } catch (e: any) {
      if (e?.statusCode === 404) fail('PRODUCT_NOT_FOUND', e.message)
      fail('INTENT_INVALID', e?.message)
    }
    const derived = deriveEntry(event, user.id, intent, body)
    const already_owned = userOwnsProduct(user.id, collectionId, postId)
    const pending = already_owned ? null : findPendingOrder(user.id, collectionId, postId)
    const quote_id = `q_${randomBytes(16).toString('base64url')}`
    const expires_at = new Date(Date.now() + 10 * 60_000).toISOString()
    const snapshotText = JSON.stringify(priced!.snapshot)
    useDb().prepare(
      `INSERT INTO checkout_quotes(quote_id, app_code, user_id, intent_type, collection_id, post_id,
         subject, description, amount_fen, currency, entry_source, acquisition_source,
         snapshot, snapshot_hash, already_owned, pending_biz_order_no, expires_at)
       VALUES(?, 'official', ?, ?, ?, ?, ?, ?, ?, 'CNY', ?, ?, ?, ?, ?, ?, ?)`,
    ).run(quote_id, user.id, intent.intent_type, collectionId, postId, priced!.subject,
      intent.intent_type === 'paid_collection' ? '合集购买' : '单篇购买', priced!.amountFen,
      derived.entry_source, acquisitionSource(event), snapshotText, sha256(snapshotText),
      already_owned ? 1 : 0, pending?.biz_order_no ?? null, expires_at)
    response = {
      contract_version: CONTRACT_VERSION, quote_id, app_code: 'official',
      intent_type: intent.intent_type,
      entry_source: derived.entry_source, entry_source_label: derived.entry_source_label,
      subject: priced!.subject,
      description: intent.intent_type === 'paid_collection' ? '合集购买' : '单篇购买',
      amount_fen: priced!.amountFen, currency: 'CNY',
      lines: [{ label: intent.intent_type === 'paid_collection' ? '合集' : '单篇', amount_fen: priced!.amountFen }],
      already_owned, expires_at,
      channels: already_owned ? [] : channels,
      pending_order: pending ? pendingOrderShape(pending) : null,
      resume_order: null,
    }
  }
  idempotentStore(user.id, 'quote', idempotency_key, request_hash, response)
  return response
}

/* ---------------------------------------------------------- Confirm */
export async function checkoutConfirm(event: H3Event, body: any) {
  ensurePaymentSchema()
  checkContractVersion(body)
  const user = requireCheckoutUser(event)
  if (!cashierEnabled()) fail('CASHIER_DISABLED', '收银台暂未开放')
  const quote_id = String(body?.quote_id ?? '')
  const biz_order_no = String(body?.biz_order_no ?? '')
  if (Boolean(quote_id) === Boolean(biz_order_no))
    fail('REQUEST_INVALID', 'quote_id 与 biz_order_no 必须二选一')
  const channel = String(body?.channel ?? '') as Channel
  if (!['wechat', 'alipay', 'mock'].includes(channel))
    fail('CHANNEL_NOT_SUPPORTED', '该支付方式暂未接通')
  const idempotency_key = String(body?.idempotency_key ?? '')
  const request_hash = sha256(JSON.stringify({ quote_id, biz_order_no, channel }))
  const replay = idempotentReplay(user.id, 'confirm', idempotency_key, request_hash)
  if (replay) {
    // 模拟令牌轮换后回放新令牌，旧响应里的令牌已失效
    const order = getOrder(replay.biz_order_no) as any
    if (order?.channel === 'mock' && order.status === 'pending' && paymentMockEnabled())
      replay.pay_params = { mock_confirm_token: issueMockPayment(order).mock_confirm_token }
    return replay
  }

  if (channel === 'mock' && !paymentMockEnabled())
    fail('CHANNEL_UNAVAILABLE', paymentIsProduction() ? '模拟支付在生产环境强制关闭' : '模拟支付未开启', { channel })
  const option = contractChannels().find((c) => c.channel === channel)
  if (!option) fail('CHANNEL_UNAVAILABLE', '该支付方式尚未开通', { channel })
  if (!option!.available)
    fail('CHANNEL_UNAVAILABLE', option!.unavailable_reason || '该支付方式尚未开通', { channel })

  let response: any
  if (biz_order_no) {
    // 继续支付：不新建业务订单、不重新定价、不覆盖原 entry_source
    const order = ownedOrder(user.id, biz_order_no)
    expireOrderIfNeeded(order)
    const fresh = getOrder(biz_order_no) as any
    if (fresh.status === 'paid') fail('ORDER_ALREADY_PAID', '订单已支付')
    if (fresh.status === 'closed') fail('ORDER_CLOSED', '订单已关闭')
    if (fresh.status === 'expired') fail('ORDER_EXPIRED', '订单已过期，未扣款')
    if (fresh.channel === channel && fresh.pay_url && fresh.status === 'pending') {
      const payment = channel === 'mock'
        ? issueMockPayment(fresh)
        : {
            presentation: publicOrder(fresh).presentation,
            code_url: fresh.pay_url, redirect_url: fresh.pay_url,
          }
      response = confirmShape(fresh, payment)
    } else {
      const resumed = await resumeChannelOrder(fresh, channel, String(body?.return_path ?? '') || undefined)
      response = confirmShape(resumed.order, resumed.payment)
    }
  } else {
    const quote = useDb().prepare('SELECT * FROM checkout_quotes WHERE quote_id = ?').get(quote_id) as any
    if (!quote || quote.user_id !== user.id) fail('QUOTE_MISMATCH', '报价已失效，请重新打开收银台')
    if (new Date(quote.expires_at).getTime() <= Date.now()) fail('QUOTE_EXPIRED', '报价已过期，请重新确认')
    if (quote.already_owned || userOwnsProduct(user.id, quote.collection_id, quote.post_id))
      fail('ALREADY_OWNED', '已拥有该权益，无需重复购买')
    // 价格/商品在报价后变化：重新报价让用户再次确认金额，不按旧价偷偷建单
    let priced: ReturnType<typeof pricePaidProduct>
    try {
      priced = pricePaidProduct({ collectionId: quote.collection_id, postId: quote.post_id })
    } catch (e: any) {
      fail('PRODUCT_NOT_FOUND', e?.message)
    }
    if (priced!.amountFen !== quote.amount_fen) fail('QUOTE_EXPIRED', '商品价格已变化，请重新确认')
    if (quote.pending_biz_order_no) {
      const pending = getOrder(quote.pending_biz_order_no) as any
      if (pending && pending.user_id === user.id && pending.status === 'pending' && !expireOrderIfNeeded(pending)) {
        // 同一商品已有待支付单：转继续支付，不重复建单
        return checkoutConfirm(event, {
          contract_version: CONTRACT_VERSION, biz_order_no: pending.biz_order_no,
          channel, idempotency_key, return_path: body?.return_path,
        })
      }
    }
    const { order, payment } = await createOrder({
      userKey: `user:${user.id}`, userId: user.id,
      intentType: quote.intent_type, entrySource: quote.entry_source,
      acquisitionSource: quote.acquisition_source,
      channel, collectionId: quote.collection_id, postId: quote.post_id,
      idempotencyKey: idempotency_key ? `confirm:${user.id}:${idempotency_key}` : undefined,
      returnPath: String(body?.return_path ?? '') || undefined,
    })
    response = confirmShape(order, payment)
  }
  idempotentStore(user.id, 'confirm', idempotency_key, request_hash, response)
  return response
}

/* ---------------------------------------------------------- Get / Close / Mock */
export async function checkoutGetOrder(event: H3Event, bizOrderNo: string) {
  ensurePaymentSchema()
  const user = requireCheckoutUser(event)
  const order = ownedOrder(user.id, bizOrderNo)
  let channel_sync_error: string | null = null
  let fresh: any = order
  if (fresh.status === 'pending') {
    try {
      fresh = await syncOrderFromChannel(fresh)
    } catch (e: any) {
      channel_sync_error = String(e?.message ?? e).slice(0, 200)
    }
  }
  expireOrderIfNeeded(fresh)
  fresh = getOrder(bizOrderNo)
  return orderShape(fresh, channel_sync_error)
}

export async function checkoutCloseOrder(event: H3Event, bizOrderNo: string, body: any) {
  ensurePaymentSchema()
  checkContractVersion(body)
  const user = requireCheckoutUser(event)
  const order = ownedOrder(user.id, bizOrderNo)
  const idempotency_key = String(body?.idempotency_key ?? '')
  const request_hash = sha256(JSON.stringify({ biz_order_no: bizOrderNo }))
  const replay = idempotentReplay(user.id, 'close', idempotency_key, request_hash)
  if (replay) return replay
  expireOrderIfNeeded(order)
  const fresh = getOrder(bizOrderNo) as any
  if (fresh.status === 'paid') fail('ORDER_ALREADY_PAID', '订单已支付，不能取消')
  let closed = fresh
  if (fresh.status === 'pending' || fresh.status === 'failed') {
    try {
      closed = await closeChannelOrder(fresh)
    } catch (e: any) {
      if (String(e?.message ?? '').includes('已支付')) fail('ORDER_ALREADY_PAID', '订单已支付，不能取消')
      fail('CHANNEL_QUERY_FAILED', String(e?.message ?? '关单失败，请稍后重试'))
    }
  }
  const response = {
    contract_version: CONTRACT_VERSION, biz_order_no: bizOrderNo,
    status: publicOrder(closed).status,
    closed_at: closed.closed_at ?? (closed.status === 'closed' ? new Date().toISOString() : null),
  }
  idempotentStore(user.id, 'close', idempotency_key, request_hash, response)
  return response
}

/** 模拟支付第二阶段（适配器内部接口）：后端完成支付事实，走同一履约路径。 */
export async function checkoutMockConfirm(event: H3Event, bizOrderNo: string, body: any) {
  ensurePaymentSchema()
  checkContractVersion(body)
  const user = requireCheckoutUser(event)
  if (!paymentMockEnabled())
    fail('CHANNEL_UNAVAILABLE', paymentIsProduction() ? '模拟支付在生产环境强制关闭' : '模拟支付未开启', { channel: 'mock' })
  const order = ownedOrder(user.id, bizOrderNo)
  if (order.channel !== 'mock') fail('CHANNEL_NOT_SUPPORTED', '该订单不是模拟订单')
  expireOrderIfNeeded(order)
  const fresh = getOrder(bizOrderNo) as any
  if (fresh.status === 'paid') return orderShape(fresh)
  if (fresh.status === 'closed') fail('ORDER_CLOSED', '订单已关闭')
  if (fresh.status === 'expired') fail('ORDER_EXPIRED', '订单已过期，未扣款')
  if (!verifyMockToken(fresh, String(body?.mock_confirm_token ?? '')))
    fail('REQUEST_INVALID', '模拟支付参数已失效，请刷新状态后重试')
  applyPaymentEvent({
    eventId: `mock:${fresh.biz_order_no}:${fresh.payment_no ?? ''}`,
    type: 'payment.paid', appCode: 'official', bizOrderNo: fresh.biz_order_no,
    paymentNo: fresh.payment_no ?? '', channel: 'mock',
    amountFen: fresh.amount_fen, paidAt: new Date().toISOString(), source: 'mock',
  })
  return orderShape(getOrder(bizOrderNo))
}

export { entrySourceLabel }
