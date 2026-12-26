<script setup lang="ts">
/**
 * 付费专题阅读页：合集 TOC + 单章阅读 + 付费墙。
 *
 * 三个入口最终都落到这里：
 *   /paid/:slug               → 合集目录页
 *   /paid/:slug/:chapterSlug  → 直接读某一章
 *   /courses/:slug            → 课程（章节即课时，走同一个 reader，只是头部文案不同）
 *
 * 付费判定全部由服务端做：/api/posts/:slug 未解锁时 body 为空、只给 preview，
 * /api/paid/:slug 校验 entitlement 才下发全文。前端只负责把这两种状态画出来。
 */
import { groupChaptersBySeries } from '~/utils/contentGroups'

const route = useRoute()
const slug = route.params.slug as string
const chapterSlug = route.params.chapter as string | undefined

type TocItem = {
  id: number; slug: string; title: string; type: string; chapter_no: number | null
  duration: number; chars: number; effective_access: 'free' | 'paid'; access: string
  series_id?: number | null; series_id?: number | null; series_title?: string | null
}
type CollectionDetail = {
  id: number; slug: string; title: string; subtitle: string; summary: string
  board: string; access: string; price: number; cover: string
  posts: TocItem[]; post_count: number; minutes: number; duration: number
  /** 章程 v5 P5：系列分组（后端未落地时缺失，适配层回落平铺旧行为） */
  series?: { id: number; slug?: string; title: string; subtitle?: string; sort?: number; posts?: TocItem[] }[]
}

const { data: coll, error: collErr } = await useFetch<CollectionDetail>(
  () => `/api/collections/${encodeURIComponent(slug)}`,
  { key: () => `collection-${slug}` },
)
if (collErr.value || !coll.value) throw createError({ statusCode: 404, message: '这个专题不存在', fatal: true })

/* 三级目录：合集 → 系列（可折叠）→ 章；series_id 全空时适配层给单个未分组组 = 旧平铺 */
const grouped = computed(() => groupChaptersBySeries(coll.value as any))
const toc = computed(() => grouped.value.flat as unknown as TocItem[])
const seriesCount = computed(() => grouped.value.groups.filter((g) => !g.isUngrouped).length)
/* 整部都付费时，逐章挂「付费」徽标是噪音 —— 目录头统一提示一次就够了 */
const allPaid = computed(() => toc.value.length > 0 && toc.value.every((c) => c.effective_access === 'paid'))
const isCourse = computed(() => route.path.startsWith('/courses'))

/* 没指定章节就读第一章 */
const current = computed<TocItem | null>(() => {
  if (!chapterSlug) return toc.value[0] ?? null
  return toc.value.find((c) => c.slug === chapterSlug) ?? null
})
if (chapterSlug && !current.value) throw createError({ statusCode: 404, message: '章节不存在', fatal: true })

/* 章节详情：免费给全文；付费未解锁只给 preview + paywall */
type PostDetail = {
  slug: string; title: string; summary: string; type: string
  body: string; media_url: string; preview: string
  unlocked: boolean; effective_access: 'free' | 'paid'; paid_source: 'post' | 'collection' | null
  price: number; duration: number; preview_seconds: number
  chapter_no: number | null
  paywall: null | {
    post_price: number
    collection: null | { id?: number; slug: string; title: string; price: number }
    hint: string
    checkout_entries?: { intent_type: string; collection_id?: string; post_id?: string; entry_token: string }[]
  }
}
const { data: post, error: postErr, refresh: refreshPost } = await useFetch<PostDetail>(
  () => `/api/posts/${encodeURIComponent(current.value!.slug)}`,
  { key: () => `post-${current.value?.slug}`, immediate: !!current.value, watch: [current] },
)
if (postErr.value && current.value) throw createError({ statusCode: 404, message: '文章不存在', fatal: true })

/* 解锁后的全文：只在服务端放行后才拉，避免未购用户请求到完整内容 */
const { data: paidFull, refresh: refreshPaid } = await useFetch<{
  body: string; media_url: string; duration: number
}>(() => `/api/paid/${encodeURIComponent(current.value!.slug)}`, {
  key: () => `paid-${current.value?.slug}`,
  immediate: false,
  server: false,
})

