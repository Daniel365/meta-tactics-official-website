<script setup lang="ts">
/**
 * 二维码渲染：编码器（~/utils/qrcode）产出模块矩阵，这里只画 SVG。
 *
 * 固定白底深色模块（含 4 格静区）——深色主题下反色二维码很多扫码器认不出，
 * 绑定 TOTP 这种一次性场景不值得为配色冒险。
 */
import { encodeQr } from '~/utils/qrcode'

const props = withDefaults(defineProps<{ value: string; size?: number }>(), { size: 188 })

const path = computed(() => {
  try {
    const m = encodeQr(props.value)
    const quiet = 4
    let d = ''
    m.forEach((row, y) => {
      row.forEach((cell, x) => {
        if (cell) d += `M${x + quiet} ${y + quiet}h1v1h-1z`
      })
    })
    return { d, viewBox: `0 0 ${m.length + quiet * 2} ${m.length + quiet * 2}` }
  } catch (e) {
    // 生产上也留一行：二维码生成失败时页面会回落到手动密钥，但得知道为什么
    console.warn('[QrCode] 编码失败:', (e as Error)?.message ?? e)
    return null
  }
})
</script>

<template>
  <svg
    v-if="path"
    :viewBox="path.viewBox"
    :width="size"
    :height="size"
    role="img"
    aria-label="TOTP 绑定二维码"
    class="qrcode"
    shape-rendering="crispEdges"
  >
    <rect width="100%" height="100%" fill="#fff" />
    <path :d="path.d" fill="#111" />
  </svg>
  <p v-else class="qrcode__fail">二维码生成失败，请改用下方手动密钥绑定。</p>
</template>

<style scoped>
.qrcode {
  border-radius: 10px;
  background: #fff;
  padding: 8px;
  box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.12);
}
.qrcode__fail {
  font-size: 13px;
  color: var(--adm-ink-muted2, #8e99a8);
}
</style>
