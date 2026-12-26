/**
 * 契约夹具（P1 出口）：三项目 quote/confirm/get_order/close_order 成功与主要错误。
 * 仅供单测/联调对照形状，不含真实商户参数。
 */
import { CONTRACT_VERSION, paymentErrorBody, type QuoteResponse, type ConfirmResponse, type OrderResponse, type CloseResponse } from './index.ts'

export const quoteFixtureOfficial: QuoteResponse = {
  contract_version: CONTRACT_VERSION,
  quote_id: 'q_fixture_official',
  app_code: 'official',
  intent_type: 'paid_collection',
  entry_source: 'paid_wall_collection',
  entry_source_label: '官网·付费墙·购买合集',
  subject: '知光共创',
  description: '合集购买',
  amount_fen: 19900,
  currency: 'CNY',
  lines: [{ label: '合集', amount_fen: 19900 }],
  already_owned: false,
  expires_at: '2026-12-26T08:10:00.000Z',
  channels: [
    {
      channel: 'wechat', label: '微信支付', icon: 'wechat', checkout_kind: 'wechat_native',
      presentation: 'qr_code', checkout_label: '扫码付款', available: false,
      unavailable_reason: '微信支付尚未开通', sort: 10,
    },
    {
      channel: 'mock', label: '模拟支付', icon: 'mock', checkout_kind: 'mock',
      presentation: 'mock', checkout_label: '模拟付款（不产生真实扣款）', available: true,
      unavailable_reason: null, sort: 90,
    },
  ],
  pending_order: null,
  resume_order: null,
}

export const confirmFixtureMock: ConfirmResponse = {
  contract_version: CONTRACT_VERSION,
  app_code: 'official',
  biz_order_no: 'OF202612260001',
  payment_no: 'PAYOF202612260001',
  intent_type: 'paid_collection',
  entry_source: 'paid_wall_collection',
  subject: '知光共创',
  amount_fen: 19900,
  currency: 'CNY',
  status: 'pending',
  channel: 'mock',
  checkout_kind: 'mock',
  presentation: 'mock',
  pay_params: { mock_confirm_token: 'mock_fixture_token' },
  expires_at: '2026-12-26T08:30:00.000Z',
  created_at: '2026-12-26T08:00:00.000Z',
}

export const orderFixturePaid: OrderResponse = {
  ...confirmFixtureMock,
  entry_source_label: '官网·付费墙·购买合集',
  acquisition_source: 'unknown',
  status: 'paid',
  pay_params: null,
  paid_amount_fen: 19900,
  paid_at: '2026-12-26T08:01:00.000Z',
  channel_sync_error: null,
  fulfillment_status: 'fulfilled',
  is_mock: true,
}

export const closeFixture: CloseResponse = {
  contract_version: CONTRACT_VERSION,
  biz_order_no: 'OF202612260001',
  status: 'closed',
  closed_at: '2026-12-26T08:05:00.000Z',
}

export const errorFixtures = {
  auth_required: paymentErrorBody('AUTH_REQUIRED'),
  channel_unavailable: paymentErrorBody('CHANNEL_UNAVAILABLE', '微信支付尚未开通', { channel: 'wechat' }),
  quote_expired: paymentErrorBody('QUOTE_EXPIRED'),
  order_not_found: paymentErrorBody('ORDER_NOT_FOUND'),
  already_owned: paymentErrorBody('ALREADY_OWNED'),
}
