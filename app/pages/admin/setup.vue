<script setup lang="ts">
/**
 * 管理员初始化引导（仅本机）：设置账号密码 → 绑定 TOTP → 动态码确认。
 *
 * 三步由后端两个接口串起来：begin 校验密码并生成密钥（不落库），
 * complete 验过动态码才真正写库。中途放弃不会留下半成品凭据。
 * 密钥只在 begin 的响应里出现一次，离开本页即失效（10 分钟）。
 */
import { ArrowLeft, ArrowRight, CheckCircle2, Copy, KeyRound, Loader2, Lock, Mail, ShieldCheck, UserRound } from 'lucide-vue-next'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { errText } from '~/composables/useAdmin'

definePageMeta({})

type SetupState = { initialized: boolean; local: boolean; canSetup: boolean }
type Phase = 'loading' | 'form' | 'totp' | 'done' | 'locked' | 'blocked'

const { data: profile } = await useProfile()
const state = ref<SetupState | null>(null)
const phase = ref<Phase>('loading')

const username = ref('')
const email = ref('')
const password = ref('')
const confirm = ref('')
const error = ref('')
const busy = ref(false)

/* 第二步：绑定动态码 */
const setupToken = ref('')
const totpSecret = ref('')
const otpAuthUri = ref('')
const code = ref('')
const copied = ref('')

const groupedSecret = computed(() => totpSecret.value.replace(/(.{4})/g, '$1 ').trim())

const passwordOk = computed(
  () => password.value.length >= 10 && password.value.length <= 128 && /[A-Za-z]/.test(password.value) && /\d/.test(password.value),
)
const confirmOk = computed(() => confirm.value.length > 0 && confirm.value === password.value)
const usernameOk = computed(() => /^[A-Za-z0-9][A-Za-z0-9_.-]{2,31}$/.test(username.value.trim()))
const emailOk = computed(() => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.value.trim()))
const canBegin = computed(() => usernameOk.value && passwordOk.value && confirmOk.value && emailOk.value && !busy.value)
const canComplete = computed(() => /^\d{6}$/.test(code.value.trim()) && !busy.value)

const stepIndex = computed(() => (phase.value === 'form' ? 0 : phase.value === 'totp' ? 1 : phase.value === 'done' ? 2 : -1))
const STEPS = ['设置账号密码', '绑定动态验证码', '完成']

onMounted(async () => {
  try {
    state.value = await $fetch<SetupState>('/api/admin/setup')
    if (state.value.initialized) return navigateTo('/admin/profile')
    phase.value = state.value.local ? 'form' : 'blocked'
  } catch {
    error.value = '无法读取初始化状态，请确认服务已启动后刷新重试'
    state.value = { initialized: false, local: false, canSetup: false }
    phase.value = 'form'
  }
})

async function begin() {
  if (!canBegin.value) return
  busy.value = true
  error.value = ''
  try {
    const r = await $fetch<{ setup_token: string; totp_secret: string; otpauth_url: string }>('/api/admin/setup/begin', {
      method: 'POST',
      body: { username: username.value.trim(), password: password.value },
    })
    setupToken.value = r.setup_token
    totpSecret.value = r.totp_secret
    otpAuthUri.value = r.otpauth_url
    // 密码已经交给后端哈希，页面内存里不再留明文
    password.value = ''
    confirm.value = ''
    code.value = ''
    phase.value = 'totp'
  } catch (e: any) {
    error.value = errText(e, '生成绑定密钥失败')
    if (e?.statusCode === 409 || e?.data?.statusCode === 409) phase.value = 'locked'
  } finally {
    busy.value = false
  }
}

async function complete() {
  if (!canComplete.value) return
  busy.value = true
  error.value = ''
  try {
    await $fetch('/api/admin/setup/complete', {
      method: 'POST',
      body: { setup_token: setupToken.value, totp: code.value.trim(), email: email.value.trim() },
    })
    // 密钥用完即清，不留在页面状态里
    setupToken.value = ''
    totpSecret.value = ''
    otpAuthUri.value = ''
    code.value = ''
    phase.value = 'done'
    await navigateTo('/admin/profile')
  } catch (e: any) {
    error.value = errText(e, '确认失败')
    // 会话过期或密钥作废：回第一步重新生成，别拿旧密钥反复试
    const msg = String(error.value)
    if (e?.statusCode === 429 || msg.includes('已过期') || msg.includes('不存在')) {
      setupToken.value = ''
      totpSecret.value = ''
      otpAuthUri.value = ''
      phase.value = 'form'
    }
  } finally {
    busy.value = false
  }
}

