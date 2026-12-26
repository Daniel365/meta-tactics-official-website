<script setup lang="ts">
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

/**
 * 前台登录弹窗（公共 Dialog 封装）：登录即注册，参考元弈梦媒邮箱登录。
 * 邮箱没注册过自动建号；成功合并访客收藏/进度，顶栏与收银台共用同一弹窗。
 * 另保留邮箱验证码登录（已有账号未设密码时走这条）。
 */
const { open, entry_source, closeAuthDialog } = useAuthDialog()
const { refresh } = useIdentity()
const toast = useToast()
const { track, flush } = useAnalytics()

const mode = ref<'password' | 'code'>('password')
const email = ref('')
const password = ref('')
const code = ref('')
const error = ref('')
const notice = ref('')
const busy = ref(false)
const sending = ref(false)

watch(open, (v) => {
  if (!v) return
  mode.value = 'password'
  password.value = ''
  code.value = ''
  error.value = ''
  notice.value = ''
  track({ event_type: 'auth_start', entry_source: entry_source.value })
})

function onOpenChange(v: boolean) {
  if (!v && !busy.value) closeAuthDialog(false)
}

async function finish(is_new_user: boolean, guest_merged: boolean) {
  track({ event_type: 'auth_success', entry_source: entry_source.value })
  flush()
  await refresh()
  await refreshNuxtData().catch(() => null)
  toast.success(
    is_new_user ? '账号已创建' : '欢迎回来',
    guest_merged ? '访客收藏与阅读进度已合并到你的账号' : '已登录，购买与已购内容归你的账号',
  )
  closeAuthDialog(true)
}

async function submit() {
  error.value = ''
  notice.value = ''
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.value.trim())) { error.value = '邮箱格式不正确'; return }
  if (mode.value === 'password' && password.value.length < 8) { error.value = '密码至少 8 位'; return }
  if (mode.value === 'code' && !code.value.trim()) { error.value = '请输入邮箱验证码'; return }
  busy.value = true
  try {
    if (mode.value === 'password') {
      const res = await $fetch<any>('/api/auth/login-or-register', {
        method: 'POST',
        body: { email: email.value.trim().toLowerCase(), password: password.value },
      })
      await finish(Boolean(res?.is_new_user), Boolean(res?.guest_merged))
    } else {
      await $fetch('/api/auth/email-code/verify', {
        method: 'POST',
        body: { email: email.value.trim().toLowerCase(), code: code.value.trim() },
      })
      await finish(false, false)
    }
  } catch (e: any) {
    error.value = e?.data?.message || '登录失败，请稍后再试'
  } finally {
    busy.value = false
  }
}

async function sendCode() {
  error.value = ''
  notice.value = ''
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.value.trim())) { error.value = '邮箱格式不正确'; return }
  sending.value = true
  try {
    await $fetch('/api/auth/email-code/send', {
      method: 'POST',
      body: { email: email.value.trim().toLowerCase() },
    })
    notice.value = '验证码已发送，请查看邮箱。'
  } catch (e: any) {
    error.value = e?.data?.message || '验证码发送失败'
  } finally {
    sending.value = false
  }
}

async function goForgot() {
  closeAuthDialog(false)
  await navigateTo('/forgot-password')
}
</script>

<template>
  <Dialog :open="open" @update:open="onOpenChange">
    <DialogContent class="auth-dialog">
      <DialogHeader class="auth-dialog__head">
        <DialogTitle class="auth-dialog__title">登录元弈</DialogTitle>
        <DialogDescription class="auth-dialog__desc">
          登录即注册：没注册过的邮箱会自动创建账号，访客收藏与阅读进度随之合并。
        </DialogDescription>
      </DialogHeader>
      <form class="auth-dialog__form" novalidate @submit.prevent="submit">
        <div class="auth-dialog__row">
          <Label for="auth-email">邮箱 <span class="auth-dialog__req" aria-hidden="true">*</span></Label>
          <Input
            id="auth-email" v-model="email" type="email" required autocomplete="email"
            placeholder="you@example.com" :disabled="busy"
          />
        </div>
        <div v-if="mode === 'password'" class="auth-dialog__row">
          <Label for="auth-password">密码 <span class="auth-dialog__req" aria-hidden="true">*</span></Label>
          <PasswordInput
            id="auth-password" v-model="password" required autocomplete="current-password"
            placeholder="至少 8 位" :disabled="busy"
          />
        </div>
        <div v-else class="auth-dialog__row">
          <Label for="auth-code">邮箱验证码 <span class="auth-dialog__req" aria-hidden="true">*</span></Label>
          <div class="auth-dialog__code">
            <Input
              id="auth-code" v-model="code" inputmode="numeric" required
              autocomplete="one-time-code" placeholder="6 位验证码" :disabled="busy"
            />
            <Button type="button" variant="outline" :disabled="sending || busy" @click="sendCode">
              {{ sending ? '发送中…' : '发送验证码' }}
            </Button>
          </div>
        </div>
        <p v-if="error" class="auth-dialog__error" role="alert">{{ error }}</p>
        <p v-if="notice" class="auth-dialog__notice" role="status">{{ notice }}</p>
        <Button type="submit" class="auth-dialog__submit" :disabled="busy">
          {{ busy ? '处理中…' : mode === 'password' ? '登录 / 注册' : '登录' }}
        </Button>
      </form>
      <div class="auth-dialog__links">
        <button type="button" @click="mode = mode === 'password' ? 'code' : 'password'; error = ''; notice = ''">
          {{ mode === 'password' ? '邮箱验证码登录' : '密码登录' }}
        </button>
        <button type="button" @click="goForgot">忘记密码</button>
      </div>
    </DialogContent>
  </Dialog>
