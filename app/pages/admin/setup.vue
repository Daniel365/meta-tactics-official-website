<script setup lang="ts">
import { ArrowLeft, ArrowRight, CheckCircle2, KeyRound, Loader2, Lock, ShieldCheck, UserRound } from 'lucide-vue-next'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

definePageMeta({})

type SetupState = { initialized: boolean; local: boolean; canSetup: boolean }

const { data: profile } = await useProfile()
const state = ref<SetupState | null>(null)
const username = ref('')
const password = ref('')
const confirm = ref('')
const error = ref('')
const busy = ref(false)
const done = ref(false)

const passwordOk = computed(
  () => password.value.length >= 10 && password.value.length <= 128 && /[A-Za-z]/.test(password.value) && /\d/.test(password.value),
)
const confirmOk = computed(() => confirm.value.length > 0 && confirm.value === password.value)
const canSubmit = computed(
  () => state.value?.canSetup && /^[A-Za-z0-9][A-Za-z0-9_.-]{2,31}$/.test(username.value.trim()) && passwordOk.value && confirmOk.value && !busy.value,
)

onMounted(async () => {
  try {
    state.value = await $fetch<SetupState>('/api/admin/setup')
    if (state.value.initialized) return navigateTo('/admin')
  } catch {
    error.value = '无法读取初始化状态，请确认服务已启动后刷新重试'
    state.value = { initialized: false, local: false, canSetup: false }
  }
})

async function submit() {
  if (!canSubmit.value) return
  busy.value = true
  error.value = ''
  try {
    await $fetch('/api/admin/setup', {
      method: 'POST',
      body: { username: username.value.trim(), password: password.value },
    })
    done.value = true
    password.value = ''
    confirm.value = ''
    await navigateTo('/admin/profile')
  } catch (e: any) {
    error.value = e?.data?.message || e?.data?.statusMessage || '初始化失败，请重试'
    // 状态可能已被并发初始化，刷新后按锁定态展示。
    try {
      state.value = await $fetch<SetupState>('/api/admin/setup')
    } catch {}
  } finally {
    busy.value = false
  }
}

useHead({ title: '管理员初始化' })
</script>

<template>
  <div class="setup" data-admin>
    <div class="setup__grid" aria-hidden="true" />
    <div class="setup__glow" aria-hidden="true" />

    <Card class="setup__card">
      <CardHeader class="setup__head">
        <div class="setup__brand">
          <span class="setup__mark">{{ profile?.logo || 'MY' }}</span>
          <span class="setup__meta">
            <strong>{{ profile?.brandCjk || '元弈' }} · CONTROL ROOM</strong>
            <small>{{ profile?.brandEn || 'META TACTICS' }} · ADMIN SETUP</small>
          </span>
          <Badge variant="secondary" class="setup__badge">
            <ShieldCheck class="size-3.5" />
            首次初始化
          </Badge>
        </div>
        <CardTitle class="setup__title">创建管理员账号</CardTitle>
        <CardDescription class="setup__lead">
          这是后台的首次初始化。创建完成后入口将永久锁定，之后只能用该账号登录。
        </CardDescription>
      </CardHeader>

      <CardContent>
        <p v-if="!state" class="setup__notice">
          <Loader2 class="size-4 animate-spin" />
          正在检查初始化状态…
        </p>

        <div v-else-if="!state.canSetup" class="setup__locked" role="alert">
          <Lock class="size-5" />
          <div>
            <strong>{{ state.initialized ? '管理员已初始化' : '初始化仅允许在本机完成' }}</strong>
            <p v-if="state.initialized">初始化入口已锁定，请直接登录后台。</p>
            <p v-else>
              当前不是本机访问。请在服务器本机浏览器打开
              <code>http://localhost:3200/admin/setup</code>
              完成创建，远程地址无法初始化。
            </p>
          </div>
        </div>

        <form v-else class="setup__form" @submit.prevent="submit">
          <div class="setup__field">
            <Label for="setup-username">
              <UserRound class="size-3.5" />
              管理员账号
            </Label>
            <Input
              id="setup-username"
              v-model="username"
              autocomplete="username"
              placeholder="例如 admin"
              :disabled="busy"
              @input="error = ''"
            />
            <small>3–32 位字母、数字或 _ . -，以字母或数字开头。</small>
          </div>

          <div class="setup__field">
            <Label for="setup-password">
              <KeyRound class="size-3.5" />
              密码
            </Label>
            <Input
              id="setup-password"
              v-model="password"
              type="password"
              autocomplete="new-password"
              placeholder="至少 10 位，含字母和数字"
              :disabled="busy"
              :aria-invalid="password.length > 0 && !passwordOk"
              @input="error = ''"
            />
            <small :class="{ 'is-ok': passwordOk }">
              <CheckCircle2 v-if="passwordOk" class="size-3.5" />
              10–128 位，同时包含字母和数字；密码只以哈希形式保存在服务端。
            </small>
          </div>

          <div class="setup__field">
            <Label for="setup-confirm">
              <KeyRound class="size-3.5" />
              确认密码
            </Label>
            <Input
              id="setup-confirm"
              v-model="confirm"
              type="password"
              autocomplete="new-password"
              placeholder="再次输入密码"
              :disabled="busy"
              :aria-invalid="confirm.length > 0 && !confirmOk"
              @input="error = ''"
            />
            <small v-if="confirm && !confirmOk" class="is-error">两次输入的密码不一致。</small>
          </div>

          <p v-if="error" class="setup__error" role="alert">{{ error }}</p>
          <p v-if="done" class="setup__done">
            <CheckCircle2 class="size-4" />
            初始化完成，正在进入控制台…
          </p>

          <Button type="submit" size="lg" class="setup__submit" :disabled="!canSubmit">
            <Loader2 v-if="busy" class="animate-spin" />
            <template v-else>
              创建管理员并进入后台
              <ArrowRight />
            </template>
          </Button>
        </form>

        <div class="setup__links">
          <a href="/admin">已有账号，去登录</a>
          <a href="/">
            <ArrowLeft class="size-3.5" />
            返回首页
          </a>
        </div>
      </CardContent>
    </Card>

    <p class="setup__foot">SETUP · LOCALHOST ONLY · LOCKED AFTER FIRST ADMIN</p>
  </div>