const bodyHtml = ref('')
const previewHtml = ref('')
const unlocked = computed(() => !!post.value?.unlocked || !!paidFull.value)

/* 服务端已给全文（免费或已解锁）→ 直接渲染；否则等 /api/paid 的结果 */
async function renderBody() {
  const md = post.value?.unlocked ? post.value.body : paidFull.value?.body
  if (!md) { bodyHtml.value = ''; return }
  const { marked } = await import('marked')
  bodyHtml.value = await marked.parse(md, { gfm: true, breaks: true })
}

/* 试看片段同样是 markdown，单独渲染，别和全文混用一个 ref */
async function renderPreview() {
  const md = post.value?.preview
  if (!md) { previewHtml.value = ''; return }
  const { marked } = await import('marked')
  previewHtml.value = await marked.parse(md, { gfm: true, breaks: true })
}

/*
 * SSR 首次渲染必须等到 markdown 解析完，否则服务端吐出的 HTML 里这两个块是空的
 * （客户端水合后会补上，但首屏与爬虫看到的是空付费墙）。
 * 所以：setup 里 await 一次；之后翻章 / 解锁用 watch 兜底。
 */
await Promise.all([renderBody(), renderPreview()])
watch([post, paidFull], async () => { await Promise.all([renderBody(), renderPreview()]) })

/* 在线支付档位：整部合集 / 只看这一篇，价格只展示、后端建单时核价 */
const checkoutOptions = computed(() => {
  const opts: { kind: 'collection' | 'post'; id: number; label: string; price_fen: number; entry_token?: string }[] = []
  const entries = post.value?.paywall?.checkout_entries ?? []
  if (post.value?.paywall?.collection && coll.value)
    opts.push({
      kind: 'collection', id: coll.value.id, label: '整部专题',
      price_fen: post.value.paywall.collection.price,
      entry_token: entries.find((e) => e.intent_type === 'paid_collection')?.entry_token,
    })
  if (post.value?.paywall?.post_price && current.value)
    opts.push({
      kind: 'post', id: current.value.id, label: '只看这一篇',
      price_fen: post.value.paywall.post_price,
      entry_token: entries.find((e) => e.intent_type === 'paid_post')?.entry_token,
    })
  return opts
})

/* 登录凭证回来后重新取一次详情，让付费墙即时消失 */
async function onUnlocked() {
  await Promise.all([refreshPost(), refreshPaid()])
  await Promise.all([renderBody(), renderPreview()])
}

/* 翻章：按 flat 全合集顺序，系列末章的下一章自然衔接到下一系列首章 */
const idx = computed(() => (current.value ? toc.value.findIndex((c) => c.id === current.value!.id) : -1))
const prev = computed(() => (idx.value > 0 ? toc.value[idx.value - 1] : null))
const next = computed(() => (idx.value >= 0 && idx.value < toc.value.length - 1 ? toc.value[idx.value + 1] : null))
function series_titleOf(c: TocItem | null | undefined) {
  if (!c) return null
  return grouped.value.groups.find((g) => g.chapters.some((x) => x.id === c.id))?.title ?? null
}
const currentSeries = computed(() => series_titleOf(current.value))
const prevSeries = computed(() => series_titleOf(prev.value))
const nextSeries = computed(() => series_titleOf(next.value))

function chapterHref(c: TocItem) {
  return isCourse.value ? `/courses/${slug}/${c.slug}` : `/paid/${slug}/${c.slug}`
}
const tocHref = (c: any) => chapterHref(c as TocItem)
function go(c?: TocItem | null) {
  if (c) navigateTo(chapterHref(c))
}

/* 键盘翻章，与免费阅读页一致 */
function onKey(e: KeyboardEvent) {
  const t = e.target as HTMLElement | null
  if (t && /INPUT|TEXTAREA|SELECT/.test(t.tagName)) return
  if (e.metaKey || e.ctrlKey || e.altKey) return
  if (e.key === 'ArrowLeft') go(prev.value)
  else if (e.key === 'ArrowRight') go(next.value)
}
onMounted(() => window.addEventListener('keydown', onKey))
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))

