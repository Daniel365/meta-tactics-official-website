<script setup lang="ts">
const route = useRoute()
const redirect = computed(() => String(route.query.redirect || '/account'))
const email = ref(String(route.query.email || ''))
const password = ref('')
const code = ref('')
const mode = ref<'password' | 'code'>('password')
const error = ref('')
const notice = ref('')
const busy = ref(false)
const { refresh } = useIdentity()
const { track, flush } = useAnalytics()
useSeo({ title: '登录', description: '登录元弈官网，查看已购内容、收藏与阅读进度。', canonical_path: '/login', noindex: true })
onMounted(async () => {
  track({ event_type: 'auth_start', entry_source: String(route.query.entry_source || 'login_page') })
  const verifyToken = String(route.query.verify_token || '')
  if (verifyToken && email.value) {
    try {
      await $fetch('/api/auth/email/verify', { method: 'POST', body: { email: email.value, token: verifyToken } })
      notice.value = '邮箱已验证，可以登录了。'
    } catch (e: any) { error.value = e?.data?.message || '验证链接无效或已过期' }
  }
})
async function submit() {
  busy.value = true; error.value = ''
  try {
    if (mode.value === 'password') await $fetch('/api/auth/login-or-register', { method: 'POST', body: { email: email.value, password: password.value } })
    else await $fetch('/api/auth/email-code/verify', { method: 'POST', body: { email: email.value, code: code.value } })
    track({ event_type: 'auth_success', entry_source: String(route.query.entry_source || 'login_page') }); flush()
    await refresh()
    await navigateTo(redirect.value.startsWith('/') ? redirect.value : '/account')
  } catch (e: any) { error.value = e?.data?.message || '登录失败，请稍后再试' }
  finally { busy.value = false }
}
async function sendCode() {
  busy.value = true; error.value = ''; notice.value = ''
  try { await $fetch('/api/auth/email-code/send', { method: 'POST', body: { email: email.value } }); notice.value = '验证码已发送，请查看邮箱。' }
  catch (e: any) { error.value = e?.data?.message || '验证码发送失败' }
  finally { busy.value = false }
}
</script>
<template>
  <main class="auth-page"><section class="auth-card">
    <h1>登录元弈</h1><p class="auth-sub">登录即注册：没注册过的邮箱会自动创建账号，访客收藏与阅读进度随之合并，已购内容归到你的账号。</p>
    <form class="auth-form" @submit.prevent="submit">
      <label>邮箱 *<input v-model="email" type="email" required autocomplete="email" placeholder="you@example.com"></label>
      <label v-if="mode === 'password'">密码 *<input v-model="password" type="password" required minlength="8" autocomplete="current-password" placeholder="至少 8 位"></label>
      <label v-else>邮箱验证码 *<input v-model="code" inputmode="numeric" required autocomplete="one-time-code"></label>
      <p v-if="error" class="auth-error">{{ error }}</p><p v-if="notice" class="auth-ok">{{ notice }}</p>
      <button class="auth-btn" :disabled="busy">{{ busy ? '处理中…' : mode === 'password' ? '登录 / 注册' : '登录' }}</button>
      <button v-if="mode === 'code'" type="button" class="auth-btn" :disabled="busy" @click="sendCode">发送验证码</button>
    </form>
    <div class="auth-links">
      <button type="button" @click="mode = mode === 'password' ? 'code' : 'password'">{{ mode === 'password' ? '邮箱验证码登录' : '密码登录' }}</button>
      <NuxtLink to="/forgot-password">忘记密码</NuxtLink>
    </div>
  </section></main>
</template>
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
