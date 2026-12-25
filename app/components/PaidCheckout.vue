<script setup lang="ts">
/**
 * 在线支付收银台（PAY4）：选商品档位 + 购买凭证邮箱 + 微信/支付宝建单。
 *
 * - 渠道可用性以 /api/paid/channels 为准：入口始终展示（选档位/填邮箱/选渠道），
 *   未开通时渠道与支付按钮禁用并明示，不假下单；已有凭证走下方手工通道。
 * - 金额只展示、后端核价：前端不传金额，建单后以订单快照金额为准。
 * - 按渠道 + 结算方式分发呈现：微信扫码展示二维码并轮询订单；支付宝官方支付跳转收银台、当面付展示二维码（新开页保留本页轮询，
 *   同页跳转回来也能凭 sessionStorage 恢复轮询）。
 * - 履约只认服务端订单 paid（验签回调/主动查单），paid 后自动登录凭证并通知父组件解锁。
 */
type CheckoutOption = {
  kind: 'collection' | 'post'
  id: number
  label: string
  priceFen: number
}
type ChannelState = {
  channel: string; name?: string; available: boolean
  checkout_kind?: string; checkout_label?: string
  presentation?: 'qr' | 'redirect' | null; presentation_label?: string | null
  checkout_supported?: boolean
}
type OrderResp = {
  bizOrderNo: string; status: string; amountFen: number; subject: string
  expiresAt: string | null; channelSyncError?: string | null
  payment?: { channel: string; checkout_kind?: string; checkout_label?: string; presentation?: 'qr' | 'redirect'; mode: 'qr' | 'redirect'; code_url?: string; redirect_url?: string } | null
}

const props = defineProps<{ options: CheckoutOption[] }>()
const emit = defineEmits<{ unlocked: [] }>()

/* SSR 就取渠道状态，付费墙首屏即有收银台入口，不等客户端挂载 */
const { data: channelsData } = await useFetch<{ channels: ChannelState[] }>('/api/paid/channels', {
  key: 'paid-channels',
  default: () => ({ channels: [] as ChannelState[] }),
})
const channels = computed<ChannelState[]>(() => channelsData.value?.channels ?? [])
const available = computed(() => channels.value.filter((c) => c.available))
/* 未开通也展示微信扫码/支付宝跳转两档（禁用），让入口形态完整、不误以为没有收银台 */
const displayChannels = computed<ChannelState[]>(() =>
  available.value.length
    ? available.value
    : [
        { channel: 'wechat', name: '微信支付', checkout_label: 'Native二维码', presentation: 'qr', presentation_label: '扫码付款', available: false },
        { channel: 'alipay', name: '支付宝', checkout_label: '官方支付', presentation: 'redirect', presentation_label: '跳转付款', available: false },
      ],
)
const channel = ref('wechat')
const selectedChannel = computed(() => displayChannels.value.find((c) => c.channel === channel.value))
const channelButtonLabel = (c: ChannelState) => {
  const name = c.name || (c.channel === 'wechat' ? '微信支付' : c.channel === 'alipay' ? '支付宝' : '在线支付')
  return c.checkout_label && !c.checkout_label.startsWith(name) ? `${name} · ${c.checkout_label}` : (c.checkout_label || name)
}
const optionIdx = ref(0)
const email = ref('')
const busy = ref(false)
const msg = ref('')
const order = ref<OrderResp | null>(null)
const codeUrl = ref('')
const redirectUrl = ref('')
const paid = ref(false)
let pollTimer: ReturnType<typeof setInterval> | null = null
let idempotencyKey = ''

const PENDING_KEY = 'paid-checkout-pending'

function yuan(fen: number) {
  return `¥${(fen / 100).toFixed(fen % 100 === 0 ? 0 : 2)}`
}
const selected = computed(() => props.options[optionIdx.value] ?? props.options[0])

onMounted(() => {
  const first = available.value[0]
  if (first) channel.value = first.channel
  // 支付宝同页跳转回来：恢复未完成订单的轮询
  try {
    const saved = sessionStorage.getItem(PENDING_KEY)
    if (saved) {
      const p = JSON.parse(saved) as { bizOrderNo: string; userKey: string }
      if (p.bizOrderNo && p.userKey) {
        email.value = p.userKey
        order.value = { bizOrderNo: p.bizOrderNo, status: 'pending', amountFen: 0, subject: '', expiresAt: null }
        msg.value = '正在确认支付结果…'
        startPolling()
        void pollOnce()
      }
    }
  } catch { /* sessionStorage 不可用时忽略 */ }
})
onBeforeUnmount(stopPolling)

function stopPolling() {
  if (pollTimer) { clearInterval(pollTimer); pollTimer = null }
}
function startPolling() {
  stopPolling()
  pollTimer = setInterval(() => { void pollOnce() }, 3000)
}

async function onPaid() {
  stopPolling()
  paid.value = true
  try { sessionStorage.removeItem(PENDING_KEY) } catch { /* ignore */ }
  msg.value = '支付成功，正在解锁…'
  // 订单轮询已发买家 cookie；再走一次凭证登录兜底（cookie 被拦时也能解锁）
  try {
    await $fetch('/api/paid/login', { method: 'POST', body: { userKey: email.value.trim() } })
  } catch { /* 已有 cookie 时忽略，父组件刷新会验证 */ }
  emit('unlocked')
}

