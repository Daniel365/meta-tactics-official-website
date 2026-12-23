<script setup lang="ts">
/**
 * 重置密码：从邮件链接进来，令牌在 ?token= 上。
 *
 * 两步和初始化一致：设新密码（后端生成新 TOTP 密钥）→ 填动态码确认。
 * 重置会解绑旧验证器——只有邮箱、没有验证器的人不能凭此长期登录。
 */
import { ArrowLeft, ArrowRight, CheckCircle2, Copy, KeyRound, Loader2, ShieldCheck } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { errText } from '~/composables/useAdmin'

definePageMeta({})

const route = useRoute()
const token = computed(() => String(route.query.token ?? ''))

const phase = ref<'form' | 'totp' | 'done' | 'invalid'>('form')
const password = ref('')
const confirm = ref('')
const error = ref('')
const busy = ref(false)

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
const canBegin = computed(() => passwordOk.value && confirmOk.value && !busy.value)
const canComplete = computed(() => /^\d{6}$/.test(code.value.trim()) && !busy.value)

onMounted(() => {
  if (!token.value) phase.value = 'invalid'
})

async function begin() {
  if (!canBegin.value) return
  busy.value = true
  error.value = ''
  try {
    const r = await $fetch<{ setup_token: string; totp_secret: string; otpauth_url: string }>('/api/admin/password/reset', {
      method: 'POST',
      body: { token: token.value, step: 'begin', password: password.value },
    })
    setupToken.value = r.setup_token
    totpSecret.value = r.totp_secret
    otpAuthUri.value = r.otpauth_url
    password.value = ''
    confirm.value = ''
    code.value = ''
    phase.value = 'totp'
  } catch (e: any) {
    error.value = errText(e, '设置失败')
    if (String(error.value).includes('无效或已过期')) phase.value = 'invalid'
  } finally {
    busy.value = false
  }
}

