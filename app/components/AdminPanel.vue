<script setup lang="ts">
/* 后台内容面板唯一形态：表面/描边/圆角/内边距只认 --adm-* 令牌，亮暗两套自动跟随。
 * flush=true 时内容贴边（表格），标题区仍保留内边距。 */
withDefaults(defineProps<{
  title?: string
  description?: string
  flush?: boolean
}>(), { flush: false })
</script>

<template>
  <section class="adm-panel" :class="{ 'is-flush': flush }">
    <header v-if="title || description || $slots.actions" class="adm-panel__head">
      <div class="adm-panel__heading">
        <h2 v-if="title" class="adm-panel__title">{{ title }}</h2>
        <p v-if="description" class="adm-panel__desc">{{ description }}</p>
      </div>
      <div v-if="$slots.actions" class="adm-panel__actions"><slot name="actions" /></div>
    </header>
    <div class="adm-panel__body"><slot /></div>
  </section>
</template>

<style scoped>
.adm-panel { border: 1px solid var(--adm-line5); border-radius: 14px; background: var(--adm-surface); overflow: hidden; min-width: 0; }
.adm-panel__head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px 20px; flex-wrap: wrap; padding: 18px 20px 0; }
.adm-panel__heading { min-width: 0; }
.adm-panel__title { margin: 0; font: 600 16px/1.35 var(--font-display); color: var(--adm-ink); }
.adm-panel__desc { margin: 5px 0 0; max-width: 72ch; font-size: 12.5px; line-height: 1.6; color: var(--adm-ink-dim3); }
.adm-panel__actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.adm-panel__body { padding: 16px 20px 20px; }
.adm-panel.is-flush .adm-panel__head { padding-bottom: 14px; }
.adm-panel.is-flush .adm-panel__body { padding: 0; overflow-x: auto; }
@media (max-width: 640px) {
  .adm-panel__head { padding: 16px 16px 0; }
  .adm-panel__body { padding: 14px 16px 16px; }
  .adm-panel.is-flush .adm-panel__body { padding: 0; }
}
</style>