async function pollOnce() {
  if (!order.value || paid.value) return
  try {
    const r = await $fetch<OrderResp>(
      `/api/paid/orders/${encodeURIComponent(order.value.bizOrderNo)}`,
      { query: { userKey: email.value.trim() } },
    )
    order.value = { ...order.value, ...r }
    if (r.status === 'paid') { await onPaid(); return }
    if (r.status === 'closed' || r.status === 'failed') {
      stopPolling()
      try { sessionStorage.removeItem(PENDING_KEY) } catch { /* ignore */ }
      msg.value = '订单已失效，请重新下单。'
      order.value = null; codeUrl.value = ''; redirectUrl.value = ''; idempotencyKey = ''
      return
    }
    if (r.expiresAt && Date.now() > new Date(r.expiresAt).getTime()) {
      stopPolling()
      msg.value = '订单已过期，如已付款请稍等片刻刷新；未付款请重新下单。'
      return
    }
    msg.value = r.channelSyncError
      ? `等待支付确认（查单暂未通：${r.channelSyncError}）…`
      : '等待支付确认，付款后将自动解锁…'
  } catch (e: any) {
    // 网络抖动不停止轮询，只明示
    msg.value = `查询订单状态失败，正在重试：${e?.data?.message || '网络异常'}`
  }
}

