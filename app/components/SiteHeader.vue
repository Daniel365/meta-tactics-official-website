<script setup lang="ts">
const appConfig = useAppConfig()
const route = useRoute()
const brand = appConfig.brand
/* 章程 v5 P7：技术分享有内容才进导航，无内容隐藏（不许空白页上线） */
const { hasTech } = useHasTechContent()
</script>

<template>
  <header class="nav">
    <div class="wrap nav__bar">
      <a class="skip-link" href="#top">跳到正文</a>
      <NuxtLink class="nav__logo" to="/" :aria-label="`${brand.name} 个人主页`">
        <span class="mark mark--initial" aria-hidden="true">PJ</span>{{ brand.name }}
      </NuxtLink>
      <nav class="nav__links" aria-label="主导航">
        <a class="nav__link" href="/">主页</a>
        <a class="nav__link" href="/wiki">知识库</a>
        <a v-if="hasTech" class="nav__link" href="/tech">技术分享</a>
        <a class="nav__link" href="/paid">知识付费</a>
      </nav>
      <div class="nav__actions">
        <a class="btn btn--primary" href="/#contact">联系我</a>
      </div>
      <button class="nav__toggle" type="button" aria-expanded="false" aria-label="打开菜单">
        <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><path d="M2 5h14M2 13h14" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>
      </button>
    </div>
  </header>
</template>
