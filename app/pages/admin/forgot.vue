<script setup lang="ts">
/**
 * 忘记密码：填管理员邮箱，后端把一次性重置链接发过去。
 *
 * 不管邮箱存不存在，界面都显示同一句「如果已绑定就会发出」——
 * 后端也是这么做的，避免这里变成管理员账号的枚举探针。
 */
import { ArrowLeft, Loader2, Mail } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { errText } from '~/composables/useAdmin'

definePageMeta({})

const email = ref('')
const busy = ref(false)
const error = ref('')
const sent = ref('')

async function submit() {
  if (busy.value || !email.value.trim()) return
  busy.value = true
  error.value = ''
  sent.value = ''
  try {
    const r = await $fetch<{ message: string }>('/api/admin/password/request', {
      method: 'POST',
      body: { email: email.value.trim() },
    })
    sent.value = r.message
  } catch (e: any) {
    error.value = errText(e, '发送失败，请稍后再试')
  } finally {
    busy.value = false
  }
}

useHead({ title: '找回密码' })
</script>

<template>
  <div class="auth" data-admin>
    <div class="auth__glow" aria-hidden="true" />
    <div class="auth__card">
      <p class="auth__kicker"><Mail class="inline size-3.5" /> PASSWORD RESET</p>
      <h1 class="auth__title">找回后台密码</h1>
      <p class="auth__lead">
        填写初始化时绑定的邮箱号，我们会发一封含重置链接的邮件。
        链接 30 分钟内有效、只能用一次；改完密码后需要重新绑定动态验证码。
      </p>

      <form class="auth__form" @submit.prevent="submit">
        <div class="auth__field">
          <Label for="forgot-email">邮箱号</Label>
          <Input
            id="forgot-email"
            v-model="email"
            type="email"
            autocomplete="email"
            placeholder="you@example.com"
            :disabled="busy"
            @input="error = ''"
          />
        </div>

        <p v-if="error" class="auth__err" role="alert">{{ error }}</p>
        <p v-if="sent" class="auth__ok" role="status">{{ sent }}</p>

        <Button type="submit" size="lg" class="auth__submit" :disabled="busy || !email.trim()">
          <Loader2 v-if="busy" class="animate-spin" />
          <template v-else>发送重置链接</template>
        </Button>
      </form>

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
  width: min(430px, 100%);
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
.auth__err,
.auth__ok {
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