async function submit() {
  const userKey = email.value.trim()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(userKey)) {
    msg.value = '请填写购买凭证邮箱（支付后凭它解锁）'
    return
  }
  if (!selected.value) return
  busy.value = true; msg.value = ''
  if (!idempotencyKey)
    idempotencyKey = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`
  try {
    const r = await $fetch<OrderResp>('/api/paid/orders', {
      method: 'POST',
      body: {
        userKey,
        channel: channel.value,
        collectionId: selected.value.kind === 'collection' ? selected.value.id : undefined,
        postId: selected.value.kind === 'post' ? selected.value.id : undefined,
        idempotencyKey,
        returnPath: window.location.pathname,
      },
    })
    order.value = r
    if (r.status === 'paid') { await onPaid(); return }
    codeUrl.value = r.payment?.code_url ?? ''
    redirectUrl.value = r.payment?.redirect_url ?? ''
    if (!codeUrl.value && !redirectUrl.value) {
      msg.value = '订单已创建但未拿到支付参数，请稍后重试或联系站长。'
      return
    }
    try {
      sessionStorage.setItem(PENDING_KEY, JSON.stringify({ bizOrderNo: r.bizOrderNo, userKey }))
    } catch { /* ignore */ }
    // 呈现由后端按渠道 + 结算方式分发：扫码出二维码，跳转给付款链接
    msg.value = (r.payment?.presentation ?? r.payment?.mode) === 'qr'
      ? '请扫码付款，付款后将自动解锁…'
      : '点击下方按钮前往付款，付款后将自动解锁…'
    startPolling()
  } catch (e: any) {
    msg.value = e?.data?.message || '下单失败，请稍后重试'
    // 下单失败的幂等键已对应 failed 单，重试必须换新键
    idempotencyKey = ''
    order.value = null; codeUrl.value = ''; redirectUrl.value = ''
  } finally {
    busy.value = false
  }
}

function resetOrder() {
  stopPolling()
  order.value = null; codeUrl.value = ''; redirectUrl.value = ''
  idempotencyKey = ''; msg.value = ''
  try { sessionStorage.removeItem(PENDING_KEY) } catch { /* ignore */ }
}
</script>

<template>
  <div v-if="options.length" class="pd-checkout">
    <p class="pd-checkout__title">在线支付</p>
    <p v-if="!available.length && !order" class="pd-checkout__closed">在线支付渠道尚未开通，暂时不能在这里付款；已有购买凭证可在下方直接输入解锁，开通后这里可直接微信 / 支付宝付款。</p>

    <div v-if="options.length > 1 && !order" class="pd-checkout__opts" role="radiogroup" aria-label="购买档位">
      <button
        v-for="(o, i) in options"
        :key="`${o.kind}-${o.id}`"
        type="button"
        class="pd-checkout__opt"
        :class="{ 'is-on': optionIdx === i }"
        role="radio"
        :aria-checked="optionIdx === i"
        @click="optionIdx = i"
      >
        <span>{{ o.label }}</span>
        <strong>{{ yuan(o.priceFen) }}</strong>
      </button>
    </div>

    <template v-if="!order">
      <label class="pd-checkout__label" for="checkout-email">购买凭证邮箱</label>
      <input
        id="checkout-email"
        v-model="email"
        class="pd-checkout__input"
        type="email"
        autocomplete="email"
        placeholder="支付后凭这个邮箱解锁"
        :disabled="busy"
      />
      <div class="pd-checkout__channels" role="radiogroup" aria-label="支付方式">
        <button
          v-for="c in displayChannels"
          :key="c.channel"
          type="button"
          class="pd-checkout__channel"
          :class="[`is-${c.channel}`, { 'is-on': channel === c.channel }]"
          role="radio"
          :aria-checked="channel === c.channel"
          :disabled="busy || c.available === false"
          @click="channel = c.channel"
        >
          {{ channelButtonLabel(c) }}
        </button>
      </div>
      <button type="button" class="pd-checkout__pay" :disabled="busy || available.length === 0" @click="submit">
        {{ available.length === 0 ? '在线支付尚未开通' : busy ? '下单中…' : `支付 ${selected ? yuan(selected.priceFen) : ''}` }}
      </button>
    </template>

    <template v-else>
      <p class="pd-checkout__order">
        订单 {{ order.bizOrderNo }}<template v-if="order.amountFen"> · {{ yuan(order.amountFen) }}</template>
      </p>
      <div v-if="codeUrl && !paid" class="pd-checkout__qr">
        <QrCode :value="codeUrl" :size="200" />
        <p>{{ selectedChannel?.channel === 'wechat' ? '打开微信扫一扫付款' : '扫码付款' }}</p>
      </div>
      <a
        v-if="redirectUrl && !paid"
        class="pd-checkout__pay pd-checkout__pay--link"
        :href="redirectUrl"
        target="_blank"
        rel="noopener"
      >前往{{ selectedChannel?.name || '支付渠道' }}付款</a>
      <div v-if="!paid" class="pd-checkout__actions">
        <button type="button" class="pd-checkout__ghost" @click="pollOnce">我已支付，刷新状态</button>
        <button type="button" class="pd-checkout__ghost" @click="resetOrder">重新下单</button>
      </div>
    </template>

    <p v-if="msg" class="pd-checkout__msg" :class="{ 'is-ok': paid }">{{ msg }}</p>
  </div>
</template>

<style scoped>
.pd-checkout {
  margin: 18px 0 6px;
  padding: 16px;
  border: 1px solid color-mix(in srgb, currentColor 18%, transparent);
  border-radius: 14px;
  background: color-mix(in srgb, currentColor 4%, transparent);
  text-align: left;
}
.pd-checkout__title { margin: 0 0 12px; font-size: 14px; font-weight: 600; }
.pd-checkout__closed { margin: 0 0 12px; font-size: 13px; line-height: 1.6; opacity: 0.75; }
.pd-checkout__channel:disabled { opacity: 0.45; cursor: not-allowed; }
.pd-checkout__opts { display: grid; gap: 8px; margin-bottom: 12px; }
.pd-checkout__opt {
  display: flex; justify-content: space-between; align-items: center;
  padding: 10px 12px; border-radius: 10px; cursor: pointer;
  border: 1px solid color-mix(in srgb, currentColor 20%, transparent);
  background: transparent; color: inherit; font-size: 14px;
}
.pd-checkout__opt.is-on { border-color: #1677ff; box-shadow: 0 0 0 1px #1677ff inset; }
.pd-checkout__label { display: block; margin-bottom: 6px; font-size: 13px; opacity: 0.75; }
.pd-checkout__input {
  width: 100%; box-sizing: border-box; padding: 10px 12px; border-radius: 10px;
  border: 1px solid color-mix(in srgb, currentColor 22%, transparent);
  background: transparent; color: inherit; font-size: 14px;
}
.pd-checkout__channels { display: flex; gap: 8px; margin: 12px 0; }
.pd-checkout__channel {
  flex: 1; padding: 10px 12px; border-radius: 10px; cursor: pointer; font-size: 14px;
  border: 1px solid color-mix(in srgb, currentColor 20%, transparent);
  background: transparent; color: inherit;
}
.pd-checkout__channel.is-wechat.is-on { border-color: #07c160; box-shadow: 0 0 0 1px #07c160 inset; }
.pd-checkout__channel.is-alipay.is-on { border-color: #1677ff; box-shadow: 0 0 0 1px #1677ff inset; }
.pd-checkout__pay {
  width: 100%; padding: 12px; border: 0; border-radius: 10px; cursor: pointer;
  background: #1677ff; color: #fff; font-size: 15px; font-weight: 600;
}
.pd-checkout__pay:disabled { opacity: 0.6; cursor: wait; }
.pd-checkout__pay--link { display: block; box-sizing: border-box; text-align: center; text-decoration: none; }
.pd-checkout__order { margin: 0 0 12px; font-size: 13px; opacity: 0.75; word-break: break-all; }
.pd-checkout__qr { display: grid; justify-items: center; gap: 8px; margin-bottom: 12px; font-size: 13px; }
.pd-checkout__qr p { margin: 0; opacity: 0.75; }
.pd-checkout__actions { display: flex; gap: 8px; margin-top: 12px; }
.pd-checkout__ghost {
  flex: 1; padding: 9px 10px; border-radius: 10px; cursor: pointer; font-size: 13px;
  border: 1px solid color-mix(in srgb, currentColor 20%, transparent);
  background: transparent; color: inherit;
}
.pd-checkout__msg { margin: 12px 0 0; font-size: 13px; line-height: 1.6; }
.pd-checkout__msg.is-ok { color: #07c160; }
</style>
