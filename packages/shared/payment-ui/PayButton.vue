<script setup lang="ts">
/**
 * PayButton（@meta/payment-ui 薄组件）：只写业务动作，不展示金额/积分（契约 §1.3）。
 * 只传 intent_type + entry_token + 商品标识给 CashierHost。
 */
import { ref } from 'vue'
import type { CashierIntent, CashierResult } from '../payment-client/index.ts'
import { openCashier } from './cashier-bus.ts'

const props = withDefaults(defineProps<{
  intent: CashierIntent
  label?: string
  disabled?: boolean
}>(), { label: '立即购买', disabled: false })
const emit = defineEmits<{ result: [CashierResult] }>()
const busy = ref(false)

async function onClick() {
  if (busy.value || props.disabled) return
  busy.value = true
  try {
    const result = await openCashier(props.intent)
    emit('result', result)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <button type="button" class="meta-pay-button" :disabled="disabled || busy" @click="onClick">
    {{ busy ? '打开中…' : label }}
  </button>
</template>

<style scoped>
.meta-pay-button {
  min-height: 42px; padding: 0 18px; border: 0; border-radius: 10px; cursor: pointer;
  background: #0075ff; color: #fff; font-size: 14px; font-weight: 600;
}
.meta-pay-button:disabled { opacity: .55; cursor: not-allowed; }
</style>
