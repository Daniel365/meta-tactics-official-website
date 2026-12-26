<script setup lang="ts">
/** 登录即注册后不再有单独注册页：旧链接统一跳登录页（邮箱未注册自动建号）。 */
const route = useRoute()
const redirect = String(route.query.redirect || '/account')
await navigateTo(`/login?redirect=${encodeURIComponent(redirect)}`, { redirectCode: 302, replace: true })
</script>
<template><main /></template>
