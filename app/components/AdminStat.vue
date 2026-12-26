<script setup lang="ts">
/* 后台指标卡唯一形态：标签在上、数值居中、说明在下；图标走默认插槽。 */
defineProps<{
  label: string
  value: string | number
  hint?: string
}>()
</script>

<template>
  <div class="adm-stat">
    <p class="adm-stat__label">
      <span v-if="$slots.default" class="adm-stat__icon"><slot /></span>
      {{ label }}
    </p>
    <p class="adm-stat__value">{{ value }}</p>
    <p v-if="hint" class="adm-stat__hint">{{ hint }}</p>
  </div>
</template>

<style scoped>
.adm-stat { display: flex; flex-direction: column; gap: 6px; padding: 16px 18px; border: 1px solid var(--adm-line5); border-radius: 14px; background: var(--adm-surface); min-width: 0; }
.adm-stat__label { display: flex; align-items: center; gap: 7px; margin: 0; font-size: 12.5px; color: var(--adm-ink-dim3); }
.adm-stat__icon { display: inline-flex; color: var(--adm-accent); }
.adm-stat__icon :deep(svg) { width: 15px; height: 15px; }
.adm-stat__value { margin: 0; font: 600 26px/1.15 var(--font-display); letter-spacing: -.01em; color: var(--adm-ink); font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.adm-stat__hint { margin: 0; font-size: 12px; line-height: 1.55; color: var(--adm-ink-dim3); }
</style>
