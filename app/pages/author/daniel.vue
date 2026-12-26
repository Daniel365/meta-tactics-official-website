<script setup lang="ts">
const origin = siteOrigin()
useSeo({ title: 'Daniel', description: 'Daniel，元弈站长，记录 AI 内容创作、产品与增长实践。', canonical_path: '/author/daniel', type: 'profile',
  json_ld: { '@context': 'https://schema.org', '@type': 'Person', name: 'Daniel', url: `${origin}/author/daniel`, worksFor: { '@type': 'Organization', name: '元弈', url: origin } } })
</script>
<template><main class="plain-page"><p><NuxtLink to="/about">← 关于元弈</NuxtLink></p>
<h1>Daniel</h1><p>元弈站长。做 AI 内容创作系统与个人产品，公开记录技术实践、踩坑与复盘；成体系的方法论沉淀在知识库与知识付费合集里。</p>
<h2>最近在写</h2><ul><li><NuxtLink to="/tech">技术分享</NuxtLink></li><li><NuxtLink to="/wiki">知识库</NuxtLink></li></ul>
</main></template>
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
