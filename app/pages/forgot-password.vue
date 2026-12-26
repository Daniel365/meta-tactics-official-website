<script setup lang="ts">
const route = useRoute()
const email = ref(String(route.query.email || '')); const token = ref(String(route.query.token || '')); const password = ref('')
const error = ref(''); const notice = ref(''); const busy = ref(false)
useSeo({ title: '找回密码', canonical_path: '/forgot-password', noindex: true })
async function submit() {
  busy.value = true; error.value = ''; notice.value = ''
  try {
    if (token.value) { await $fetch('/api/auth/password/reset', { method: 'POST', body: { email: email.value, token: token.value, password: password.value } }); notice.value = '密码已重置，请重新登录。' }
    else { await $fetch('/api/auth/password/forgot', { method: 'POST', body: { email: email.value } }); notice.value = '如果邮箱已注册，重置链接会发送到该邮箱。' }
  } catch (e: any) { error.value = e?.data?.message || '操作失败，请稍后再试' }
  finally { busy.value = false }
}
</script>
<template><main class="auth-page"><section class="auth-card">
<h1>找回密码</h1><p class="auth-sub">重置链接单次有效，重置后全部设备会话失效。</p>
<form class="auth-form" @submit.prevent="submit">
<label>邮箱 *<input v-model="email" type="email" required autocomplete="email"></label>
<label v-if="token">新密码 *<input v-model="password" type="password" required minlength="8" autocomplete="new-password"></label>
<p v-if="error" class="auth-error">{{ error }}</p><p v-if="notice" class="auth-ok">{{ notice }}</p>
<button class="auth-btn" :disabled="busy">{{ token ? '重置密码' : '发送重置链接' }}</button></form>
<div class="auth-links"><NuxtLink to="/login">回登录</NuxtLink></div>
</section></main></template>
<style scoped>
.auth-page{min-height:100vh;display:grid;place-items:center;padding:32px 16px;font-size:14px}
.auth-card{width:min(420px,100%);padding:28px;border:1px solid var(--border,#ddd);border-radius:20px;background:var(--card,rgba(255,255,255,.72));backdrop-filter:blur(18px)}
.auth-card h1{font-size:24px;margin:0 0 8px}.auth-sub{opacity:.72;line-height:1.7;margin:0 0 20px}
.auth-form{display:grid;gap:14px}.auth-form label{display:grid;gap:6px}
.auth-form input{height:42px;border:1px solid var(--border,#ddd);border-radius:12px;padding:0 12px;background:transparent;color:inherit;font-size:14px}
.auth-btn{height:44px;border:0;border-radius:12px;background:#0075ff;color:#fff;cursor:pointer;font-size:14px}
.auth-btn:disabled{opacity:.55;cursor:wait}.auth-links{display:flex;justify-content:space-between;gap:12px;margin-top:16px}
.auth-error{color:#c0392b;line-height:1.6}.auth-ok{color:#16803c;line-height:1.6}
.account-page{max-width:1080px;margin:0 auto;padding:40px 16px 80px;font-size:14px}
.account-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:16px}
.account-card{padding:20px;border:1px solid var(--border,#ddd);border-radius:18px;background:var(--card,rgba(255,255,255,.66));backdrop-filter:blur(16px)}
.account-card h2{font-size:17px;margin:0 0 12px}.account-card li{margin:8px 0;line-height:1.6}
.plain-page{max-width:820px;margin:0 auto;padding:56px 16px 90px;font-size:15px;line-height:1.9}
.plain-page h1{font-size:36px;line-height:1.25}
</style>
