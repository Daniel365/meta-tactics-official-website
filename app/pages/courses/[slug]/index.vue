<script setup lang="ts">
/** 课程 = 付费专题的另一种呈现：同一份合集数据，走同一个 reader */
const route = useRoute()
await navigateTo(`/paid/${route.params.slug}${route.params.chapter ? `/${route.params.chapter}` : ''}`, { redirectCode: 301 })
</script>

<template>
  <div />
</template>
