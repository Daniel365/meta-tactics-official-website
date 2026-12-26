<script setup lang="ts">
/**
 * 官网收银台适配器（P2 薄层）：只映射 /api/paid/checkout 与登录态，
 * 状态机/轮询/弹窗在 packages/shared/payment-ui；支付成功后刷新业务数据。
 */
import { io, type Socket } from 'socket.io-client'
import CashierHost from '../../packages/shared/payment-ui/CashierHost.vue'
import { openCashier } from '../../packages/shared/payment-ui/cashier-bus.ts'
import {
  CONTRACT_VERSION,
  type CashierAdapter, type CashierIntent,
} from '../../packages/shared/payment-client/index.ts'

const route = useRoute()
const { isUser, refresh: refreshIdentity } = useIdentity()
const { openAuthDialog } = useAuthDialog()
const PENDING_INTENT_KEY = 'official_pending_checkout_intent'
let socket: Socket | null = null

function connectSocket() {
  if (socket) return
  // Socket 优先：收到订单变更只触发查单确认，轮询兜底在 CashierHost 内
  socket = io('/user', { path: '/socket.io', transports: ['polling', 'websocket'] })
  socket.on('payment.order_updated', (payload: any) => {
    window.dispatchEvent(new CustomEvent('meta:payment-order-updated', { detail: payload }))
  })
}

const adapter: CashierAdapter = {
  quote: (intent, idempotency_key) => $fetch('/api/paid/checkout/quote', {
    method: 'POST',
    body: { contract_version: CONTRACT_VERSION, intent, idempotency_key },
  }),
  confirm: (params) => $fetch('/api/paid/checkout/confirm', {
    method: 'POST',
    body: {
      contract_version: CONTRACT_VERSION, ...params,
      return_path: window.location.pathname,
    },
  }),
  get_order: (biz_order_no) => $fetch(
    `/api/paid/checkout/orders/${encodeURIComponent(biz_order_no)}`,
  ),
  close_order: (biz_order_no, idempotency_key) => $fetch(
    `/api/paid/checkout/orders/${encodeURIComponent(biz_order_no)}/close`,
    { method: 'POST', body: { contract_version: CONTRACT_VERSION, idempotency_key } },
  ),
  mock_confirm: (biz_order_no, mock_confirm_token, idempotency_key) => $fetch(
    `/api/paid/checkout/orders/${encodeURIComponent(biz_order_no)}/mock-confirm`,
    {
      method: 'POST',
      body: { contract_version: CONTRACT_VERSION, mock_confirm_token, idempotency_key },
    },
  ),
  ensure_login: async (_intent?: CashierIntent) => {
    await refreshIdentity()
    if (isUser.value) return true
    // 访客点购买唤起同一登录弹窗（登录即注册），成功后原地继续收银台，不跳页
    const ok = await openAuthDialog({ entry_source: 'cashier' })
    if (!ok) return false
    await refreshIdentity()
    if (isUser.value) connectSocket()
    return isUser.value
  },
  on_paid: async () => {
    await refreshNuxtData()
  },
}

onMounted(async () => {
  await refreshIdentity()
  if (isUser.value) {
    connectSocket()
    // 旧版跳登录页暂存的购买意图：登录回原入口自动打开收银台（兼容存量）
    try {
      const raw = sessionStorage.getItem(PENDING_INTENT_KEY)
      if (raw) {
        sessionStorage.removeItem(PENDING_INTENT_KEY)
        const saved = JSON.parse(raw)
        if (saved?.intent && saved.return_path === route.fullPath)
          void openCashier(saved.intent)
      }
    } catch { /* ignore */ }
  }
})
onBeforeUnmount(() => {
  socket?.removeAllListeners()
  socket?.close()
  socket = null
})
</script>

<template>
  <ClientOnly>
    <CashierHost :adapter="adapter" app_code="official">
      <template #qr="{ value }">
        <QrCode :value="value" :size="200" />
      </template>
    </CashierHost>
  </ClientOnly>
</template>
