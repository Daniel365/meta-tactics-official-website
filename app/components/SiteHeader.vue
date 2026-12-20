<script setup lang="ts">
const appConfig = useAppConfig()
const route = useRoute()
const brand = appConfig.brand
</script>

<template>
  <header class="nav">
    <div class="wrap nav__bar">
      <a class="skip-link" href="#top">跳到正文</a>
      <NuxtLink class="nav__logo" to="/" :aria-label="`${brand.community}书库首页`">
        <span class="mark mark--initial" aria-hidden="true">知</span>{{ brand.name }}
      </NuxtLink>
      <nav class="nav__links" aria-label="主导航">
        <a class="nav__link" href="/">书库</a>
        <a class="nav__link" href="/#books">全部手册</a>
        <a class="nav__link" href="/#about">关于{{ brand.community.slice(-2) }}</a>
      </nav>
      <div class="nav__actions">
        <a class="btn btn--primary" href="#contact-bottom">联系共创</a>
      </div>
      <button class="nav__toggle" type="button" aria-expanded="false" aria-label="打开菜单">
        <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><path d="M2 5h14M2 13h14" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>
      </button>
    </div>
  </header>
</template>
