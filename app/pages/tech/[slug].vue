<script setup lang="ts">
/**
 * 章程 v5 P7：/tech 单篇阅读，复用合集阅读器的正文样式（.rd-md）与付费墙组件。
 * GET /api/posts/:slug 免费给全文、付费只给 preview（服务端判定，前端只画状态）；
 * 上一篇/下一篇按 tech 流水顺序衔接。接口形状兼容 {post:{...}} 与裸对象。
 */
import { normalizePostList, normalizeTechPost } from '~/utils/contentGroups'

const route = useRoute()
const slug = route.params.slug as string

const { data: rawPost, error: postErr, refresh: refreshPost } = await useFetch<any>(
  () => `/api/posts/${encodeURIComponent(slug)}`,
  { key: `post-${slug}`, default: () => null },
)
const post = computed(() => rawPost.value?.post ?? rawPost.value)
if (postErr.value || !post.value?.title) {
  throw createError({ statusCode: 404, message: '这篇不存在', fatal: true })
}
const meta = computed(() => normalizeTechPost(post.value))
/* 免费篇永远不进付费墙（哪怕正文暂时为空）；付费篇认服务端 unlocked 或已下发的正文/媒体源 */
const unlocked = computed(() => meta.value.effective_access !== 'paid'
  || post.value?.unlocked === true
  || !!(post.value?.body || post.value?.media_url || post.value?.media_url))

const bodyHtml = ref('')
const previewHtml = ref('')
async function renderMd(md: string | undefined, target: typeof bodyHtml) {
  if (!md) { target.value = ''; return }
  const { marked } = await import('marked')
  /* breaks:false —— 单换行不再逐行 <br>，避免段落间大片空白（2026-12-25 排版修复） */
  target.value = await marked.parse(md, { gfm: true, breaks: false })
}
/* SSR 首帧就渲染好正文/试看，和付费阅读页同一口径 */
await Promise.all([
  renderMd(unlocked.value ? post.value?.body : undefined, bodyHtml),
  renderMd(post.value?.preview, previewHtml),
])
watch(post, async () => {
  await Promise.all([
    renderMd(unlocked.value ? post.value?.body : undefined, bodyHtml),
    renderMd(post.value?.preview, previewHtml),
  ])
})

/* 流水顺序的上一篇/下一篇（列表接口失败时只是没有翻页，不挡阅读） */
const { data: rawList } = await useFetch<any>('/api/posts', {
  key: 'tech-posts-all',
  query: { board: 'tech' },
  default: () => null,
})
const flow = computed(() => normalizePostList(rawList.value).map(normalizeTechPost))
const flowIdx = computed(() => flow.value.findIndex((p) => p.slug === slug || String(p.id) === slug))
const prev = computed(() => (flowIdx.value > 0 ? flow.value[flowIdx.value - 1] : null))
const next = computed(() => (flowIdx.value >= 0 && flowIdx.value < flow.value.length - 1 ? flow.value[flowIdx.value + 1] : null))

const media_url = computed(() => post.value?.media_url ?? post.value?.media_url ?? '')
const checkoutOptions = computed(() => {
  const opts: { kind: 'collection' | 'post'; id: number; label: string; price_fen: number; entry_token?: string }[] = []
  const entries = post.value?.paywall?.checkout_entries ?? []
  const coll = post.value?.paywall?.collection
  if (coll?.id && coll.price > 0)
    opts.push({
      kind: 'collection', id: coll.id, label: '整部专题', price_fen: coll.price,
      entry_token: entries.find((e: any) => e.intent_type === 'paid_collection')?.entry_token,
    })
  if (post.value?.paywall?.post_price > 0 && post.value?.id)
    opts.push({
      kind: 'post', id: post.value.id, label: '只看这一篇',
      price_fen: post.value.paywall.post_price,
      entry_token: entries.find((e: any) => e.intent_type === 'paid_post')?.entry_token,
    })
  return opts
})
const { theme, setTheme } = useSiteTheme()