async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text)
    copied.value = '已复制'
    setTimeout(() => (copied.value = ''), 1600)
  } catch {
    error.value = '复制失败，请手动抄录密钥'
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
          两步完成：先定账号密码和邮箱号，再用验证器 App 绑定动态码。全部完成后入口永久锁定。
        </CardDescription>
      </CardHeader>

      <CardContent>
        <!-- 步骤条 -->
        <ol v-if="stepIndex >= 0" class="setup__steps">
          <li v-for="(label, i) in STEPS" :key="label" :class="{ 'is-done': i < stepIndex, 'is-now': i === stepIndex }">
            <span class="setup__step-no">{{ i + 1 }}</span>
            {{ label }}
          </li>
        </ol>

        <p v-if="phase === 'loading'" class="setup__notice">
          <Loader2 class="size-4 animate-spin" />
          正在检查初始化状态…
        </p>

        <div v-else-if="phase === 'locked'" class="setup__locked" role="alert">
          <Lock class="size-5" />
          <div>
            <strong>管理员已初始化</strong>
            <p>初始化入口已锁定，请直接登录后台。</p>
          </div>
        </div>

        <div v-else-if="phase === 'blocked'" class="setup__locked" role="alert">
          <Lock class="size-5" />
          <div>
            <strong>初始化仅允许在本机完成</strong>
            <p>
              当前请求没被识别为本机来源。请在服务器本机浏览器打开
              <code>http://localhost:3200/admin/setup</code>
              再创建。
            </p>
          </div>
        </div>

        <!-- 第一步：账号 + 邮箱号 + 密码 -->
        <form v-else-if="phase === 'form'" class="setup__form" @submit.prevent="begin">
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
            <Label for="setup-email">
              <Mail class="size-3.5" />
              邮箱号
            </Label>
            <Input
              id="setup-email"
              v-model="email"
              type="email"
              autocomplete="email"
              placeholder="you@example.com（必填）"
              :disabled="busy"
              :aria-invalid="!emailOk"
              @input="error = ''"
            />
            <small :class="{ 'is-error': !emailOk }">
              <template v-if="emailOk">可以和账号一样用来登录；忘了密码时靠它收重置链接。</template>
              <template v-else>必填，填一个能收信的邮箱号（忘了密码只能靠它找回）。</template>
            </small>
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
              10–128 位，同时包含字母和数字；只以哈希形式保存在服务端。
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

          <Button type="submit" size="lg" class="setup__submit" :disabled="!canBegin">
            <Loader2 v-if="busy" class="animate-spin" />
            <template v-else>
              下一步：绑定动态码
              <ArrowRight />
            </template>
          </Button>
        </form>

        <!-- 第二步：扫码 + 动态码确认 -->
        <form v-else-if="phase === 'totp'" class="setup__form" @submit.prevent="complete">
          <p class="setup__hint">
            用验证器 App（Google Authenticator / 1Password / 微信小程序「身份验证器」等）
            扫描二维码，或手动输入密钥添加账号
            <code>{{ username }}</code>，然后填入 App 显示的 6 位动态码。
            <strong>密钥只显示这一次。</strong>
          </p>

          <div class="setup__qr">
            <QrCode :value="otpAuthUri" :size="188" />
          </div>

          <div class="setup__field">
            <Label>手动密钥</Label>
            <div class="setup__secret">
              <code class="setup__secret-text">{{ groupedSecret }}</code>
              <Button type="button" variant="outline" size="sm" @click="copyText(totpSecret)">
                <Copy class="size-3.5" />
                {{ copied || '复制' }}
              </Button>
            </div>
          </div>

          <div class="setup__field">
            <Label for="setup-code">
              <ShieldCheck class="size-3.5" />
              动态验证码（6 位）
            </Label>
            <Input
              id="setup-code"
              v-model="code"
              inputmode="numeric"
              autocomplete="one-time-code"
              placeholder="6 位数字"
              maxlength="6"
              class="setup__code"
              :disabled="busy"
              @input="error = ''"
            />
          </div>

          <p v-if="error" class="setup__error" role="alert">{{ error }}</p>

          <Button type="submit" size="lg" class="setup__submit" :disabled="!canComplete">
            <Loader2 v-if="busy" class="animate-spin" />
            <template v-else>
              确认并完成初始化
              <ArrowRight />
            </template>
          </Button>
          <p class="setup__hint setup__hint--center">本次绑定 10 分钟内有效；过期后需重新设置密码生成新密钥。</p>
        </form>

        <div v-else-if="phase === 'done'" class="setup__done-block">
          <p class="setup__done">
            <CheckCircle2 class="size-4" />
            初始化完成，正在进入控制台…
          </p>
        </div>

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
  color: var(--adm-ink, #ebf0f5);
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
  align-items: flex-start;
  line-height: 1.7;
  color: var(--adm-ink-muted2, #8e99a8);
}
.setup__notice svg {
  flex: none;
  margin-top: 4px;
}
.setup__notice code {
  font-family: var(--font-mono);
  font-size: 12.5px;
  color: var(--adm-ink, #ebf0f5);
  overflow-wrap: anywhere;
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

/* ---------- 步骤条 ---------- */
.setup__steps {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0 0 18px;
  padding: 0;
  list-style: none;
  font-size: 12px;
  color: var(--adm-ink-dim3, #67717f);
}
.setup__steps li {
  display: flex;
  align-items: center;
  gap: 6px;
}
.setup__steps li + li::before {
  content: '';
  width: 18px;
  height: 1px;
  margin-right: 2px;
  background: var(--adm-line5, #232a35);
}
.setup__step-no {
  display: grid;
  place-items: center;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  font-family: var(--font-mono);
  font-size: 11px;
  background: var(--adm-mutedbg, #161c24);
  color: var(--adm-ink-dim3, #67717f);
}
.setup__steps .is-done { color: var(--adm-ink-muted2, #8e99a8); }
.setup__steps .is-done .setup__step-no {
  background: color-mix(in oklab, var(--adm-ok, #4ade80) 22%, transparent);
  color: var(--adm-ok, #4ade80);
}
.setup__steps .is-now { color: var(--adm-ink, #ebf0f5); font-weight: 500; }
.setup__steps .is-now .setup__step-no {
  background: color-mix(in oklab, var(--adm-accent, #ff4d2e) 20%, transparent);
  color: var(--adm-accent-soft-ink, #ff8a76);
  box-shadow: 0 0 0 1px color-mix(in oklab, var(--adm-accent, #ff4d2e) 45%, transparent);
}

/* ---------- TOTP 绑定 ---------- */
.setup__hint {
  margin: 0 0 14px;
  font-size: 13px;
  line-height: 1.75;
  color: var(--adm-ink-muted2, #8e99a8);
}
.setup__hint strong { color: var(--adm-ink, #ebf0f5); font-weight: 600; }
.setup__hint code,
.setup__locked code {
  font-family: var(--font-mono);
  font-size: 12px;
  padding: 1px 5px;
  border-radius: 4px;
  background: var(--adm-mutedbg, #161c24);
  border: 1px solid var(--adm-line5, #232a35);
  color: var(--adm-ink, #ebf0f5);
}
.setup__hint--center { text-align: center; margin: 10px 0 0; font-size: 12px; }
.setup__qr {
  display: grid;
  place-items: center;
  margin: 4px 0 16px;
}
.setup__secret {
  display: flex;
  align-items: center;
  gap: 8px;
}
.setup__secret-text {
  flex: 1;
  min-width: 0;
  padding: 8px 10px;
  border-radius: 8px;
  font-family: var(--font-mono);
  font-size: 12px;
  letter-spacing: 0.06em;
  line-height: 1.6;
  word-break: break-all;
  color: var(--adm-ink, #ebf0f5);
  background: var(--adm-bg, #0b0d11);
  border: 1px solid var(--adm-line5, #232a35);
}
.setup__code {
  height: 44px !important;
  font-family: var(--font-mono) !important;
  font-size: 20px !important;
  letter-spacing: 0.4em;
  text-align: center;
}
.setup__done-block { padding: 4px 0 0; }

@media (max-width: 560px) {
  .setup__badge {
    display: none;
  }
  .setup__links {
    flex-direction: column;
  }
}
</style>
