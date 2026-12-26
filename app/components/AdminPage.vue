<script setup lang="ts">
/* 后台页面唯一外壳：新后台页禁止再自创页头/间距/标题字号，统一走这里。
 * 视觉口径对齐内容来源页（trends.vue）：mono 小标签 + display 28 标题 + 13px 说明。 */
defineProps<{
  eyebrow: string
  title: string
  lead?: string
}>()
</script>

<template>
  <div class="adm-page">
    <header class="adm-page__head">
      <div class="adm-page__heading">
        <p class="adm-page__eyebrow">{{ eyebrow }}</p>
        <h1 class="adm-page__title">{{ title }}</h1>
        <p v-if="lead" class="adm-page__lead">{{ lead }}</p>
      </div>
      <div v-if="$slots.actions" class="adm-page__actions">
        <slot name="actions" />
      </div>
    </header>
    <slot />
  </div>
</template>

<style scoped>
.adm-page { display: flex; flex-direction: column; gap: 18px; min-width: 0; font-size: 14px; color: var(--adm-ink); }
.adm-page__head { display: flex; align-items: flex-end; justify-content: space-between; gap: 20px 28px; flex-wrap: wrap; }
.adm-page__heading { min-width: 0; }
.adm-page__eyebrow { margin: 0 0 8px; font: 500 10px/1 var(--font-mono); letter-spacing: 2px; color: var(--adm-accent); text-transform: uppercase; }
.adm-page__title { margin: 0; font: 600 28px/1.15 var(--font-display); letter-spacing: -.02em; color: var(--adm-ink); }
.adm-page__lead { margin: 8px 0 0; max-width: 68ch; font-size: 13px; line-height: 1.65; color: var(--adm-ink-dim3); }
.adm-page__actions { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
@media (max-width: 640px) {
  .adm-page__title { font-size: 24px; }
  .adm-page__actions { width: 100%; }
}
</style>
