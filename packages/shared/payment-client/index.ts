/**
 * @meta/payment-client（本仓 packages/shared 形态，P1）
 * 统一收银台契约 1.2：纯 TS、无框架依赖。三项目共用同一份类型/状态机/错误码，
 * 字段全下划线；前端永不传金额、user_id、entry_source（只传服务端签发的 entry_token）。
 */
export const CONTRACT_VERSION = '1.2'

export type AppCode = 'metadream' | 'gateway' | 'official'
export type Channel = 'wechat' | 'alipay' | 'mock'
export type CheckoutKind = 'wechat_native' | 'alipay_page' | 'alipay_face_to_face' | 'mock'
export type Presentation = 'qr_code' | 'redirect' | 'mock'
export type IntentType = 'product_sku' | 'balance_topup' | 'paid_collection' | 'paid_post' | 'resume_order'
export type OrderStatus = 'pending' | 'paid' | 'closed' | 'expired' | 'refunding' | 'refunded' | 'partially_refunded'
export type PaymentStatus = 'pending' | 'paid' | 'closed' | 'expired' | 'failed' | 'refunding' | 'refunded'
export type FulfillmentStatus = 'not_started' | 'processing' | 'fulfilled' | 'failed'
export type CashierState =
  | 'idle' | 'quoting' | 'ready' | 'creating' | 'awaiting_payment'
  | 'checking' | 'paid' | 'expired' | 'unknown' | 'error' | 'closed'

export type CashierIntent =
  | { intent_type: 'product_sku'; sku: string; quantity?: number; entry_token?: string }
  | { intent_type: 'balance_topup'; points: number; entry_token?: string }
  | { intent_type: 'paid_collection'; collection_id: string; entry_token?: string }
  | { intent_type: 'paid_post'; post_id: string; entry_token?: string }
  | { intent_type: 'resume_order'; biz_order_no: string; entry_token?: string }

export const APP_INTENTS: Record<AppCode, IntentType[]> = {
  metadream: ['product_sku', 'resume_order'],
  gateway: ['balance_topup', 'resume_order'],
  official: ['paid_collection', 'paid_post', 'resume_order'],
}

export type ChannelOption = {
  channel: Channel
  label: string
  icon: string
  checkout_kind: CheckoutKind
  presentation: Presentation
  checkout_label: string
  available: boolean
  unavailable_reason: string | null
  sort: number
}

export type PendingOrder = {
  biz_order_no: string
  intent_type: IntentType
  subject: string
  amount_fen: number
  currency: 'CNY'
  status: OrderStatus
  channel: Channel | null
  checkout_kind: CheckoutKind | null
  presentation: Presentation | null
  expires_at: string | null
}

export type QuoteResponse = {
  contract_version: string
  quote_id: string
  app_code: AppCode
  intent_type: IntentType
  entry_source: string
  entry_source_label: string
  subject: string
  description: string
  amount_fen: number
  currency: 'CNY'
  lines: { label: string; amount_fen: number }[]
  already_owned: boolean
  expires_at: string
  channels: ChannelOption[]
  pending_order: PendingOrder | null
  resume_order: PendingOrder | null
}

export type PayParams =
  | { code_url: string }
  | { redirect_url: string }
  | { mock_confirm_token: string }

export type ConfirmResponse = {
  contract_version: string
  app_code: AppCode
  biz_order_no: string
  payment_no: string
  intent_type: IntentType
  entry_source: string
  subject: string
  amount_fen: number
  currency: 'CNY'
  status: OrderStatus
  channel: Channel
  checkout_kind: CheckoutKind
  presentation: Presentation
  pay_params: PayParams | null
  expires_at: string | null
  created_at: string
}

export type OrderResponse = ConfirmResponse & {
  entry_source_label: string
  acquisition_source: string
  paid_amount_fen: number | null
  paid_at: string | null
  channel_sync_error: string | null
  fulfillment_status: FulfillmentStatus
  is_mock: boolean
}

export type CloseResponse = {
  contract_version: string
  biz_order_no: string
  status: OrderStatus
  closed_at: string | null
}

export type CashierResult = {
  status: 'paid' | 'cancelled' | 'expired' | 'failed' | 'unknown'
  biz_order_no: string | null
  payment_no: string | null
  intent_type: IntentType | null
  entry_source: string | null
  acquisition_source: string | null
  channel: Channel | null
  amount_fen: number | null
}

