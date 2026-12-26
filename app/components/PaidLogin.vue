<script setup lang="ts">
/**
 * 购买凭证登录：输 user_key → 换签名 cookie → 通知父组件刷新解锁状态。
 * 凭证由管理员在后台手工开通后线下发给买家，这里不做支付。
 */
const emit = defineEmits<{ unlocked: [] }>()

const key = ref('')
const busy = ref(false)
const msg = ref('')
const ok = ref(false)

async function submit() {
  const v = key.value.trim()
  if (!v) { msg.value = '请输入购买凭证'; return }
  busy.value = true; msg.value = ''; ok.value = false
  try {
    await $fetch('/api/paid/login', { method: 'POST', body: { user_key: v } })
    ok.value = true
    msg.value = '已解锁，正在加载…'
    emit('unlocked')
  } catch (e: any) {
    msg.value = e?.data?.message || '凭证无效或未开通'
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <form class="pd-login" @submit.prevent="submit">
    <label class="pd-login__label" for="buyer-key">购买凭证</label>
    <div class="pd-login__row">
      <input
        id="buyer-key"
        v-model="key"
        class="pd-login__input"
        type="text"
        autocomplete="username"
        placeholder="下单时留的邮箱 / 手机号"
        :disabled="busy"
      />
      <button type="submit" class="pd-login__btn" :disabled="busy">
        {{ busy ? '验证中…' : '解锁' }}
      </button>
    </div>
    <p v-if="msg" class="pd-login__msg" :class="{ 'is-ok': ok, 'is-err': !ok }">{{ msg }}</p>
  </form>
</template>
