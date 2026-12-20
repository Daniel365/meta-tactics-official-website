<script setup lang="ts">
// 联系方式组件：读取全局配置，任何文档页面复用；改联系方式只改 app.config.ts
withDefaults(defineProps<{ compact?: boolean; variant?: 'inline' | 'card' | 'footer' }>(), {
  compact: false,
  variant: 'card',
})
const contact = useAppConfig().contact
</script>

<template>
  <aside class="contact-card" :class="[`contact-card--${variant}`, { 'contact-card--compact': compact }]" aria-label="联系方式">
    <p class="t-label">{{ contact.note }}</p>
    <div class="contact-card__body">
      <div class="contact-card__person">
        <span class="contact-card__avatar" aria-hidden="true">{{ contact.owner.slice(0, 1) }}</span>
        <div>
          <strong>{{ contact.owner }}</strong>
          <span class="contact-card__wechat">微信号 {{ contact.wechat }}</span>
        </div>
      </div>
      <ul class="contact-card__slogans">
        <li v-for="slogan in contact.slogans" :key="slogan">{{ slogan }}</li>
      </ul>
    </div>
    <p v-if="!compact" class="contact-card__hint">在文档里看到联系方式？以这里的信息为准。</p>
  </aside>
</template>