export interface CashierAdapter {
  quote: (intent: CashierIntent, idempotency_key: string) => Promise<QuoteResponse>
  confirm: (params: {
    quote_id?: string; biz_order_no?: string; channel: Channel; idempotency_key: string
  }) => Promise<ConfirmResponse>
  get_order: (biz_order_no: string) => Promise<OrderResponse>
  close_order: (biz_order_no: string, idempotency_key: string) => Promise<CloseResponse>
  ensure_login: (intent?: CashierIntent) => Promise<boolean>
  /** 模拟支付第二阶段收敛在适配器内，业务页不感知。 */
  mock_confirm?: (biz_order_no: string, mock_confirm_token: string, idempotency_key: string) => Promise<OrderResponse>
  on_paid?: (result: CashierResult) => void | Promise<void>
}

/* ---------------------------------------------------------- 错误码注册表（契约 §8.2） */
export const PAYMENT_ERRORS = {
  REQUEST_INVALID: { http: 400, retryable: false, message: '请求无效' },
  CONTRACT_VERSION_UNSUPPORTED: { http: 400, retryable: false, message: '收银台版本已更新，请刷新页面' },
  INTENT_INVALID: { http: 400, retryable: false, message: '购买参数无效' },
  INTENT_NOT_SUPPORTED: { http: 400, retryable: false, message: '当前项目不支持该购买类型' },
  AUTH_REQUIRED: { http: 401, retryable: false, message: '请先登录' },
  CASHIER_DISABLED: { http: 403, retryable: false, message: '收银台暂未开放' },
  PRODUCT_NOT_FOUND: { http: 404, retryable: false, message: '商品不存在或已下架' },
  ORDER_NOT_FOUND: { http: 404, retryable: false, message: '订单不存在' },
  QUOTE_EXPIRED: { http: 409, retryable: true, message: '报价已过期，请重新确认' },
  QUOTE_MISMATCH: { http: 409, retryable: false, message: '报价已失效，请重新打开收银台' },
  ALREADY_OWNED: { http: 409, retryable: false, message: '已拥有该权益，无需重复购买' },
  PENDING_ORDER_EXISTS: { http: 409, retryable: false, message: '已有待支付订单，请先继续支付或取消' },
  ORDER_ALREADY_PAID: { http: 409, retryable: false, message: '订单已支付' },
  ORDER_CLOSED: { http: 409, retryable: false, message: '订单已关闭' },
  ORDER_EXPIRED: { http: 409, retryable: false, message: '订单已过期，未扣款' },
  IDEMPOTENCY_CONFLICT: { http: 409, retryable: false, message: '请求已处理，请勿重复提交' },
  CHANNEL_UNAVAILABLE: { http: 422, retryable: false, message: '该支付方式尚未开通' },
  CHANNEL_NOT_SUPPORTED: { http: 422, retryable: false, message: '该结算方式暂未接通' },
  RATE_LIMITED: { http: 429, retryable: true, message: '请求过于频繁，请稍后再试' },
  CHANNEL_CREATE_FAILED: { http: 502, retryable: true, message: '渠道下单失败，请稍后重试' },
  CHANNEL_QUERY_FAILED: { http: 502, retryable: true, message: '查单暂未通，请勿重复支付' },
  INTERNAL_ERROR: { http: 500, retryable: true, message: '系统繁忙，请稍后再试' },
} as const
export type PaymentErrorCode = keyof typeof PAYMENT_ERRORS

export type PaymentErrorBody = {
  contract_version: string
  error: { code: PaymentErrorCode; message: string; retryable: boolean; details?: Record<string, unknown> }
}

export function paymentErrorBody(
  code: PaymentErrorCode, message?: string, details?: Record<string, unknown>,
): PaymentErrorBody {
  const def = PAYMENT_ERRORS[code]
  return {
    contract_version: CONTRACT_VERSION,
    error: { code, message: message || def.message, retryable: def.retryable, ...(details ? { details } : {}) },
  }
}

/** 从任意 $fetch/HTTP 错误里提取契约错误（兼容 Nitro 包裹层）。 */
export function parsePaymentError(e: any): { code: PaymentErrorCode; message: string; retryable: boolean } {
  const candidates = [e?.data, e?.data?.data, e?.response?._data, e?.response?._data?.data, e]
  for (const c of candidates) {
    const code = c?.error?.code
    if (code && code in PAYMENT_ERRORS)
      return { code, message: String(c.error.message || PAYMENT_ERRORS[code as PaymentErrorCode].message), retryable: Boolean(c.error.retryable) }
  }
  const status = Number(e?.statusCode ?? e?.status ?? e?.response?.status ?? 0)
  if (status === 401) return { code: 'AUTH_REQUIRED', message: '请先登录', retryable: false }
  return { code: 'INTERNAL_ERROR', message: String(e?.data?.message || e?.message || '系统繁忙，请稍后再试'), retryable: true }
}

