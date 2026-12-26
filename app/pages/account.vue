
<script setup lang="ts">
import PayButton from '../../packages/shared/payment-ui/PayButton.vue'
const ORDER_STATUS_LABELS: Record<string, string> = {
  pending: '待支付', paid: '已支付', closed: '已关闭', expired: '已过期',
  refunding: '退款中', refunded: '已退款',
}
function yuan(fen: number) { return `¥${(fen / 100).toFixed(2)}` }
const { subject, refresh, logout, isUser } = useIdentity()
const { openAuthDialog } = useAuthDialog()
await refresh()
if (!isUser.value) {
  if (import.meta.client) {
    // 未登录唤起同一登录弹窗，成功后回账号页；取消则留在首页
    void openAuthDialog({ entry_source: 'account' }).then(async (ok) => {
      if (ok) await navigateTo('/account')
    })
    await navigateTo('/')
  } else {
    await navigateTo('/login?redirect=/account')
  }
}
const { data: library } = await useFetch<any>('/api/account/library', { default: () => ({ entitlements: [] }) })
const { data: orders } = await useFetch<any>('/api/account/orders', { default: () => ({ orders: [] }) })
const { data: bookmarks } = await useFetch<any>('/api/account/bookmarks', { default: () => ({ bookmarks: [] }) })
const { data: progress } = await useFetch<any>('/api/account/reading-progress', { default: () => ({ reading_progress: [] }) })
useSeo({ title: '我的账号', canonical_path: '/account', noindex: true })
async function signOut() { await logout(); await navigateTo('/') }
</script>
<template><main class="account-page">
<p><NuxtLink to="/">← 回首页</NuxtLink></p>
<h1>我的账号</h1>
<p v-if="subject.subject_type === 'user'">{{ subject.display_name || subject.email }} · {{ subject.email }}</p>
<div class="account-grid">
<section class="account-card"><h2>我的书架</h2><p v-if="!library.entitlements?.length">还没有已购内容。</p>
<ul><li v-for="e in library.entitlements" :key="e.id"><NuxtLink v-if="e.collection_slug" :to="`/paid/${e.collection_slug}`">{{ e.collection_title }}</NuxtLink><span v-else>{{ e.post_title || '单篇内容' }}</span></li></ul></section>
<section class="account-card"><h2>我的订单</h2><p v-if="!orders.orders?.length">还没有订单。</p>
<ul><li v-for="o in orders.orders" :key="o.biz_order_no">
{{ o.subject }} · {{ ORDER_STATUS_LABELS[o.status] || o.status }}<template v-if="o.is_mock"> · 模拟支付</template> · {{ yuan(o.amount_fen) }} · {{ o.biz_order_no }}
<PayButton v-if="o.status === 'pending'" :intent="{ intent_type: 'resume_order', biz_order_no: o.biz_order_no }" label="继续支付" @result="() => refreshNuxtData()" />
</li></ul></section>
<section class="account-card"><h2>收藏</h2><p v-if="!bookmarks.bookmarks?.length">还没有收藏。</p>
<ul><li v-for="b in bookmarks.bookmarks" :key="b.post_id">{{ b.title || b.post_id }}</li></ul></section>
<section class="account-card"><h2>阅读进度</h2><p v-if="!progress.reading_progress?.length">还没有阅读进度。</p>
<ul><li v-for="r in progress.reading_progress" :key="r.post_id">{{ r.title || r.post_id }} · {{ Math.round((r.progress || 0) * 100) }}%</li></ul></section>
<section class="account-card"><h2>账号安全</h2><p>管理员与普通用户是两套主体；退出后订单与已购不可见。</p>
<button class="auth-btn" @click="signOut">退出登录</button></section>
</div></main></template>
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
