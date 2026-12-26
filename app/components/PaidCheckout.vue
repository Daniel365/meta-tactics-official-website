<script setup lang="ts">
/**
 * 付费墙购买入口（P2 薄层）：档位卡展示商品与价格（后端报价为准），
 * 购买按钮只写业务动作、不展示金额，点击打开统一收银台（CashierHost）。
 * entry_token 由服务端随付费墙响应签发，前端原样持有、不自报 entry_source。
 */
import PayButton from '../../packages/shared/payment-ui/PayButton.vue'
import type { CashierIntent, CashierResult } from '../../packages/shared/payment-client/index.ts'

type CheckoutOption = {
  kind: 'collection' | 'post'
  id: number
  label: string
  price_fen: number
  entry_token?: string
}
const props = defineProps<{ options: CheckoutOption[] }>()
const emit = defineEmits<{ unlocked: [] }>()
const { track, flush } = useAnalytics()
const msg = ref('')

onMounted(() => {
  track({ event_type: 'paywall_view', entry_source: 'paid_wall' })
  flush()
})

function intentOf(o: CheckoutOption): CashierIntent {
  return o.kind === 'collection'
    ? { intent_type: 'paid_collection', collection_id: String(o.id), entry_token: o.entry_token }
    : { intent_type: 'paid_post', post_id: String(o.id), entry_token: o.entry_token }
}
function yuan(fen: number) {
  return `¥${(fen / 100).toFixed(fen % 100 === 0 ? 0 : 2)}`
}
function onResult(result: CashierResult) {
  if (result.status === 'paid') {
    msg.value = '支付成功，正在解锁…'
    emit('unlocked')
  } else if (result.status === 'unknown') {
    msg.value = '支付结果确认中，请勿重复支付；稍后可在我的账号查看订单。'
  } else if (result.status === 'expired') {
    msg.value = '订单已过期，未扣款，可重新购买。'
  }
}
</script>

<template>
  <div v-if="options.length" class="pd-checkout">
    <p class="pd-checkout__title">购买解锁</p>
    <div class="pd-checkout__opts">
      <div v-for="o in options" :key="`${o.kind}-${o.id}`" class="pd-checkout__opt">
        <div class="pd-checkout__meta">
          <span>{{ o.label }}</span>
          <strong>{{ yuan(o.price_fen) }}</strong>
        </div>
        <PayButton
          :intent="intentOf(o)"
          :label="o.kind === 'collection' ? '购买合集' : '购买单篇'"
          @result="onResult"
        />
      </div>
    </div>
    <p class="pd-checkout__hint">登录后购买，权益归账号所有；支付方式在收银台选择。</p>
    <p v-if="msg" class="pd-checkout__msg">{{ msg }}</p>
  </div>
</template>

<style scoped>
.pd-checkout {
  margin: 18px 0 6px; padding: 16px; text-align: left;
  border: 1px solid color-mix(in srgb, currentColor 18%, transparent);
  border-radius: 14px; background: color-mix(in srgb, currentColor 4%, transparent);
}
.pd-checkout__title { margin: 0 0 12px; font-size: 14px; font-weight: 600; }
.pd-checkout__opts { display: grid; gap: 10px; }
.pd-checkout__opt {
  display: flex; align-items: center; justify-content: space-between; gap: 14px;
  padding: 12px; border-radius: 12px;
  border: 1px solid color-mix(in srgb, currentColor 16%, transparent);
}
.pd-checkout__meta { display: grid; gap: 4px; font-size: 14px; }
.pd-checkout__meta strong { font-size: 17px; }
.pd-checkout__hint { margin: 12px 0 0; font-size: 12px; line-height: 1.6; opacity: .68; }
.pd-checkout__msg { margin: 10px 0 0; font-size: 13px; line-height: 1.6; }
@media (max-width: 560px) {
  .pd-checkout__opt { align-items: stretch; flex-direction: column; }
}
</style>