/* ---------------------------------------------------------- 状态机（契约 §5.3） */
export type CashierEvent =
  | 'open' | 'quote_ok' | 'quote_fail' | 'confirm' | 'confirm_ok' | 'confirm_fail'
  | 'check' | 'paid' | 'expired' | 'unknown' | 'error' | 'close' | 'retry'

const TRANSITIONS: Record<CashierState, Partial<Record<CashierEvent, CashierState>>> = {
  idle: { open: 'quoting' },
  quoting: { quote_ok: 'ready', quote_fail: 'error', error: 'error', close: 'closed' },
  ready: { confirm: 'creating', close: 'closed', open: 'quoting', expired: 'expired' },
  creating: { confirm_ok: 'awaiting_payment', confirm_fail: 'error', error: 'error', paid: 'paid' },
  awaiting_payment: { check: 'checking', paid: 'paid', expired: 'expired', unknown: 'unknown', error: 'error', close: 'closed' },
  checking: { paid: 'paid', expired: 'expired', unknown: 'unknown', error: 'error', confirm_ok: 'awaiting_payment', close: 'closed' },
  paid: { close: 'closed' },
  expired: { retry: 'quoting', open: 'quoting', close: 'closed' },
  unknown: { check: 'checking', paid: 'paid', expired: 'expired', close: 'closed' },
  error: { retry: 'quoting', open: 'quoting', close: 'closed' },
  closed: { open: 'quoting' },
}

export function transition(state: CashierState, event: CashierEvent): CashierState {
  return TRANSITIONS[state]?.[event] ?? state
}
export function canTransition(state: CashierState, event: CashierEvent): boolean {
  return Boolean(TRANSITIONS[state]?.[event])
}

/** 查单节奏：确认后前 2 分钟每 3 秒，之后每 10 秒（契约 §7.1）。 */
export function nextPollDelayMs(elapsed_ms: number): number {
  return elapsed_ms < 120_000 ? 3_000 : 10_000
}

const ORDER_STATUSES: OrderStatus[] = ['pending', 'paid', 'closed', 'expired', 'refunding', 'refunded', 'partially_refunded']
/** 未知枚举进 unknown 展示并查单，不猜测成功；历史 failed 业务单按 closed 解释（失败只在支付单层）。 */
export function normalizeOrderStatus(raw: unknown): OrderStatus | 'unknown' {
  const s = String(raw ?? '')
  if ((ORDER_STATUSES as string[]).includes(s)) return s as OrderStatus
  if (s === 'failed') return 'closed'
  return 'unknown'
}
export function isTerminalOrderStatus(s: OrderStatus | 'unknown'): boolean {
  return s === 'paid' || s === 'closed' || s === 'expired' || s === 'refunded'
}

/* ---------------------------------------------------------- 旧值归一（历史快照只读兼容） */
export function contractCheckoutKind(channel: string, raw: unknown): CheckoutKind | null {
  const k = String(raw ?? '')
  if (k === 'wechat_native' || k === 'alipay_page' || k === 'alipay_face_to_face' || k === 'mock') return k
  if (channel === 'mock') return 'mock'
  if (channel === 'wechat' && ['native_qr', 'native', 'qr', 'scan', ''].includes(k)) return 'wechat_native'
  if (channel === 'alipay' && ['official_payment', 'page_pay', 'computer', 'web', 'redirect', ''].includes(k)) return 'alipay_page'
  if (channel === 'alipay' && k === 'face_to_face') return 'alipay_face_to_face'
  return null
}
export function contractPresentation(raw: unknown, channel?: string): Presentation | null {
  const p = String(raw ?? '')
  if (p === 'qr_code' || p === 'redirect' || p === 'mock') return p
  if (p === 'qr') return 'qr_code'
  if (channel === 'mock') return 'mock'
  return null
}
export function presentationForCheckoutKind(kind: CheckoutKind): Presentation {
  return kind === 'alipay_page' ? 'redirect' : kind === 'mock' ? 'mock' : 'qr_code'
}