</template>

<style scoped>
.setup {
  position: relative;
  min-height: 100svh;
  display: grid;
  place-items: center;
  padding: 40px 20px 80px;
  overflow: hidden;
  font-size: 14px;
  line-height: 1.6;
  background: radial-gradient(120% 90% at 50% -10%, var(--adm-surface6, #131820) 0%, var(--adm-bg, #0b0d11) 55%, var(--adm-bg4, #080a0d) 100%);
  color: var(--adm-ink, #ebf0f5);
}
.setup__grid {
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
.setup__glow {
  position: absolute;
  width: 640px;
  height: 640px;
  top: -260px;
  right: -180px;
  border-radius: 50%;
  pointer-events: none;
  background: radial-gradient(circle, rgba(255, 77, 46, 0.16), transparent 66%);
}
.setup__card {
  position: relative;
  z-index: 1;
  width: min(460px, 100%);
  border-radius: 16px;
  border: 1px solid color-mix(in oklab, var(--adm-line5, #232a35) 82%, transparent);
  background: color-mix(in oklab, var(--adm-surface2, #0f1319) 82%, transparent);
  backdrop-filter: blur(18px) saturate(1.25);
  -webkit-backdrop-filter: blur(18px) saturate(1.25);
  box-shadow: 0 40px 120px -40px rgba(0, 0, 0, 0.95), inset 0 1px 0 rgba(255, 255, 255, 0.05);
  font-size: 14px;
}
.setup__brand {
  display: flex;
  align-items: center;
  gap: 12px;
}
.setup__mark {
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
.setup__meta {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}
.setup__meta strong {
  font-family: var(--font-display);
  font-size: 14px;
  font-weight: 600;
  letter-spacing: 0.08em;
}
.setup__meta small {
  font-family: var(--font-mono);
  font-size: 10px;
  letter-spacing: 0.16em;
  color: var(--adm-ink-dim2, #6f7a89);
}
.setup__badge {
  gap: 5px;
  font-size: 12px;
}
.setup__title {
  margin-top: 18px;
  font-family: var(--font-display);
  font-size: 26px;
  font-weight: 600;
  letter-spacing: -0.02em;
  color: #fff;
}
.setup__lead {
  font-size: 14px;
  line-height: 1.7;
  color: var(--adm-ink-muted2, #8e99a8);
}
.setup__form {
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.setup__field {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.setup__field :deep(label) {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 14px;
}
.setup__field :deep(input) {
  height: 44px;
  font-size: 14px;
  background: color-mix(in oklab, var(--adm-bg, #0b0d11) 78%, transparent);
}
.setup__field small {
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 12.5px;
  line-height: 1.55;
  color: var(--adm-ink-dim2, #6f7a89);
}
.setup__field small.is-ok {
  color: var(--adm-ok, #4ade80);
}
.setup__field small.is-error,
.setup__error {
  color: var(--adm-accent-soft-ink, #ff8a76);
}
.setup__error,
.setup__done,
.setup__notice {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0;
  padding: 10px 12px;
  border-radius: 9px;
  font-size: 14px;
}
.setup__error {
  background: rgba(255, 90, 74, 0.08);
  border: 1px solid rgba(255, 90, 74, 0.22);
}
.setup__done {
  color: var(--adm-ok, #4ade80);
  background: rgba(74, 222, 128, 0.08);
  border: 1px solid rgba(74, 222, 128, 0.22);
}
.setup__notice {
  color: var(--adm-ink-muted2, #8e99a8);
}
.setup__locked {
  display: flex;
  gap: 12px;
  padding: 16px;
  border-radius: 12px;
  border: 1px solid rgba(255, 90, 74, 0.24);
  background: rgba(255, 90, 74, 0.07);
  font-size: 14px;
}
.setup__locked strong {
  display: block;
  margin-bottom: 6px;
}
.setup__locked p {
  margin: 0;
  line-height: 1.7;
  color: var(--adm-ink-muted2, #8e99a8);
}
.setup__locked code {
  font-family: var(--font-mono);
  font-size: 12.5px;
  color: var(--adm-ink, #ebf0f5);
  overflow-wrap: anywhere;
}
.setup__submit {
  height: 44px;
  margin-top: 4px;
  font-size: 14px;
  font-weight: 600;
}
.setup__links {
  display: flex;
  justify-content: space-between;
  gap: 16px;
  margin-top: 20px;
  font-size: 14px;
}
.setup__links a {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--adm-ink-dim2, #6f7a89);
  transition: color 0.16s ease;
}
.setup__links a:hover {
  color: var(--adm-ink, #ebf0f5);
}
.setup__foot {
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
@media (max-width: 560px) {
  .setup__badge {
    display: none;
  }
  .setup__links {
    flex-direction: column;
  }
}
</style>