const { theme, setTheme } = useSiteTheme()

function fmtDuration(s: number) {
  if (!s) return ''
  const m = Math.floor(s / 60)
  return m >= 60 ? `${Math.floor(m / 60)} 小时 ${m % 60} 分` : `${m} 分钟`
}
function yuan(cents: number) {
  return `¥${(cents / 100).toFixed(cents % 100 === 0 ? 0 : 2)}`
}

const seoOrigin = siteOrigin()
useSeo(() => {
  const c: any = coll.value ?? {}
  const p: any = post.value ?? {}
  if (!chapterSlug) {
    const title = c.seo_title || c.title || '专题'
    const description = c.seo_description || c.summary || c.subtitle || ''
    const canonical_path = c.canonical_path || `/paid/${slug}`
    return {
      title, description, canonical_path,
      image: c.social_image || c.cover || '',
      noindex: c.indexable === 0 || c.indexable === false,
      json_ld: [{
        '@context': 'https://schema.org', '@type': 'CollectionPage', name: title, description,
        url: `${seoOrigin}${canonical_path}`,
        isAccessibleForFree: c.access !== 'paid',
      }],
    }
  }
  const title = p.seo_title || (current.value ? `${current.value.title} · ${c.title}` : (c.title ?? '专题'))
  const description = p.seo_description || p.summary || c.summary || ''
  const canonical_path = p.canonical_path || `/paid/${slug}/${chapterSlug}`
  return {
    title, description, canonical_path, type: 'article' as const,
    image: p.social_image || p.cover || c.social_image || c.cover || '',
    noindex: p.indexable === false || p.indexable === 0,
    json_ld: [articleJsonLd({
      origin: seoOrigin, canonical_path, title, description,
      image: p.social_image || p.cover || c.social_image || c.cover || '',
      published_at: p.published_at ?? null, updated_at: p.updated_at ?? null,
      is_accessible_for_free: p.effective_access !== 'paid',
    })],
  }
})
</script>

