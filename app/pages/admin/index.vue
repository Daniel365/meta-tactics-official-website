<script setup lang="ts">
import { ArrowLeft, ArrowRight, KeyRound, Loader2, UserRound } from 'lucide-vue-next'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Button } from '@/components/ui/button'

definePageMeta({})

const { data: profile } = await useProfile()
const username = ref('')
const token = ref('')
const setupHint = ref('')
const error = ref('')
const busy = ref(false)
const checked = ref(false)
const inputEl = ref<HTMLInputElement>()

onMounted(async () => {
  try {
    const session = await $fetch<{ authed: boolean; initialized: boolean; canSetup: boolean }>('/api/admin/session')
    if (session.authed) return navigateTo('/admin/profile')
    if (!session.initialized && session.canSetup) return navigateTo('/admin/setup')
    if (!session.initialized) setupHint.value = '管理员尚未初始化：请在服务器本机打开 /admin/setup 创建首个管理员账号。'
  } catch {}
  checked.value = true
  inputEl.value?.focus()
})

async function login() {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    await $fetch('/api/admin/login', {
      method: 'POST',
      body: { username: username.value.trim(), password: token.value },
    })
    await navigateTo('/admin/profile')
  } catch (e: any) {
    error.value = e?.data?.message || e?.data?.statusMessage || '登录失败，检查口令是否正确'
    token.value = ''
    inputEl.value?.focus()
  } finally {
    busy.value = false
  }
}

useHead({ title: '后台登录' })
</script>

<template>
  <div class="login" data-admin>
    <div class="login__grid" aria-hidden="true" />
    <div class="login__glow" aria-hidden="true" />

    <div class="login__card">
      <div class="login__head">
        <span class="login__mark">{{ profile?.logo || 'MY' }}</span>
        <span class="login__meta">
          <strong>{{ profile?.brandCjk || '元弈' }} · CONTROL ROOM</strong>
          <small>{{ profile?.brandEn || 'META TACTICS' }} · ADMIN</small>
        </span>
      </div>

      <h1 class="login__title">进入控制台</h1>
      <p class="login__lead">输入管理员账号和密码。尚未初始化时，本机访问会自动进入初始化引导。</p>
      <p v-if="setupHint" class="login__error" role="alert">{{ setupHint }}</p>

      <form class="login__form" @submit.prevent="login">
        <div class="login__field">
          <Label for="username" class="login__label">
            <UserRound class="size-3.5" />
            管理员账号
          </Label>
          <div class="login__input">
            <Input
              id="username"
              v-model="username"
              autocomplete="username"
              placeholder="初始化时创建的账号"
              :disabled="!checked || busy"
              @input="error = ''"
            />
          </div>
        </div>
        <div class="login__field">
          <Label for="token" class="login__label">
            <KeyRound class="size-3.5" />
            密码
          </Label>
          <div class="login__input">
            <Input
              id="token"
              ref="inputEl"
              v-model="token"
              type="password"
              autocomplete="current-password"
              placeholder="管理员密码" 
              required
              :disabled="!checked || busy"
              :aria-invalid="!!error"
              @input="error = ''"
            />
          </div>
        </div>

        <p v-if="error" class="login__error" role="alert">{{ error }}</p>

        <Button type="button" size="lg" class="login__submit" :disabled="busy || !token" @click="login">
          <Loader2 v-if="busy" class="animate-spin" />
          <template v-else>
            登录
            <ArrowRight />
          </template>
        </Button>
      </form>

      <a href="/" class="login__back">
        <ArrowLeft class="size-3.5" />
        返回首页
      </a>
    </div>

    <p class="login__foot">ADMIN · ACCOUNT LOGIN · SETUP LOCKED AFTER FIRST ADMIN</p>
  </div>
</template>

