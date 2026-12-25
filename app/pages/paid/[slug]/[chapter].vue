<script setup lang="ts">
/**
 * /paid/:slug/:chapterSlug —— 合集内直达某一章。
 * 阅读器本体在同目录 index.vue（它已按 route.params.chapter 选章），
 * 这里只补路由，否则目录/翻章生成的章节链接会 404。
 */
import PaidReader from './index.vue'
</script>

<template>
  <PaidReader />
</template>
