<script setup lang="ts">
/** 顶栏用户状态入口：未登录点开登录弹窗；已登录显示账号并可退出。 */
withDefaults(defineProps<{ entry_source?: string }>(), { entry_source: 'site_header' })
const { isUser, userLabel, refresh, logout } = useIdentity()
const { openAuthDialog } = useAuthDialog()
const toast = useToast()
onMounted(() => { refresh() })
async function signOut() {
  await logout()
  await refreshNuxtData().catch(() => null)
  toast.success('已退出登录')
}
</script>

<template>
  <span class="auth-entry">
    <template v-if="isUser">
      <NuxtLink class="auth-entry__user" to="/account" :title="userLabel">{{ userLabel }}</NuxtLink>
      <button type="button" class="auth-entry__btn" @click="signOut">退出</button>
    </template>
    <button v-else type="button" class="auth-entry__btn" @click="openAuthDialog({ entry_source })">登录</button>
  </span>
</template>

<style scoped>
.auth-entry { display: inline-flex; align-items: center; gap: 12px; font-size: 14px; }
.auth-entry__user {
  color: inherit; text-decoration: none; max-width: 180px;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.auth-entry__btn {
  background: none; border: 0; padding: 0; cursor: pointer;
  font: inherit; color: inherit; opacity: 0.82;
}
.auth-entry__user:hover, .auth-entry__btn:hover { opacity: 1; text-decoration: underline; }
</style>
