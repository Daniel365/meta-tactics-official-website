/**
 * meta-payment-core 最小内核（本仓 packages/shared 形态，P1）
 * 只管「钱的通道」纯逻辑：模拟支付环境判定、渠道可用性、入口来源注册表、
 * 支付事件 payload/签名、只追加流水账本口径。不 import 业务用户/商品模块，
 * 持久化由各项目适配器落 pay_* 表（脱耦合，接入文档 §12）。
 */
import { createHmac, timingSafeEqual } from 'node:crypto'
import {
  CONTRACT_VERSION,
  type AppCode, type Channel, type ChannelOption, type CheckoutKind,
  type IntentType, type Presentation, presentationForCheckoutKind,
} from '../payment-client/index.ts'

/* ---------------------------------------------------------- 环境与模拟支付 */
/** 非生产只认显式 development/test；其余（含未设置、staging、production）按生产 fail-closed。 */
export function isProductionEnv(node_env: string | undefined | null): boolean {
  const v = String(node_env ?? '').trim().toLowerCase()
  return v !== 'development' && v !== 'test'
}

export function mockChannelAvailable(input: {
  cashier_enabled: boolean
  payment_mock_enabled: boolean
  node_env: string | undefined | null
}): boolean {
  return input.cashier_enabled && input.payment_mock_enabled && !isProductionEnv(input.node_env)
}

/* ---------------------------------------------------------- 渠道可用性 */
export type ChannelAvailabilityInput = {
  channel: Channel
  label: string
  icon?: string
  checkout_kind: CheckoutKind
  checkout_label: string
  sort: number
  /** 渠道自身启用 */
  enabled: boolean
  /** 商户参数完整 */
  configured: boolean
  /** 结算方式已接通 */
  supported: boolean
  missing_labels?: string[]
  unsupported_reason?: string | null
}

export function evaluateChannels(input: {
  cashier_enabled: boolean
  payment_enabled: boolean
  payment_mock_enabled: boolean
  node_env: string | undefined | null
  channels: ChannelAvailabilityInput[]
}): ChannelOption[] {
  const out: ChannelOption[] = input.channels
    .filter((c) => c.channel !== 'mock')
    .map((c) => {
      let reason: string | null = null
      if (!input.cashier_enabled) reason = '收银台暂未开放'
      else if (!c.supported) reason = c.unsupported_reason || `${c.label}当前结算方式暂未接通`
      else if (!input.payment_enabled) reason = '真实支付尚未开通'
      else if (!c.enabled) reason = `${c.label}尚未开通`
      else if (!c.configured)
        reason = `${c.label}尚未开通${c.missing_labels?.length ? `（还缺：${c.missing_labels.join('、')}）` : ''}`
      return {
        channel: c.channel,
        label: c.label,
        icon: c.icon || c.channel,
        checkout_kind: c.checkout_kind,
        presentation: presentationForCheckoutKind(c.checkout_kind),
        checkout_label: c.checkout_label,
        available: reason === null,
        unavailable_reason: reason,
        sort: c.sort,
      }
    })
  // 模拟支付：三项目统一开放、排序在真实渠道之后；生产永不下发（不是禁用展示，是不下发）
  if (!isProductionEnv(input.node_env) && input.cashier_enabled) {
    const available = mockChannelAvailable(input)
    out.push({
      channel: 'mock',
      label: '模拟支付',
      icon: 'mock',
      checkout_kind: 'mock',
      presentation: 'mock',
      checkout_label: '模拟付款（不产生真实扣款）',
      available,
      unavailable_reason: available ? null : '模拟支付未开启',
      sort: 90,
    })
  }
  return out.sort((a, b) => a.sort - b.sort)
}

/* ---------------------------------------------------------- 入口来源注册表（契约 §2.1） */
export const ENTRY_SOURCE_REGISTRY: Record<string, { label: string; intents: IntentType[] }> = {
  'official:paid_wall_collection': { label: '官网·付费墙·购买合集', intents: ['paid_collection'] },
  'official:paid_wall_post': { label: '官网·付费墙·购买单篇', intents: ['paid_post'] },
  'official:collection_detail_purchase': { label: '官网·合集页·购买合集', intents: ['paid_collection'] },
  'official:post_detail_purchase': { label: '官网·文章页·购买单篇', intents: ['paid_post'] },
  'metadream:billing_membership': { label: '梦媒·账单页·开通会员', intents: ['product_sku'] },
  'metadream:billing_points': { label: '梦媒·账单页·购买积分', intents: ['product_sku'] },
  'metadream:creation_insufficient_points': { label: '梦媒·创作中·积分不足去购买', intents: ['product_sku'] },
  'gateway:billing_recharge': { label: '网关·账单页·充值', intents: ['balance_topup'] },
  'gateway:console_low_balance': { label: '网关·控制台·余额不足去充值', intents: ['balance_topup'] },
  'gateway:pricing_recharge': { label: '网关·价格页·充值', intents: ['balance_topup'] },
}

