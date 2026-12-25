<script setup lang="ts">
/** 课程章节 = 付费专题章节的别名，统一落到同一个 reader */
const route = useRoute()
await navigateTo(`/paid/${route.params.slug}/${route.params.chapter}`, { redirectCode: 302 })
</script>

<template>
  <div />
</template>