const seoOrigin = siteOrigin()
useSeo(() => {
  const p: any = post.value ?? {}
  const title = p.seo_title || p.title || '技术分享'
  const description = p.seo_description || meta.value.summary || ''
  const canonical_path = p.canonical_path || `/tech/${slug}`
  return {
    title, description, canonical_path, type: 'article' as const,
    image: p.social_image || p.cover || '',
    noindex: p.indexable === false || p.indexable === 0,
    json_ld: [articleJsonLd({
      origin: seoOrigin, canonical_path, title, description,
      image: p.social_image || p.cover || '',
      published_at: p.published_at ?? null, updated_at: p.updated_at ?? null,
      is_accessible_for_free: meta.value.effective_access !== 'paid',
    })],
  }
})
</script>

<template>
  <main id="top" class="kb pd tech-read" :data-theme="theme">
    <div class="kb__grain" aria-hidden="true"></div>

    <header class="kb-hero pd-hero">
      <div class="kb-hero__bar">
        <span>
          <NuxtLink to="/tech" class="kb-back">← 技术分享</NuxtLink>
          <NuxtLink to="/wiki" class="kb-back" style="margin-left: 18px">知识库 →</NuxtLink>
        </span>
        <ThemeTaiji :theme="theme" @update:theme="setTheme" />
      </div>

      <p class="pd-kicker">技术分享<template v-if="meta.category_name"> · {{ meta.category_name }}</template></p>
      <h1 class="pd-title">{{ post?.title }}</h1>
      <p v-if="meta.summary" class="pd-sub">{{ meta.summary }}</p>
      <ul class="pd-meta">
        <li v-if="meta.dateLabel">{{ meta.dateLabel }}</li>
        <li v-if="meta.minutes">约 {{ meta.minutes }} 分钟</li>
        <li v-if="meta.effective_access === 'paid'">
          <span class="pd-tag is-paid">付费</span>
        </li>
      </ul>
    </header>

    <div class="pd-grid" style="grid-template-columns: minmax(0, 1fr)">
      <article class="pd-read">
        <div v-if="meta.type !== 'article' && media_url && unlocked" class="pd-media">
          <video v-if="meta.type === 'video'" :src="media_url" controls preload="metadata" class="pd-media__el"></video>
          <audio v-else :src="media_url" controls preload="metadata" class="pd-media__el pd-media__el--audio"></audio>
        </div>

        <template v-if="unlocked">
          <div v-if="bodyHtml" class="rd-md pd-md" v-html="bodyHtml"></div>
          <p v-else-if="meta.type === 'article'" class="pd-empty">这一篇还没有正文。</p>
        </template>
        <template v-else>
          <div v-if="post?.preview" class="rd-md pd-md pd-md--preview" v-html="previewHtml"></div>
          <div class="pd-wall">
            <div class="pd-wall__box">
              <p class="pd-wall__kicker">PAYWALL</p>
              <h3 class="pd-wall__title">解锁这一篇</h3>
              <p class="pd-wall__text">{{ post?.paywall?.hint ?? '登录后购买，权益归账号所有。' }}</p>
              <PaidCheckout :options="checkoutOptions" @unlocked="refreshPost" />
            </div>
          </div>
        </template>

        <nav v-if="prev || next" class="rd-pager" aria-label="翻篇">
          <NuxtLink v-if="prev" :to="prev.href" class="rd-pager__btn" style="text-decoration: none">
            <span class="rd-pager__dir">← 上一篇</span>
            <span class="rd-pager__title">{{ prev.title }}</span>
          </NuxtLink>
          <span v-else />
          <NuxtLink v-if="next" :to="next.href" class="rd-pager__btn rd-pager__btn--next" style="text-decoration: none">
            <span class="rd-pager__dir">下一篇 →</span>
            <span class="rd-pager__title">{{ next.title }}</span>
          </NuxtLink>
        </nav>
      </article>
    </div>
  </main>
</template>