<template>
  <main id="top" class="kb pd" :data-theme="theme">
    <div class="kb__grain" aria-hidden="true"></div>

    <header class="kb-hero pd-hero">
      <div class="kb-hero__bar">
        <NuxtLink to="/" class="kb-back">← 回到名片</NuxtLink>
        <div class="pd-hero__actions">
          <NuxtLink to="/paid/mine" class="pd-link">我的已购</NuxtLink>
          <button type="button" class="pd-theme" :aria-label="theme === 'dark' ? '切到浅色' : '切到深色'" @click="setTheme(theme === 'dark' ? 'light' : 'dark')">
            {{ theme === 'dark' ? '☾' : '☀' }}
          </button>
        </div>
      </div>

      <p class="pd-kicker">{{ isCourse ? '课程' : coll?.board === 'knowledge' ? '知识库' : '专题' }}</p>
      <h1 class="pd-title">{{ coll?.title }}</h1>
      <p v-if="coll?.subtitle" class="pd-sub">{{ coll.subtitle }}</p>

      <ul class="pd-meta">
        <li v-if="seriesCount">{{ seriesCount }} 个系列</li>
        <li>{{ coll?.post_count }} {{ isCourse ? '课时' : '章' }}</li>
        <li>约 {{ coll?.minutes }} 分钟</li>
        <li v-if="coll?.duration">{{ fmtDuration(coll.duration) }}</li>
        <li>
          <span class="pd-tag" :class="coll?.access === 'paid' ? 'is-paid' : 'is-free'">
            {{ coll?.access === 'paid' ? `付费 ${yuan(coll.price)}` : '免费' }}
          </span>
        </li>
      </ul>
      <p v-if="coll?.summary" class="pd-summary">{{ coll.summary }}</p>
    </header>

    <div class="pd-grid">
      <!-- 左：目录 -->
      <nav class="pd-toc" aria-label="目录">
        <p class="pd-toc__kicker">
          {{ isCourse ? '课时' : '目录' }}
          <span v-if="allPaid" class="pd-toc__allpaid">全部需付费解锁</span>
        </p>
        <SeriesToc
          :groups="grouped.groups"
          :current-slug="current?.slug"
          :href-for="tocHref"
          variant="toc"
          show-badges
          :all-paid="allPaid"
        />
      </nav>

      <!-- 右：正文 -->
      <article v-if="current" class="pd-read">
        <div class="pd-read__head">
          <p class="pd-read__kicker">
            <template v-if="currentSeries">{{ currentSeries }} · </template>第 {{ (idx + 1) }} 篇 / 共 {{ toc.length }}
          </p>
          <h2 class="pd-read__title">{{ current.title }}</h2>
        </div>

        <!-- 视频 / 音频：解锁后才给源 -->
        <div v-if="current.type !== 'article'" class="pd-media">
          <video
            v-if="current.type === 'video' && (post?.media_url || paidFull?.media_url)"
            :src="post?.media_url || paidFull?.media_url"
            controls
            preload="metadata"
            class="pd-media__el"
          ></video>
          <audio
            v-else-if="current.type === 'audio' && (post?.media_url || paidFull?.media_url)"
            :src="post?.media_url || paidFull?.media_url"
            controls
            preload="metadata"
            class="pd-media__el pd-media__el--audio"
          ></audio>

          <!-- 未解锁：播放器锁定态 -->
          <div v-else class="pd-lock">
            <p class="pd-lock__icon">▷</p>
            <p class="pd-lock__text">
              {{ post?.preview_seconds ? `可试看前 ${fmtDuration(post.preview_seconds)}` : '解锁后播放' }}
            </p>
          </div>
        </div>

        <!-- 已解锁 / 免费：正文 -->
        <template v-if="unlocked">
          <div v-if="bodyHtml" class="rd-md pd-md" v-html="bodyHtml"></div>
          <p v-else-if="current.type === 'article'" class="pd-empty">这一篇还没有正文。</p>
        </template>

        <!-- 付费墙 -->
        <template v-else>
          <div v-if="post?.preview" class="rd-md pd-md pd-md--preview" v-html="previewHtml"></div>
          <div class="pd-wall">
            <div class="pd-wall__box">
              <p class="pd-wall__kicker">PAYWALL</p>
              <h3 class="pd-wall__title">解锁「{{ coll?.title }}」</h3>
              <p class="pd-wall__text">{{ post?.paywall?.hint }}</p>

              <ul v-if="post?.paywall" class="pd-wall__opts">
                <li v-if="post.paywall.collection" class="pd-wall__opt">
                  <span>整部专题</span>
                  <strong>{{ yuan(post.paywall.collection.price) }}</strong>
                </li>
                <li v-if="post.paywall.post_price" class="pd-wall__opt">
                  <span>只看这一篇</span>
                  <strong>{{ yuan(post.paywall.post_price) }}</strong>
                </li>
              </ul>

              <!-- 统一收银台：购买前登录，渠道未开通时禁用明示，不假下单 -->
              <PaidCheckout :options="checkoutOptions" @unlocked="onUnlocked" />
              <p class="pd-wall__note">付款成功后自动解锁，权益归登录账号所有。</p>
            </div>
          </div>
        </template>

        <nav class="rd-pager" aria-label="翻章">
          <button type="button" class="rd-pager__btn" :disabled="!prev" @click="go(prev)">
            <span class="rd-pager__dir">← 上一篇<template v-if="prevSeries && prevSeries !== currentSeries"> · {{ prevSeries }}</template></span>
            <span class="rd-pager__title">{{ prev?.title ?? '已经是第一篇' }}</span>
          </button>
          <button type="button" class="rd-pager__btn rd-pager__btn--next" :disabled="!next" @click="go(next)">
            <span class="rd-pager__dir"><template v-if="nextSeries && nextSeries !== currentSeries">{{ nextSeries }} · </template>下一篇 →</span>
            <span class="rd-pager__title">{{ next?.title ?? '这一部读完了' }}</span>
          </button>
        </nav>
      </article>

      <div v-else class="pd-read pd-read--empty">
        <p>这个专题还没有内容。</p>
      </div>
    </div>
  </main>
</template>