export function entrySourceLabel(app_code: AppCode, entry_source: string): string {
  if (!entry_source || entry_source === 'unknown') return '未知入口'
  return ENTRY_SOURCE_REGISTRY[`${app_code}:${entry_source}`]?.label ?? entry_source
}

export type EntryContextRecord = {
  app_code: string
  entry_source: string
  intent_type: string
  subject_type: string
  subject_id: string
  user_id: number | null
  guest_id: number | null
  expires_at: string
}

/**
 * 从服务端签发的 entry_token 记录派生 entry_source。
 * 归因永不阻断支付：缺失/过期/伪造/跨项目/跨用户/跨商品一律 unknown，
 * 伪造类返回 audit=true 供适配器写安全审计，不报错、不泄露校验细节。
 */
export function deriveEntrySource(input: {
  app_code: AppCode
  intent_type: IntentType
  subject_type: string
  subject_id: string
  user_id: number
  /** 该访客已合并到的用户（访客登录合并重绑） */
  guest_merged_user_id?: number | null
  record: EntryContextRecord | null
  now?: Date
}): { entry_source: string; entry_source_label: string; audit: boolean } {
  const unknown = (audit: boolean) => ({ entry_source: 'unknown', entry_source_label: '未知入口', audit })
  const r = input.record
  if (!r) return unknown(false)
  const now = input.now ?? new Date()
  if (new Date(r.expires_at).getTime() <= now.getTime()) return unknown(false)
  const reg = ENTRY_SOURCE_REGISTRY[`${input.app_code}:${r.entry_source}`]
  const owner_ok = r.user_id === input.user_id
    || (r.user_id === null && r.guest_id !== null && input.guest_merged_user_id === input.user_id)
    || (r.user_id === null && r.guest_id === null)
  const ok = r.app_code === input.app_code
    && r.intent_type === input.intent_type
    && r.subject_type === input.subject_type
    && String(r.subject_id) === String(input.subject_id)
    && owner_ok
    && Boolean(reg?.intents.includes(input.intent_type))
  if (!ok) return unknown(true)
  return { entry_source: r.entry_source, entry_source_label: entrySourceLabel(input.app_code, r.entry_source), audit: false }
}

/* ---------------------------------------------------------- 支付事件（契约 §9） */
export type PaymentEventType = 'payment.paid' | 'payment.refunded' | 'payment.closed'
export type PaymentEventPayload = {
  contract_version: string
  event_id: string
  event_type: PaymentEventType
  app_code: AppCode
  biz_order_no: string
  payment_no: string
  intent_type: IntentType | string
  entry_source: string
  channel: Channel | string
  checkout_kind: CheckoutKind | string
  presentation: Presentation | string
  channel_trade_no: string | null
  amount_fen: number
  paid_amount_fen: number | null
  currency: 'CNY'
  paid_at: string | null
  occurred_at: string
  refund_no?: string
  refund_amount_fen?: number
  refunded_at?: string
  is_mock: boolean
}

export function buildPaymentEvent(
  input: Omit<PaymentEventPayload, 'contract_version' | 'currency' | 'is_mock'> & { is_mock?: boolean },
): PaymentEventPayload {
  return {
    contract_version: CONTRACT_VERSION,
    currency: 'CNY',
    is_mock: input.is_mock ?? input.channel === 'mock',
    ...input,
  }
}

/** HMAC-SHA256(secret, timestamp + '.' + raw_body) hex（契约 §9.3）。 */
export function signPaymentEvent(secret: string, timestamp: string, raw_body: string): string {
  return createHmac('sha256', secret).update(`${timestamp}.${raw_body}`, 'utf8').digest('hex')
}
export function verifyPaymentEventSignature(
  secret: string, timestamp: string, raw_body: string, signature: string,
  tolerance_seconds = 300, now_seconds = Math.floor(Date.now() / 1000),
): boolean {
  if (!secret || !signature) return false
  const ts = Number(timestamp)
  if (!Number.isFinite(ts) || Math.abs(now_seconds - ts) > tolerance_seconds) return false
  const expected = signPaymentEvent(secret, timestamp, raw_body)
  const got = signature.trim().toLowerCase().replace(/^sha256=/, '')
  if (!/^[0-9a-f]{64}$/.test(got)) return false
  return timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(got, 'hex'))
}

