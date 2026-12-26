/**
 * 统一收银台契约 1.2 单测（node --test，Node >= 22 类型剥离直接跑 TS 共享层）。
 * 运行：node --test tests/payment-contract.test.mjs
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  transition, nextPollDelayMs, normalizeOrderStatus, contractCheckoutKind,
  contractPresentation, validateIntentForApp, isAllowedRedirectUrl,
  saveRecovery, loadRecovery, pickDefaultChannel, parsePaymentError,
} from '../packages/shared/payment-client/index.ts'
import { quoteFixtureOfficial, confirmFixtureMock, orderFixturePaid, errorFixtures } from '../packages/shared/payment-client/fixtures.ts'
import {
  isProductionEnv, mockChannelAvailable, evaluateChannels, deriveEntrySource,
  buildPaymentEvent, signPaymentEvent, verifyPaymentEventSignature,
  normalizePaymentEventPayload, buildLedgerEntry, summarizeLedger,
} from '../packages/shared/payment-core/index.ts'

test('状态机 quoting/ready/creating/awaiting/paid/expired/unknown/error', () => {
  let s = 'idle'
  s = transition(s, 'open'); assert.equal(s, 'quoting')
  s = transition(s, 'quote_ok'); assert.equal(s, 'ready')
  s = transition(s, 'confirm'); assert.equal(s, 'creating')
  s = transition(s, 'confirm_ok'); assert.equal(s, 'awaiting_payment')
  s = transition(s, 'check'); assert.equal(s, 'checking')
  s = transition(s, 'unknown'); assert.equal(s, 'unknown')
  s = transition(s, 'check'); assert.equal(s, 'checking')
  s = transition(s, 'paid'); assert.equal(s, 'paid')
  assert.equal(transition('awaiting_payment', 'expired'), 'expired')
  assert.equal(transition('quoting', 'quote_fail'), 'error')
  assert.equal(transition('ready', 'close'), 'closed')
  // 非法转换不猜测成功
  assert.equal(transition('ready', 'paid'), 'ready')
})

test('查单节奏与未知状态', () => {
  assert.equal(nextPollDelayMs(0), 3000)
  assert.equal(nextPollDelayMs(119999), 3000)
  assert.equal(nextPollDelayMs(120000), 10000)
  assert.equal(normalizeOrderStatus('paid'), 'paid')
  assert.equal(normalizeOrderStatus('failed'), 'closed')
  assert.equal(normalizeOrderStatus('whatever'), 'unknown')
})

test('旧 checkout_kind/presentation 归一为契约值', () => {
  assert.equal(contractCheckoutKind('wechat', 'native_qr'), 'wechat_native')
  assert.equal(contractCheckoutKind('alipay', 'official_payment'), 'alipay_page')
  assert.equal(contractCheckoutKind('alipay', 'face_to_face'), 'alipay_face_to_face')
  assert.equal(contractCheckoutKind('mock', ''), 'mock')
  assert.equal(contractPresentation('qr'), 'qr_code')
  assert.equal(contractPresentation('redirect'), 'redirect')
})

test('intent 按 app 校验', () => {
  assert.equal(validateIntentForApp('official', { intent_type: 'paid_collection', collection_id: '1' }), null)
  assert.equal(validateIntentForApp('official', { intent_type: 'balance_topup', points: 100 }), 'INTENT_NOT_SUPPORTED')
  assert.equal(validateIntentForApp('official', { intent_type: 'paid_post', post_id: '' }), 'INTENT_INVALID')
})

test('模拟支付非生产开放、生产强制关（fail-closed）', () => {
  assert.equal(isProductionEnv('development'), false)
  assert.equal(isProductionEnv('test'), false)
  assert.equal(isProductionEnv('production'), true)
  assert.equal(isProductionEnv(undefined), true)
  assert.equal(isProductionEnv('staging'), true)
  assert.equal(mockChannelAvailable({ cashier_enabled: true, payment_mock_enabled: true, node_env: 'development' }), true)
  assert.equal(mockChannelAvailable({ cashier_enabled: true, payment_mock_enabled: true, node_env: 'production' }), false)
  assert.equal(mockChannelAvailable({ cashier_enabled: true, payment_mock_enabled: false, node_env: 'development' }), false)
  // 不要求 payment_enabled 打开
  const chans = evaluateChannels({
    cashier_enabled: true, payment_enabled: false, payment_mock_enabled: true, node_env: 'development',
    channels: [{
      channel: 'wechat', label: '微信支付', checkout_kind: 'wechat_native', checkout_label: '扫码付款',
      sort: 10, enabled: false, configured: false, supported: true,
    }],
  })
  assert.equal(chans.find((c) => c.channel === 'wechat').available, false)
  assert.match(chans.find((c) => c.channel === 'wechat').unavailable_reason, /尚未开通/)
  assert.equal(chans.find((c) => c.channel === 'mock').available, true)
  // 生产报价永不下发 mock
  const prod = evaluateChannels({
    cashier_enabled: true, payment_enabled: true, payment_mock_enabled: true, node_env: 'production', channels: [],
  })
  assert.equal(prod.some((c) => c.channel === 'mock'), false)
})

test('entry_token 派生：有效给来源，伪造/跨商品/过期给 unknown 且不阻断', () => {
  const base = {
    app_code: 'official', intent_type: 'paid_collection', subject_type: 'collection',
    subject_id: '7', user_id: 3,
    record: {
      app_code: 'official', entry_source: 'paid_wall_collection', intent_type: 'paid_collection',
      subject_type: 'collection', subject_id: '7', user_id: 3, guest_id: null,
      expires_at: new Date(Date.now() + 60000).toISOString(),
    },
  }
  assert.equal(deriveEntrySource(base).entry_source, 'paid_wall_collection')
  assert.equal(deriveEntrySource({ ...base, record: null }).entry_source, 'unknown')
  const forged = deriveEntrySource({ ...base, subject_id: '8' })
  assert.equal(forged.entry_source, 'unknown'); assert.equal(forged.audit, true)
  const crossUser = deriveEntrySource({ ...base, user_id: 9 })
  assert.equal(crossUser.entry_source, 'unknown'); assert.equal(crossUser.audit, true)
  const expired = deriveEntrySource({
    ...base, record: { ...base.record, expires_at: new Date(Date.now() - 1000).toISOString() },
  })
  assert.equal(expired.entry_source, 'unknown'); assert.equal(expired.audit, false)
})

test('事件签名与驼峰归一', () => {
  const ev = buildPaymentEvent({
    event_id: 'evt_1', event_type: 'payment.paid', app_code: 'official',
    biz_order_no: 'OF1', payment_no: 'PAYOF1', intent_type: 'paid_post',
    entry_source: 'unknown', channel: 'mock', checkout_kind: 'mock', presentation: 'mock',
    channel_trade_no: null, amount_fen: 9900, paid_amount_fen: 9900,
    paid_at: '2026-12-26T08:01:00.000Z', occurred_at: '2026-12-26T08:01:00.000Z',
  })
  assert.equal(ev.is_mock, true)
  const raw = JSON.stringify(ev)
  const ts = String(Math.floor(Date.now() / 1000))
  const sig = signPaymentEvent('secret', ts, raw)
  assert.equal(verifyPaymentEventSignature('secret', ts, raw, sig), true)
  assert.equal(verifyPaymentEventSignature('secret', ts, raw + 'x', sig), false)
  const legacy = normalizePaymentEventPayload({
    eventId: 'evt_2', type: 'payment.paid', appCode: 'official', bizOrderNo: 'OF2',
    paymentNo: 'PAYOF2', amountFen: 100, channel: 'wechat',
  })
  assert.equal(legacy.biz_order_no, 'OF2'); assert.equal(legacy.amount_fen, 100)
})

test('ledger 模拟不计收入', () => {
  const mk = (entry_type, channel, amount_fen) => buildLedgerEntry({
    ledger_entry_id: `LE${Math.random()}`, app_code: 'official', biz_order_no: 'OF1',
    payment_no: 'PAYOF1', refund_no: null, entry_type, amount_fen, channel,
    checkout_kind: channel === 'mock' ? 'mock' : 'wechat_native',
    presentation: channel === 'mock' ? 'mock' : 'qr_code', channel_trade_no: null,
    status_before: 'pending', status_after: 'paid', source: channel === 'mock' ? 'mock' : 'callback',
    occurred_at: new Date().toISOString(),
  })
  const s = summarizeLedger([mk('payment_paid', 'wechat', 19900), mk('payment_paid', 'mock', 19900), mk('payment_created', 'mock', 19900)])
  assert.equal(s.real_income_fen, 19900)
  assert.equal(s.mock_paid_fen, 19900)
  assert.equal(mk('payment_created', 'wechat', 19900).amount_fen, 0)
})

test('恢复存储只存定位信息、渠道记忆、redirect 白名单、错误解析', () => {
  const store = new Map()
  const storage = {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => store.set(k, v),
    removeItem: (k) => store.delete(k),
  }
  saveRecovery(storage, { biz_order_no: 'OF1', app_code: 'official', intent_type: 'paid_collection' })
  assert.equal(loadRecovery(storage).biz_order_no, 'OF1')
  assert.equal([...store.values()][0].includes('entry_token'), false)
  assert.equal(pickDefaultChannel(quoteFixtureOfficial.channels, 'mock'), 'mock')
  assert.equal(isAllowedRedirectUrl('https://openapi.alipay.com/gateway.do?x=1'), true)
  assert.equal(isAllowedRedirectUrl('https://evil.example.com/gateway.do'), false)
  assert.equal(parsePaymentError({ data: errorFixtures.channel_unavailable }).code, 'CHANNEL_UNAVAILABLE')
  assert.equal(confirmFixtureMock.pay_params.mock_confirm_token, 'mock_fixture_token')
  assert.equal(orderFixturePaid.fulfillment_status, 'fulfilled')
  // 夹具字段全下划线（无驼峰键）
  const keys = JSON.stringify(quoteFixtureOfficial)
  assert.equal(/"[a-z]+[A-Z]/.test(keys), false)
})