async function complete() {
  if (!canComplete.value) return
  busy.value = true
  error.value = ''
  try {
    await $fetch('/api/admin/password/reset', {
      method: 'POST',
      body: { token: token.value, step: 'complete', setup_token: setupToken.value, totp: code.value.trim() },
    })
    setupToken.value = ''
    totpSecret.value = ''
    otpAuthUri.value = ''
    code.value = ''
    phase.value = 'done'
    setTimeout(() => navigateTo('/admin/profile'), 900)
  } catch (e: any) {
    error.value = errText(e, '确认失败')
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

useHead({ title: '重置密码' })
</script>

<template>
  <div class="auth" data-admin>
    <div class="auth__glow" aria-hidden="true" />
    <div class="auth__card">
      <p class="auth__kicker"><KeyRound class="inline size-3.5" /> RESET PASSWORD</p>
      <h1 class="auth__title">设置新密码</h1>

      <p v-if="phase === 'invalid'" class="auth__lead">
        这个重置链接无效或已过期。请重新在登录页点「忘记密码」申请一封新的。
      </p>
      <p v-else-if="phase === 'form'" class="auth__lead">
        设置新密码。下一步会用验证器重新绑定动态码——重置后旧的验证器就失效了。
      </p>
      <p v-else-if="phase === 'totp'" class="auth__lead">
        用验证器 App 扫描二维码，然后填入显示的 6 位动态码。密钥只显示这一次。
      </p>

      <form v-if="phase === 'form'" class="auth__form" @submit.prevent="begin">
        <div class="auth__field">
          <Label for="reset-password">新密码</Label>
          <Input
            id="reset-password"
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
            10–128 位，同时包含字母和数字。
          </small>
        </div>
        <div class="auth__field">
          <Label for="reset-confirm">确认新密码</Label>
          <Input
            id="reset-confirm"
            v-model="confirm"
            type="password"
            autocomplete="new-password"
            placeholder="再次输入新密码"
            :disabled="busy"
            :aria-invalid="confirm.length > 0 && !confirmOk"
            @input="error = ''"
          />
          <small v-if="confirm && !confirmOk" class="is-err">两次输入的密码不一致。</small>
        </div>

        <p v-if="error" class="auth__err" role="alert">{{ error }}</p>

        <Button type="submit" size="lg" class="auth__submit" :disabled="!canBegin">
          <Loader2 v-if="busy" class="animate-spin" />
          <template v-else>
            下一步：重新绑定动态码
            <ArrowRight />
          </template>
        </Button>
      </form>

      <form v-else-if="phase === 'totp'" class="auth__form" @submit.prevent="complete">
        <div class="auth__qr"><QrCode :value="otpAuthUri" :size="184" /></div>
        <div class="auth__field">
          <Label>手动密钥</Label>
          <div class="auth__secret">
            <code>{{ groupedSecret }}</code>
            <Button type="button" variant="outline" size="sm" @click="copyText(totpSecret)">
              <Copy class="size-3.5" />
              {{ copied || '复制' }}
            </Button>
          </div>
        </div>
        <div class="auth__field">
          <Label for="reset-code"><ShieldCheck class="size-3.5" /> 动态验证码（6 位）</Label>
          <Input
            id="reset-code"
            v-model="code"
            inputmode="numeric"
            autocomplete="one-time-code"
            placeholder="6 位数字"
            maxlength="6"
            class="auth__code"
            :disabled="busy"
            @input="error = ''"
          />
        </div>

        <p v-if="error" class="auth__err" role="alert">{{ error }}</p>

        <Button type="submit" size="lg" class="auth__submit" :disabled="!canComplete">
          <Loader2 v-if="busy" class="animate-spin" />
          <template v-else>
            确认并进入后台
            <ArrowRight />
          </template>
        </Button>
      </form>

      <p v-else-if="phase === 'done'" class="auth__ok">
        <CheckCircle2 class="size-4" />
        密码已重置，正在进入控制台…
      </p>

      <a href="/admin" class="auth__back">
        <ArrowLeft class="size-3.5" />
        返回登录
      </a>
    </div>
  </div>
</template>

<style scoped>
.auth {
  position: relative;
  min-height: 100svh;
  display: grid;
  place-items: center;
  padding: 40px 20px 80px;
  overflow: hidden;
  background: radial-gradient(120% 90% at 50% -10%, var(--adm-surface6, #131820) 0%, var(--adm-bg, #0b0d11) 55%, var(--adm-bg4, #080a0d) 100%);
  color: var(--adm-ink, #ebf0f5);
}
.auth__glow {
  position: absolute;
  width: 620px;
  height: 620px;
  top: -260px;
  right: -180px;
  border-radius: 50%;
  pointer-events: none;
  background: radial-gradient(circle, rgba(255, 77, 46, 0.16), transparent 66%);
}
.auth__card {
  position: relative;
  z-index: 1;
  width: min(450px, 100%);
  padding: 30px 30px 24px;
  border-radius: 16px;
  border: 1px solid var(--adm-line5, #232a35);
  background: color-mix(in oklab, var(--adm-surface2, #0f1319) 86%, transparent);
  backdrop-filter: blur(18px) saturate(1.25);
  -webkit-backdrop-filter: blur(18px) saturate(1.25);
  box-shadow: 0 40px 120px -40px rgba(0, 0, 0, 0.95);
}
.auth__kicker {
  margin: 0 0 8px;
  font-family: var(--font-mono);
  font-size: 10px;
  letter-spacing: 0.16em;
  color: var(--adm-accent, #ff4d2e);
}
.auth__title {
  margin: 0;
  font-family: var(--font-display);
  font-size: 24px;
  font-weight: 600;
  letter-spacing: -0.02em;
}
.auth__lead {
  margin: 8px 0 22px;
  font-size: 13px;
  line-height: 1.75;
  color: var(--adm-ink-muted2, #8e99a8);
}
.auth__form { display: flex; flex-direction: column; gap: 14px; }
.auth__field { display: flex; flex-direction: column; gap: 7px; }
.auth__field :deep(input) { height: 42px; background: var(--adm-bg, #0b0d11); }
.auth__field small { font-size: 11.5px; color: var(--adm-ink-dim3, #67717f); display: flex; align-items: center; gap: 5px; }
.auth__field small.is-ok { color: var(--adm-ok, #4ade80); }
.auth__field small.is-err { color: var(--adm-accent-soft-ink, #ff8a76); }
.auth__err,
.auth__ok {
  display: flex;
  align-items: center;
  gap: 7px;
  margin: 0;
  padding: 9px 12px;
  border-radius: 8px;
  font-size: 12.5px;
  line-height: 1.6;
}
.auth__err {
  color: var(--adm-accent-soft-ink, #ff8a76);
  background: rgba(255, 90, 74, 0.08);
  border: 1px solid rgba(255, 90, 74, 0.22);
}
.auth__ok {
  color: var(--adm-ok, #4ade80);
  background: rgba(74, 222, 128, 0.07);
  border: 1px solid rgba(74, 222, 128, 0.22);
}
.auth__submit { height: 44px; margin-top: 2px; font-weight: 600; }
.auth__qr { display: grid; place-items: center; margin: 2px 0 6px; }
.auth__secret { display: flex; align-items: center; gap: 8px; }
.auth__secret code {
  flex: 1;
  min-width: 0;
  padding: 8px 10px;
  border-radius: 8px;
  font-family: var(--font-mono);
  font-size: 12px;
  letter-spacing: 0.06em;
  word-break: break-all;
  background: var(--adm-bg, #0b0d11);
  border: 1px solid var(--adm-line5, #232a35);
}
.auth__code {
  height: 44px !important;
  font-family: var(--font-mono) !important;
  font-size: 20px !important;
  letter-spacing: 0.4em;
  text-align: center;
}
.auth__back {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-top: 18px;
  font-size: 12.5px;
  color: var(--adm-ink-dim2, #6f7a89);
}
.auth__back:hover { color: var(--adm-accent-soft-ink, #ff8a76); }
</style>