</template>

<style>
/* 前台玻璃弹窗：跟站点亮/暗主题走（html[data-theme]），不跟后台 adm_theme */
.ui-overlay-scope[data-slot='dialog-content'].auth-dialog {
  --background: #0b0d11; --foreground: #ebf0f5;
  --popover: rgba(18, 23, 30, 0.86); --popover-foreground: #ebf0f5;
  --primary: #ff4d2e; --primary-foreground: #ffffff;
  --muted-foreground: #8e99a8; --border: rgba(235, 240, 245, 0.14);
  --input: rgba(235, 240, 245, 0.22); --ring: #ff4d2e;
  max-width: min(420px, calc(100vw - 2rem));
  padding: 24px;
  gap: 16px;
  font-size: 14px;
  border-radius: 18px;
  background: rgba(18, 23, 30, 0.86);
  color: #ebf0f5;
  backdrop-filter: blur(18px) saturate(1.2);
  -webkit-backdrop-filter: blur(18px) saturate(1.2);
}
html[data-theme='light'] .ui-overlay-scope[data-slot='dialog-content'].auth-dialog {
  --background: #f6f4ef; --foreground: #1c1a16;
  --popover: rgba(255, 253, 249, 0.88); --popover-foreground: #1c1a16;
  --primary: #e23b1c; --muted-foreground: #7a7266;
  --border: rgba(28, 26, 22, 0.12); --input: rgba(28, 26, 22, 0.2); --ring: #e23b1c;
  background: rgba(255, 253, 249, 0.88);
  color: #1c1a16;
}
.auth-dialog__head { gap: 6px; }
.auth-dialog__title { font-size: 20px; line-height: 1.35; }
.auth-dialog__desc { font-size: 14px; line-height: 1.7; color: var(--muted-foreground); }
.auth-dialog__form { display: grid; gap: 14px; }
.auth-dialog__row { display: grid; gap: 6px; }
.auth-dialog__row label { font-size: 14px; }
.auth-dialog__req { color: var(--primary); }
.auth-dialog [data-slot='input'] {
  height: 44px; font-size: 14px; border-radius: 12px;
  background: rgba(127, 140, 160, 0.08);
}
.auth-dialog__code { display: grid; grid-template-columns: 1fr auto; gap: 10px; align-items: stretch; }
.auth-dialog__code [data-slot='button'] { height: 44px; border-radius: 12px; font-size: 14px; }
.auth-dialog__error {
  margin: 0; padding: 9px 12px; border-radius: 10px; font-size: 14px; line-height: 1.6;
  color: #ff8a76; background: rgba(255, 77, 46, 0.1); border: 1px solid rgba(255, 77, 46, 0.28);
}
html[data-theme='light'] .auth-dialog__error { color: #c8351a; background: rgba(226, 59, 28, 0.07); }
.auth-dialog__notice { margin: 0; font-size: 14px; line-height: 1.6; color: #4ade80; }
html[data-theme='light'] .auth-dialog__notice { color: #1f9d55; }
.auth-dialog__submit { height: 44px; border-radius: 12px; font-size: 14px; width: 100%; }
.auth-dialog__links {
  display: flex; justify-content: space-between; gap: 12px;
}
.auth-dialog__links button {
  background: none; border: 0; padding: 0; cursor: pointer;
  font-size: 14px; color: var(--muted-foreground);
}
.auth-dialog__links button:hover { color: inherit; text-decoration: underline; }
@media (max-width: 480px) {
  .ui-overlay-scope[data-slot='dialog-content'].auth-dialog { padding: 20px 16px; }
}
</style>
