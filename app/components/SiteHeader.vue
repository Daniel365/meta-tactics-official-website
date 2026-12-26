<script setup lang="ts">
/* 章程 v5 P7：技术分享有内容才进导航，无内容隐藏（不许空白页上线） */
const { hasTech } = useHasTechContent()
const { isUser, userLabel, refresh } = useIdentity()
onMounted(() => { refresh() })
</script>

<template>
  <header class="nav">
    <div class="wrap nav__bar">
      <a class="skip-link" href="#top">跳到正文</a>
      <NuxtLink class="nav__logo" to="/" aria-label="元弈主页">
        <span class="mark mark--brand" aria-hidden="true">元弈</span>
      </NuxtLink>
      <nav class="nav__links" aria-label="主导航">
        <a class="nav__link" href="/">主页</a>
        <a class="nav__link" href="/wiki">知识库</a>
        <a v-if="hasTech" class="nav__link" href="/tech">技术分享</a>
        <a class="nav__link" href="/paid">知识付费</a>
      </nav>
      <div class="nav__actions">
        <NuxtLink v-if="isUser" class="nav__link" to="/account">{{ userLabel }}</NuxtLink>
        <NuxtLink v-else class="nav__link" to="/login">登录</NuxtLink>
        <a class="btn btn--primary" href="/#contact">联系我</a>
      </div>
      <button class="nav__toggle" type="button" aria-expanded="false" aria-label="打开菜单">
        <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><path d="M2 5h14M2 13h14" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>
      </button>
    </div>
  </header>
</template>

<style scoped>
/* 商标字标：元弈（不再用 PJ / Daniel） */
.mark--brand {
  font: 700 21px/1 "Noto Serif SC", "Songti SC", serif;
  letter-spacing: .14em;
  color: inherit;
  white-space: nowrap;
}
</style>