/** 历史驼峰事件只读兼容一版：归一化为下划线（契约 §13）。 */
export function normalizePaymentEventPayload(raw: any): PaymentEventPayload | null {
  if (!raw || typeof raw !== 'object') return null
  const pick = (...keys: string[]) => {
    for (const k of keys) if (raw[k] !== undefined) return raw[k]
    return undefined
  }
  const event_type = pick('event_type', 'type')
  if (!['payment.paid', 'payment.refunded', 'payment.closed'].includes(event_type)) return null
  return {
    contract_version: String(pick('contract_version') ?? CONTRACT_VERSION),
    event_id: String(pick('event_id', 'eventId') ?? ''),
    event_type,
    app_code: pick('app_code', 'appCode'),
    biz_order_no: String(pick('biz_order_no', 'bizOrderNo') ?? ''),
    payment_no: String(pick('payment_no', 'paymentNo') ?? ''),
    intent_type: String(pick('intent_type', 'intentType') ?? ''),
    entry_source: String(pick('entry_source', 'entrySource') ?? 'unknown'),
    channel: String(pick('channel') ?? ''),
    checkout_kind: String(pick('checkout_kind', 'checkoutKind') ?? ''),
    presentation: String(pick('presentation') ?? ''),
    channel_trade_no: pick('channel_trade_no', 'channelTradeNo') ?? null,
    amount_fen: Number(pick('amount_fen', 'amountFen')),
    paid_amount_fen: pick('paid_amount_fen', 'paidAmountFen') ?? null,
    currency: 'CNY',
    paid_at: pick('paid_at', 'paidAt') ?? null,
    occurred_at: String(pick('occurred_at', 'occurredAt') ?? new Date().toISOString()),
    refund_no: pick('refund_no', 'refundNo'),
    refund_amount_fen: pick('refund_amount_fen', 'refundAmountFen'),
    refunded_at: pick('refunded_at', 'refundedAt'),
    is_mock: Boolean(pick('is_mock') ?? pick('channel') === 'mock'),
  }
}

/* ---------------------------------------------------------- 流水账本（接入文档 §12.2） */
export type LedgerEntryType =
  | 'payment_created' | 'payment_paid' | 'payment_closed' | 'payment_expired' | 'payment_failed'
  | 'refund_created' | 'refund_succeeded' | 'refund_failed' | 'fee_confirmed'
  | 'reversal' | 'reconciliation_adjustment'

export const LEDGER_DIRECTION: Record<LedgerEntryType, 'income' | 'refund' | 'fee' | 'none'> = {
  payment_created: 'none',
  payment_paid: 'income',
  payment_closed: 'none',
  payment_expired: 'none',
  payment_failed: 'none',
  refund_created: 'none',
  refund_succeeded: 'refund',
  refund_failed: 'none',
  fee_confirmed: 'fee',
  reversal: 'none',
  reconciliation_adjustment: 'none',
}

export type LedgerEntry = {
  ledger_entry_id: string
  app_code: AppCode
  biz_order_no: string
  payment_no: string
  refund_no: string | null
  entry_type: LedgerEntryType
  direction: 'income' | 'refund' | 'fee' | 'none'
  amount_fen: number
  fee_amount_fen: number | null
  currency: 'CNY'
  channel: string
  checkout_kind: string
  presentation: string
  channel_trade_no: string | null
  status_before: string
  status_after: string
  source: 'callback' | 'query' | 'system' | 'operator' | 'mock' | 'reconciliation'
  is_mock: boolean
  occurred_at: string
}

export function buildLedgerEntry(
  input: Omit<LedgerEntry, 'direction' | 'currency' | 'is_mock' | 'fee_amount_fen'> & {
    direction?: LedgerEntry['direction']; fee_amount_fen?: number | null; is_mock?: boolean
  },
): LedgerEntry {
  const direction = input.direction ?? LEDGER_DIRECTION[input.entry_type]
  return {
    ...input,
    direction,
    currency: 'CNY',
    fee_amount_fen: input.fee_amount_fen ?? null,
    is_mock: input.is_mock ?? input.channel === 'mock',
    // 非资金事件金额为 0，不冒充收入
    amount_fen: direction === 'none' ? 0 : input.amount_fen,
  }
}

/** 收入统计从流水派生，模拟流水默认排除（不计真实收入）。 */
export function summarizeLedger(entries: Pick<LedgerEntry, 'entry_type' | 'direction' | 'amount_fen' | 'is_mock'>[]) {
  let real_income_fen = 0
  let real_refund_fen = 0
  let mock_paid_fen = 0
  let paid_count = 0
  for (const e of entries) {
    if (e.entry_type === 'payment_paid') {
      if (e.is_mock) mock_paid_fen += e.amount_fen
      else { real_income_fen += e.amount_fen; paid_count += 1 }
    }
    if (e.entry_type === 'refund_succeeded' && !e.is_mock) real_refund_fen += e.amount_fen
  }
  return {
    real_income_fen,
    real_refund_fen,
    net_income_fen: real_income_fen - real_refund_fen,
    mock_paid_fen,
    paid_count,
  }
}
