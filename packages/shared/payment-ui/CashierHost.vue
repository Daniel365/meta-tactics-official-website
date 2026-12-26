<script setup lang="ts">
/**
 * CashierHost（@meta/payment-ui 薄组件）：全局单例、状态机、查单轮询、恢复。
 * 适配器只映射本项目 URL/登录态；状态机/轮询/弹窗只此一份（契约 §11.2）。
 * paid 只认后端查单 paid+fulfilled，不认跳转/「我已支付」/计时推断。
 */
import { onBeforeUnmount, onMounted, ref } from 'vue'
import {
  clearRecovery, loadRecovery, newIdempotencyKey, nextPollDelayMs, parsePaymentError,
  pickDefaultChannel, recalledChannel, rememberChannel, saveRecovery, transition,
  type AppCode, type CashierAdapter, type CashierIntent, type CashierResult,
  type CashierState, type Channel, type ConfirmResponse, type OrderResponse, type QuoteResponse,
} from '../payment-client/index.ts'
import CashierDialog from './CashierDialog.vue'
import { registerCashierHost } from './cashier-bus.ts'

const props = defineProps<{ adapter: CashierAdapter; app_code: AppCode }>()
const emit = defineEmits<{ paid: [CashierResult] }>()

const open = ref(false)
const state = ref<CashierState>('idle')
const quote = ref<QuoteResponse | null>(null)
const order = ref<ConfirmResponse | OrderResponse | null>(null)
const selected_channel = ref<Channel | null>(null)
const error_message = ref('')
const busy = ref(false)

let intent: CashierIntent | null = null
let resolve_open: ((r: CashierResult) => void) | null = null
let poll_timer: ReturnType<typeof setTimeout> | null = null
let confirm_started_at = 0
let check_failures = 0
let unregister: (() => void) | null = null

function result(status: CashierResult['status']): CashierResult {
  return {
    status,
    biz_order_no: order.value?.biz_order_no ?? quote.value?.pending_order?.biz_order_no ?? null,
    payment_no: order.value?.payment_no ?? null,
    intent_type: order.value?.intent_type ?? quote.value?.intent_type ?? intent?.intent_type ?? null,
    entry_source: order.value?.entry_source ?? quote.value?.entry_source ?? null,
    acquisition_source: (order.value as OrderResponse | null)?.acquisition_source ?? null,
    channel: order.value?.channel ?? selected_channel.value,
    amount_fen: order.value?.amount_fen ?? quote.value?.amount_fen ?? null,
  }
}
function settle(status: CashierResult['status']) {
  const r = result(status)
  resolve_open?.(r)
  resolve_open = null
  return r
}
function stopPolling() {
  if (poll_timer) { clearTimeout(poll_timer); poll_timer = null }
}
function schedulePoll() {
  stopPolling()
  poll_timer = setTimeout(() => { void checkOrder() }, nextPollDelayMs(Date.now() - confirm_started_at))
}

async function doQuote() {
  if (!intent) return
  state.value = transition(state.value === 'idle' || state.value === 'closed' ? 'idle' : state.value, 'open')
  if (state.value !== 'quoting') state.value = 'quoting'
  error_message.value = ''
  try {
    quote.value = await props.adapter.quote(intent, newIdempotencyKey('quote'))
    selected_channel.value = pickDefaultChannel(
      quote.value.channels,
      typeof localStorage !== 'undefined' ? recalledChannel(localStorage) : null,
    )
    state.value = transition(state.value, 'quote_ok')
  } catch (e: any) {
    const err = parsePaymentError(e)
    error_message.value = err.message
    state.value = transition(state.value, 'quote_fail')
  }
}

async function openCashier(next_intent: CashierIntent): Promise<CashierResult> {
  if (open.value) {
    // 重复唤起聚焦已有弹窗，不叠弹窗
    return new Promise((resolve) => {
      const prev = resolve_open
      resolve_open = (r) => { prev?.(r); resolve(r) }
    })
  }
  intent = next_intent
  quote.value = null
  order.value = null
  error_message.value = ''
  check_failures = 0
  const logged_in = await props.adapter.ensure_login(next_intent)
  if (!logged_in) return result('cancelled')
  open.value = true
  const promise = new Promise<CashierResult>((resolve) => { resolve_open = resolve })
  await doQuote()
  return promise
}

async function confirm() {
  if (!quote.value || !selected_channel.value || busy.value) return
  busy.value = true
  error_message.value = ''
  state.value = transition(state.value, 'confirm')
  try {
    const pending_no = quote.value.resume_order?.biz_order_no ?? quote.value.pending_order?.biz_order_no
    order.value = await props.adapter.confirm(pending_no
      ? { biz_order_no: pending_no, channel: selected_channel.value, idempotency_key: newIdempotencyKey('confirm') }
      : { quote_id: quote.value.quote_id, channel: selected_channel.value, idempotency_key: newIdempotencyKey('confirm') })
    confirm_started_at = Date.now()
    check_failures = 0
    state.value = transition(state.value, 'confirm_ok')
    try {
      saveRecovery(sessionStorage, {
        biz_order_no: order.value.biz_order_no, app_code: props.app_code,
        intent_type: order.value.intent_type,
      })
    } catch { /* ignore */ }
    if (order.value.status === 'paid') await checkOrder()
    else schedulePoll()
  } catch (e: any) {
    const err = parsePaymentError(e)
    error_message.value = err.message
    if (err.code === 'QUOTE_EXPIRED') {
      state.value = 'ready'
      await doQuote()
      error_message.value = '报价已过期，已重新报价，请再次确认。'
    } else {
      state.value = transition(state.value, 'confirm_fail')
    }
  } finally {
    busy.value = false
  }
}