/* ---------------------------------------------------------- 幂等键 / 恢复 / 渠道记忆 */
export function newIdempotencyKey(action: 'quote' | 'confirm' | 'close' | 'mock'): string {
  const uuid = (globalThis as any).crypto?.randomUUID?.()
    ?? `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 14)}`
  return `${action}_${uuid}`
}

export type RecoveryRecord = {
  biz_order_no: string; app_code: AppCode; intent_type: IntentType; saved_at: string
}
type StorageLike = { getItem: (k: string) => string | null; setItem: (k: string, v: string) => void; removeItem: (k: string) => void }
export const RECOVERY_KEY = 'meta_cashier_recovery'
export const LAST_CHANNEL_KEY = 'meta_cashier_last_channel'

export function saveRecovery(storage: StorageLike, rec: Omit<RecoveryRecord, 'saved_at'>): void {
  // 只存定位信息：不存 entry_token、支付参数、金额、凭证（契约 §7.2）
  storage.setItem(RECOVERY_KEY, JSON.stringify({ ...rec, saved_at: new Date().toISOString() }))
}
export function loadRecovery(storage: StorageLike): RecoveryRecord | null {
  try {
    const raw = storage.getItem(RECOVERY_KEY)
    if (!raw) return null
    const v = JSON.parse(raw)
    if (!v?.biz_order_no || !v?.app_code || !v?.intent_type) return null
    return { biz_order_no: String(v.biz_order_no), app_code: v.app_code, intent_type: v.intent_type, saved_at: String(v.saved_at ?? '') }
  } catch { return null }
}
export function clearRecovery(storage: StorageLike): void {
  try { storage.removeItem(RECOVERY_KEY) } catch { /* ignore */ }
}
export function rememberChannel(storage: StorageLike, channel: Channel): void {
  try { storage.setItem(LAST_CHANNEL_KEY, channel) } catch { /* ignore */ }
}
export function recalledChannel(storage: StorageLike): Channel | null {
  try {
    const v = storage.getItem(LAST_CHANNEL_KEY)
    return v === 'wechat' || v === 'alipay' || v === 'mock' ? v : null
  } catch { return null }
}
export function pickDefaultChannel(channels: ChannelOption[], last: Channel | null): Channel | null {
  const avail = [...channels].filter((c) => c.available).sort((a, b) => a.sort - b.sort)
  if (last && avail.some((c) => c.channel === last)) return last
  return avail[0]?.channel ?? null
}

/* ---------------------------------------------------------- 展示与安全校验 */
export function formatYuan(amount_fen: number): string {
  const sign = amount_fen < 0 ? '-' : ''
  const abs = Math.abs(Math.trunc(amount_fen))
  return `${sign}¥${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`
}

/** redirect_url 只接受后端下发且域名在渠道白名单内（契约 §4.2）。 */
export function isAllowedRedirectUrl(raw: string): boolean {
  try {
    const u = new URL(raw)
    if (u.protocol !== 'https:') return false
    return /(^|\.)alipay\.com$/i.test(u.hostname)
      || /(^|\.)alipaydev\.com$/i.test(u.hostname)
      || u.hostname === 'pay.weixin.qq.com'
  } catch { return false }
}

export function validateIntentForApp(app_code: AppCode, intent: CashierIntent): PaymentErrorCode | null {
  if (!intent || typeof intent !== 'object') return 'INTENT_INVALID'
  if (!APP_INTENTS[app_code].includes(intent.intent_type)) return 'INTENT_NOT_SUPPORTED'
  if (intent.intent_type === 'paid_collection' && !String((intent as any).collection_id ?? '').trim()) return 'INTENT_INVALID'
  if (intent.intent_type === 'paid_post' && !String((intent as any).post_id ?? '').trim()) return 'INTENT_INVALID'
  if (intent.intent_type === 'resume_order' && !String((intent as any).biz_order_no ?? '').trim()) return 'INTENT_INVALID'
  if (intent.intent_type === 'product_sku' && !String((intent as any).sku ?? '').trim()) return 'INTENT_INVALID'
  if (intent.intent_type === 'balance_topup' && !(Number.isInteger((intent as any).points) && (intent as any).points > 0)) return 'INTENT_INVALID'
  return null
}

export const ORDER_STATUS_LABELS: Record<string, string> = {
  pending: '待支付', paid: '已支付', closed: '已关闭', expired: '已过期',
  refunding: '退款中', refunded: '已退款', partially_refunded: '部分退款', unknown: '状态确认中',
}
