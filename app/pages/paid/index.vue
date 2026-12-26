<script setup lang="ts">
/**
 * 知识付费门面：付费合集墙。之前只有 /paid/:slug 详情，/paid 本身 404，
 * 首页「知识付费」入口无处可去。这里列已发布付费合集（标题/价格/篇数/简介），
 * 点进详情可试看开头，付费墙与正文下发仍全部由服务端判定。
 * 渠道状态如实展示：未配置不假下单；购买前登录，权益归 user_id。
 */
type Collection = {
  id: number; slug: string; title: string; subtitle: string; cover: string
  kind: string; board: string; access: string; price: number; sort: number
  status: string; post_count: number
}
const { data: raw, pending } = await useFetch<Collection[]>('/api/collections', {
  key: 'paid-collections',
  default: () => [],
})
const { data: channels } = await useFetch<any>('/api/paid/channels', {
  key: 'paid-channels',
  default: () => null,
})
const paid = computed(() =>
  (raw.value ?? []).filter((c) => c.access === 'paid' && c.status === 'published'),
)
const free = computed(() =>
  (raw.value ?? []).filter((c) => c.access !== 'paid' && c.status === 'published'),
)
const totalPosts = computed(() => paid.value.reduce((n, c) => n + (c.post_count || 0), 0))
const anyChannelLive = computed(() =>
  (channels.value?.channels ?? []).some((c: any) => c.available),
)
function yuan(cents: number) {
  return `¥${(cents / 100).toFixed(cents % 100 === 0 ? 0 : 2)}`
}
const { theme, setTheme } = useSiteTheme()
useSeo({
  title: '知识付费',
  description: '付费专题可试看开头，解锁后读全文。',
  canonical_path: '/paid',
})
</script>

<template>
  <main id="top" class="kb" :data-theme="theme">
    <div class="kb__grain" aria-hidden="true"></div>

    <header class="kb-hero">
      <div class="kb-hero__bar">
        <span>
          <NuxtLink to="/" class="kb-back">← 回到名片</NuxtLink>
          <NuxtLink to="/wiki" class="kb-back" style="margin-left: 18px">知识库 →</NuxtLink>
          <NuxtLink to="/tech" class="kb-back" style="margin-left: 18px">技术分享 →</NuxtLink>
        </span>
        <div class="kb-hero__tools">
          <span class="kb-hero__count">{{ paid.length }} 个付费专题 · {{ totalPosts }} 篇</span>
          <AuthEntry entry_source="paid_header" />
          <ThemeTaiji :theme="theme" @update:theme="setTheme" />
        </div>
      </div>

      <h1 class="kb-hero__title">付费专题，<br />先试看再决定。</h1>
      <p class="kb-hero__lead">
        每个专题都能点进去试看开头和完整目录，觉得值再解锁。
        <template v-if="!anyChannelLive">在线支付渠道尚未开通，可先登录收藏，支付开通后在这里购买。</template>
      </p>
      <p class="paid-mine">
        <NuxtLink to="/account" class="kb-back">我的书架 →</NuxtLink>
      </p>
    </header>

    <section class="kb-shelf" aria-label="付费专题列表">
      <p v-if="pending" class="kb-state" style="padding-left: 0">正在加载…</p>
      <div v-else-if="!paid.length" class="paid-empty">
        <p class="paid-empty__title">付费专题正在整理。</p>
        <p class="paid-empty__text">先去<NuxtLink to="/wiki">知识库</NuxtLink>读免费专题。</p>
      </div>

      <ol v-else class="paid-list">
        <li v-for="c in paid" :key="c.id" class="paid-card">
          <NuxtLink :to="`/paid/${c.slug}`" class="paid-card__link">
            <p class="paid-card__meta">
              <span class="pd-badge pd-badge--paid">付费 {{ yuan(c.price) }}</span>
              <span>{{ c.post_count }} 篇</span>
              <span>可试看</span>
            </p>
            <h2 class="paid-card__title">{{ c.title }}</h2>
            <p v-if="c.subtitle" class="paid-card__summary">{{ c.subtitle }}</p>
            <span class="paid-card__more">看目录与试看 →</span>
          </NuxtLink>
        </li>
      </ol>

      <template v-if="free.length">
        <h2 class="paid-free__title">免费精选</h2>
        <ol class="paid-list">
          <li v-for="c in free" :key="c.id" class="paid-card">
            <NuxtLink :to="`/paid/${c.slug}`" class="paid-card__link">
              <p class="paid-card__meta">
                <span class="pd-badge">免费</span>
                <span>{{ c.post_count }} 篇</span>
              </p>
              <h2 class="paid-card__title">{{ c.title }}</h2>
              <p v-if="c.subtitle" class="paid-card__summary">{{ c.subtitle }}</p>
              <span class="paid-card__more">直接读 →</span>
            </NuxtLink>
          </li>
        </ol>
      </template>
    </section>
  </main>
</template>

<style scoped>
.paid-mine { margin: 22px 0 0; }
.paid-list {
  list-style: none; margin: 0; padding: 0;
  display: grid; gap: 14px;
  grid-template-columns: repeat(auto-fill, minmax(min(380px, 100%), 1fr));
}
.paid-card {
  border: 1px solid var(--kb-line); border-radius: 16px; background: var(--kb-panel);
  transition: border-color .18s, transform .18s;
}
.paid-card:hover { border-color: color-mix(in oklab, var(--kb-accent) 45%, transparent); transform: translateY(-2px); }
.paid-card__link { display: block; padding: 24px 26px; text-decoration: none; }
.paid-card__meta {
  display: flex; flex-wrap: wrap; align-items: center; gap: 8px 14px; margin: 0 0 14px;
  font: 500 11px/1 var(--font-mono); letter-spacing: .8px; color: var(--kb-muted);
}
.paid-card__title {
  margin: 0; font: 600 21px/1.4 "Noto Serif SC", serif; color: var(--kb-ink);
}
.paid-card:hover .paid-card__title { color: var(--kb-accent); }
.paid-card__summary {
  margin: 12px 0 0; font: 400 14px/1.75 "Noto Sans SC", sans-serif; color: var(--kb-muted);
  display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden;
}
.paid-card__more { display: inline-block; margin-top: 18px; font: 500 12.5px/1 "Noto Sans SC", sans-serif; color: var(--kb-accent); }
.paid-free__title {
  margin: 44px 0 16px; font: 600 20px/1.4 "Noto Serif SC", serif; color: var(--kb-ink);
}
.paid-empty { max-width: 560px; padding: 48px 0 24px; }
.paid-empty__title { margin: 0 0 12px; font: 600 24px/1.4 "Noto Serif SC", serif; color: var(--kb-ink); }
.paid-empty__text { margin: 0; font: 400 15px/1.8 "Noto Sans SC", sans-serif; color: var(--kb-muted); }
.paid-empty__text a { color: var(--kb-accent); }
</style>