async function checkOrder() {
  if (!order.value) return
  if (state.value === 'awaiting_payment' || state.value === 'unknown')
    state.value = transition(state.value, 'check')
  try {
    const fresh = await props.adapter.get_order(order.value.biz_order_no)
    order.value = fresh
    check_failures = 0
    if (fresh.status === 'paid' && fresh.fulfillment_status === 'fulfilled') {
      stopPolling()
      state.value = transition('checking', 'paid')
      try {
        rememberChannel(localStorage, fresh.channel)
        clearRecovery(sessionStorage)
      } catch { /* ignore */ }
      const r = settle('paid')
      emit('paid', r)
      await props.adapter.on_paid?.(r)
      return
    }
    if (fresh.status === 'paid') {
      // paid + processing/failed：不引导重复付款，继续查单/明示
      error_message.value = fresh.fulfillment_status === 'failed'
        ? '支付成功，开通异常，请稍后在订单页查看或联系站长；请勿重复支付。'
        : '支付成功，开通中…'
      state.value = 'checking'
      schedulePoll()
      return
    }
    if (fresh.status === 'expired' || fresh.status === 'closed') {
      stopPolling()
      state.value = transition('checking', 'expired')
      try { clearRecovery(sessionStorage) } catch { /* ignore */ }
      return
    }
    state.value = 'awaiting_payment'
    schedulePoll()
  } catch {
    check_failures += 1
    if (check_failures >= 3) state.value = transition('checking', 'unknown')
    else state.value = 'awaiting_payment'
    schedulePoll()
  }
}

async function mockConfirm() {
  if (!order.value || busy.value) return
  const token = (order.value as any).pay_params?.mock_confirm_token
  if (!token || !props.adapter.mock_confirm) {
    error_message.value = '模拟支付参数已失效，请重新下单。'
    return
  }
  busy.value = true
  try {
    order.value = await props.adapter.mock_confirm(
      order.value.biz_order_no, token, newIdempotencyKey('mock'),
    )
    await checkOrder()
  } catch (e: any) {
    error_message.value = parsePaymentError(e).message
  } finally {
    busy.value = false
  }
}

async function cancelOrder() {
  if (!order.value || busy.value) return
  busy.value = true
  try {
    const closed = await props.adapter.close_order(order.value.biz_order_no, newIdempotencyKey('close'))
    stopPolling()
    try { clearRecovery(sessionStorage) } catch { /* ignore */ }
    if (closed.status === 'paid') {
      await checkOrder()
      return
    }
    open.value = false
    state.value = 'closed'
    settle('cancelled')
  } catch (e: any) {
    const err = parsePaymentError(e)
    error_message.value = err.message
    if (err.code === 'ORDER_ALREADY_PAID') await checkOrder()
  } finally {
    busy.value = false
  }
}

function close() {
  // ready 关闭零残留；awaiting 关闭保留订单到超时（不调 close_order）
  stopPolling()
  open.value = false
  const was = state.value
  state.value = 'closed'
  settle(was === 'paid' ? 'paid' : was === 'expired' ? 'expired' : was === 'unknown' ? 'unknown' : 'cancelled')
}

function onVisibility() {
  if (document.visibilityState === 'visible' && open.value && order.value) void checkOrder()
  if (document.visibilityState === 'hidden') stopPolling()
}

function onOrderUpdated(e: Event) {
  const detail = (e as CustomEvent).detail
  if (open.value && order.value && detail?.biz_order_no === order.value.biz_order_no)
    void checkOrder()
}
onMounted(() => {
  unregister = registerCashierHost(openCashier)
  document.addEventListener('visibilitychange', onVisibility)
  window.addEventListener('meta:payment-order-updated', onOrderUpdated)
  // 深链 ?checkout=<biz_order_no>：校验登录与归属（后端）后唤起
  try {
    const deep = new URLSearchParams(window.location.search).get('checkout')
    if (deep) {
      void openCashier({ intent_type: 'resume_order', biz_order_no: deep })
      return
    }
    // 刷新恢复：只提示待支付（不强弹），用户点购买/继续支付时 resume
    const rec = loadRecovery(sessionStorage)
    if (rec && rec.app_code === props.app_code) {
      void props.adapter.get_order(rec.biz_order_no).then((o) => {
        if (o.status === 'paid' || o.status === 'closed' || o.status === 'expired')
          clearRecovery(sessionStorage)
      }).catch(() => clearRecovery(sessionStorage))
    }
  } catch { /* ignore */ }
})
onBeforeUnmount(() => {
  stopPolling()
  unregister?.()
  document.removeEventListener('visibilitychange', onVisibility)
  window.removeEventListener('meta:payment-order-updated', onOrderUpdated)
})
</script>

<template>
  <CashierDialog
    :open="open" :state="state" :quote="quote" :order="order"
    :selected_channel="selected_channel" :error_message="error_message" :busy="busy"
    @close="close" @confirm="confirm" @select_channel="(c) => (selected_channel = c)"
    @mock_confirm="mockConfirm" @refresh="checkOrder" @cancel_order="cancelOrder"
    @retry="doQuote"
  >
    <template #qr="{ value }">
      <slot name="qr" :value="value" />
    </template>
  </CashierDialog>
</template>