<style scoped>
.login {
  position: relative;
  font-size: 14px;
  line-height: 1.6;
  min-height: 100svh;
  display: grid;
  place-items: center;
  padding: 40px 20px 80px;
  overflow: hidden;
  background: radial-gradient(120% 90% at 50% -10%, var(--adm-surface6, #131820) 0%, var(--adm-bg, #0b0d11) 55%, var(--adm-bg4, #080a0d) 100%);
}
.login__grid {
  position: absolute;
  inset: 0;
  pointer-events: none;
  opacity: 0.5;
  background-image:
    linear-gradient(to right, rgba(35, 42, 53, 0.55) 1px, transparent 1px),
    linear-gradient(to bottom, rgba(35, 42, 53, 0.55) 1px, transparent 1px);
  background-size: 64px 64px;
  mask-image: radial-gradient(70% 60% at 50% 40%, #000 20%, transparent 100%);
}
.login__glow {
  position: absolute;
  width: 640px;
  height: 640px;
  top: -260px;
  right: -180px;
  border-radius: 50%;
  pointer-events: none;
  background: radial-gradient(circle, rgba(255, 77, 46, 0.16), transparent 66%);
}

.login__card {
  position: relative;
  z-index: 1;
  width: min(420px, 100%);
  padding: 32px 32px 26px;
  border-radius: 16px;
  border: 1px solid var(--adm-line5, #232a35);
  background: color-mix(in oklab, var(--adm-surface2, #0f1319) 82%, transparent);
  backdrop-filter: blur(18px) saturate(1.25);
  -webkit-backdrop-filter: blur(18px) saturate(1.25);
  box-shadow: 0 40px 120px -40px rgba(0, 0, 0, 0.95), inset 0 1px 0 rgba(255, 255, 255, 0.03);
}
.login__head {
  display: flex;
  align-items: center;
  gap: 12px;
}
.login__mark {
  display: grid;
  place-items: center;
  width: 40px;
  height: 40px;
  border-radius: 11px;
  background: var(--adm-accent, #ff4d2e);
  color: #fff;
  font-family: var(--font-display);
  font-weight: 700;
  font-size: 18px;
  box-shadow: 0 14px 34px -14px rgba(255, 77, 46, 0.95);
}
.login__meta {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.login__meta strong {
  font-family: var(--font-display);
  font-size: 13.5px;
  font-weight: 600;
  letter-spacing: 0.08em;
  color: var(--adm-ink, #ebf0f5);
}
.login__meta small {
  font-family: var(--font-mono);
  font-size: 9.5px;
  letter-spacing: 0.16em;
  color: var(--adm-ink-dim2, #6f7a89);
}
.login__title {
  margin: 28px 0 0;
  font-family: var(--font-display);
  font-size: 28px;
  font-weight: 600;
  letter-spacing: -0.02em;
  color: #fff;
}
.login__lead {
  margin: 8px 0 24px;
  font-size: 14px;
  line-height: 1.7;
  color: var(--adm-ink-muted2, #8e99a8);
}
.login__lead code {
  font-family: var(--font-mono);
  font-size: 12px;
  color: var(--adm-ink, #ebf0f5);
  padding: 1px 5px;
  border-radius: 4px;
  background: var(--adm-mutedbg2, #171d26);
  border: 1px solid var(--adm-line5, #232a35);
}
.login__form {
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.login__field {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.login__label {
  display: flex;
  align-items: center;
  gap: 6px;
  font-family: var(--font-mono);
  font-size: 10px;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--adm-ink-muted2, #8e99a8);
}
.login__input :deep(input) {
  height: 44px;
  font-size: 14px;
  background: var(--adm-bg, #0b0d11);
}
.login__error {
  margin: -4px 0 0;
  padding: 9px 12px;
  border-radius: 8px;
  font-size: 12.5px;
  color: var(--adm-accent-soft-ink, #ff8a76);
  background: rgba(255, 90, 74, 0.08);
  border: 1px solid rgba(255, 90, 74, 0.22);
}
.login__submit {
  height: 44px;
  margin-top: 4px;
  font-weight: 600;
  letter-spacing: 0.02em;
}
.login__back {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-top: 20px;
  font-size: 12.5px;
  color: var(--adm-ink-dim2, #6f7a89);
  transition: color 0.16s ease;
}
.login__back:hover {
  color: var(--adm-ink, #ebf0f5);
}
.login__foot {
  position: absolute;
  bottom: 26px;
  left: 0;
  right: 0;
  text-align: center;
  font-family: var(--font-mono);
  font-size: 10px;
  letter-spacing: 0.1em;
  color: var(--adm-ink-dim5, #4f5866);
}
.login__foot code {
  color: var(--adm-ink-dim, #7d8798);
}
</style>
