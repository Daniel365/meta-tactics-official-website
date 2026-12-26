<script setup lang="ts">
/**
 * CashierDialog（@meta/payment-ui 薄组件，契约 §12）
 * 桌面 420px 弹窗 / 移动底部抽屉；单滚动、页脚固定、标题「收银台」+商品名。
 * 只按后端 presentation 分发（qr_code/redirect/mock），不写渠道 if-else 定价逻辑；
 * 确认键统一「确认支付」不带金额；渠道点卡即选、未开通禁用明示、不假下单。
 * 二维码渲染由宿主通过 #qr 插槽注入（各项目已有 QrCode 组件）。
 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import {
  formatYuan, isAllowedRedirectUrl,
  type CashierState, type Channel, type ConfirmResponse, type OrderResponse, type QuoteResponse,
} from '../payment-client/index.ts'

const props = defineProps<{
  open: boolean
  state: CashierState
  quote: QuoteResponse | null
  order: ConfirmResponse | OrderResponse | null
  selected_channel: Channel | null
  error_message: string
  busy: boolean
}>()
const emit = defineEmits<{
  close: []
  confirm: []
  select_channel: [Channel]
  mock_confirm: []
  refresh: []
  cancel_order: []
  retry: []
}>()

const dialog_el = ref<HTMLElement | null>(null)
const amount_fen = computed(() => props.order?.amount_fen ?? props.quote?.amount_fen ?? null)
const subject = computed(() => props.order?.subject ?? props.quote?.subject ?? '')
const pay_params = computed<any>(() => (props.order as any)?.pay_params ?? null)
const code_url = computed(() => pay_params.value?.code_url ?? '')
const redirect_url = computed(() => pay_params.value?.redirect_url ?? '')
const redirect_ok = computed(() => redirect_url.value && isAllowedRedirectUrl(redirect_url.value))
const is_mock = computed(() => props.order?.channel === 'mock' || props.selected_channel === 'mock')
const awaiting = computed(() => ['awaiting_payment', 'checking', 'unknown'].includes(props.state))

function onKey(e: KeyboardEvent) {
  if (!props.open) return
  if (e.key === 'Escape') emit('close')
  if (e.key === 'Enter' && props.state === 'ready' && !props.busy) emit('confirm')
}
onMounted(() => {
  window.addEventListener('keydown', onKey)
  dialog_el.value?.focus()
})
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))
</script>

<template>
  <div v-if="open" class="meta-cashier-mask" @click.self="emit('close')">
    <div
      ref="dialog_el" class="meta-cashier" role="dialog" aria-modal="true"
      aria-label="收银台" tabindex="-1"
    >
      <header class="meta-cashier__head">
        <div>
          <p class="meta-cashier__title">收银台</p>
          <p v-if="subject" class="meta-cashier__subject">{{ subject }}</p>
        </div>
        <button type="button" class="meta-cashier__x" aria-label="关闭" @click="emit('close')">×</button>
      </header>

      <div class="meta-cashier__body">
        <p v-if="amount_fen !== null" class="meta-cashier__amount">{{ formatYuan(amount_fen) }}</p>
        <p v-if="is_mock && state !== 'paid'" class="meta-cashier__mock">模拟支付 · 不产生真实扣款</p>

        <p v-if="state === 'quoting'" class="meta-cashier__msg">正在报价…</p>

        <template v-else-if="quote?.already_owned">
          <p class="meta-cashier__msg is-ok">已拥有该权益，无需重复购买。</p>
        </template>

        <template v-else-if="state === 'ready' && quote">
          <p v-if="quote.pending_order" class="meta-cashier__msg">
            已有待支付订单，确认后将继续支付该订单，不重复建单。
          </p>
          <div class="meta-cashier__channels" role="radiogroup" aria-label="支付方式">
            <button
              v-for="c in quote.channels" :key="c.channel" type="button"
              class="meta-cashier__channel" :class="{ 'is-on': selected_channel === c.channel }"
              role="radio" :aria-checked="selected_channel === c.channel"
              :disabled="busy || !c.available"
              @click="emit('select_channel', c.channel)"
            >
              <span>{{ c.label }} · {{ c.checkout_label }}</span>
              <small v-if="!c.available && c.unavailable_reason">{{ c.unavailable_reason }}</small>
            </button>
          </div>
          <p v-if="!quote.channels.some((c) => c.available)" class="meta-cashier__msg">
            支付尚未开通，暂时不能付款。
          </p>
        </template>

        <template v-else-if="awaiting && order">
          <p class="meta-cashier__order">订单 {{ order.biz_order_no }}</p>
          <div v-if="order.presentation === 'qr_code' && code_url" class="meta-cashier__qr">
            <slot name="qr" :value="code_url" />
            <p>扫码付款，付款后将自动开通</p>
          </div>
          <template v-else-if="order.presentation === 'redirect'">
            <a
              v-if="redirect_ok" class="meta-cashier__primary" :href="redirect_url"
              target="_blank" rel="noopener"
            >前往付款</a>
            <p v-else class="meta-cashier__msg is-err">支付跳转地址校验失败，请勿继续付款，稍后重试。</p>
          </template>
          <template v-else-if="order.presentation === 'mock'">
            <p class="meta-cashier__msg">这是模拟订单，确认后将直接开通权益（非生产验收）。</p>
          </template>
          <p v-if="state === 'unknown'" class="meta-cashier__msg is-err">
            支付结果确认中，请勿重复支付；可刷新状态或稍后在订单页查看。
          </p>
          <p v-else class="meta-cashier__msg">等待支付确认，付款后将自动开通…</p>
        </template>

        <p v-else-if="state === 'paid'" class="meta-cashier__msg is-ok">支付成功，权益已开通。</p>
        <p v-else-if="state === 'expired'" class="meta-cashier__msg">订单已过期，未扣款，可重新下单。</p>
        <p v-else-if="state === 'error'" class="meta-cashier__msg is-err">{{ error_message || '支付失败，请稍后重试。' }}</p>
        <p v-if="error_message && state !== 'error'" class="meta-cashier__msg is-err">{{ error_message }}</p>
      </div>

      <footer class="meta-cashier__foot">
        <template v-if="state === 'ready' && quote && !quote.already_owned">
          <button type="button" class="meta-cashier__ghost" :disabled="busy" @click="emit('close')">取消</button>
          <button
            type="button" class="meta-cashier__primary" :disabled="busy || !selected_channel"
            @click="emit('confirm')"
          >{{ busy ? '处理中…' : '确认支付' }}</button>
        </template>
        <template v-else-if="awaiting && order">
          <button type="button" class="meta-cashier__ghost" :disabled="busy" @click="emit('cancel_order')">取消订单</button>
          <button
            v-if="order.presentation === 'mock'" type="button" class="meta-cashier__primary"
            :disabled="busy" @click="emit('mock_confirm')"
          >{{ busy ? '处理中…' : '确认模拟支付' }}</button>
          <button v-else type="button" class="meta-cashier__primary" :disabled="busy" @click="emit('refresh')">
            我已支付，刷新状态
          </button>
        </template>
        <template v-else-if="state === 'expired' || state === 'error'">
          <button type="button" class="meta-cashier__ghost" @click="emit('close')">关闭</button>
          <button type="button" class="meta-cashier__primary" :disabled="busy" @click="emit('retry')">重新下单</button>
        </template>
        <button v-else type="button" class="meta-cashier__primary" @click="emit('close')">
          {{ state === 'paid' || quote?.already_owned ? '完成' : '关闭' }}
        </button>
      </footer>
    </div>
  </div>
</template>

<style scoped>
.meta-cashier-mask {
  position: fixed; inset: 0; z-index: 900; display: grid; place-items: center;
  padding: 16px; background: rgba(10, 12, 16, .48); backdrop-filter: blur(6px);
}
.meta-cashier {
  width: min(420px, 100%); max-height: min(92vh, 760px); display: flex; flex-direction: column;
  border-radius: 18px; border: 1px solid color-mix(in srgb, currentColor 16%, transparent);
  background: var(--card, #fff); color: var(--foreground, inherit);
  box-shadow: 0 24px 64px rgba(0, 0, 0, .28); font-size: 14px; outline: none;
}
@media (prefers-color-scheme: dark) { .meta-cashier { background: var(--card, #171a21); } }
@media (max-width: 560px) {
  .meta-cashier-mask { place-items: end center; padding: 0; }
  .meta-cashier { width: 100%; border-radius: 18px 18px 0 0; }
}
@media (prefers-reduced-motion: reduce) { .meta-cashier { transition: none; } }
.meta-cashier__head {
  display: flex; justify-content: space-between; align-items: flex-start; gap: 12px;
  padding: 16px 18px 10px;
}
.meta-cashier__title { margin: 0; font-size: 16px; font-weight: 700; }
.meta-cashier__subject { margin: 4px 0 0; opacity: .72; line-height: 1.5; }
.meta-cashier__x {
  border: 0; background: transparent; color: inherit; font-size: 22px; line-height: 1;
  cursor: pointer; padding: 2px 6px;
}
.meta-cashier__body { overflow-y: auto; padding: 4px 18px 14px; }
.meta-cashier__amount { margin: 6px 0 12px; font-size: 28px; font-weight: 750; }
.meta-cashier__mock {
  display: inline-block; margin: 0 0 12px; padding: 3px 9px; border-radius: 999px;
  background: rgba(245, 158, 11, .16); color: #b45309; font-size: 12px; font-weight: 650;
}
.meta-cashier__channels { display: grid; gap: 8px; }
.meta-cashier__channel {
  display: grid; gap: 3px; text-align: left; padding: 12px; border-radius: 12px; cursor: pointer;
  border: 1px solid color-mix(in srgb, currentColor 20%, transparent);
  background: transparent; color: inherit; font-size: 14px;
}
.meta-cashier__channel small { opacity: .68; font-size: 12px; }
.meta-cashier__channel.is-on { border-color: #0075ff; box-shadow: 0 0 0 1px #0075ff inset; }
.meta-cashier__channel:disabled { opacity: .48; cursor: not-allowed; }
.meta-cashier__msg { margin: 10px 0; line-height: 1.65; opacity: .86; }
.meta-cashier__msg.is-ok { color: #16803c; opacity: 1; }
.meta-cashier__msg.is-err { color: #c0392b; opacity: 1; }
.meta-cashier__order { margin: 0 0 12px; font-size: 12px; opacity: .66; word-break: break-all; }
.meta-cashier__qr { display: grid; justify-items: center; gap: 8px; margin: 8px 0; }
.meta-cashier__qr p { margin: 0; opacity: .72; }
.meta-cashier__foot {
  display: flex; gap: 10px; padding: 12px 18px 18px;
  border-top: 1px solid color-mix(in srgb, currentColor 12%, transparent);
}
.meta-cashier__primary, .meta-cashier__ghost {
  flex: 1; min-height: 44px; padding: 0 14px; border-radius: 11px; cursor: pointer;
  font-size: 14px; font-weight: 650; text-align: center; text-decoration: none;
  display: grid; place-items: center; box-sizing: border-box;
}
.meta-cashier__primary { border: 0; background: #0075ff; color: #fff; }
.meta-cashier__ghost {
  border: 1px solid color-mix(in srgb, currentColor 22%, transparent);
  background: transparent; color: inherit;
}
.meta-cashier__primary:disabled, .meta-cashier__ghost:disabled { opacity: .55; cursor: not-allowed; }
</style>
