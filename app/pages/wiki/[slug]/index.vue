<script setup lang="ts">
/**
 * 章程 v5 P5：/wiki 合集详情。
 * 合集 → 系列（可折叠）→ 章 三级目录，左目录 + 右系列概览。
 * 数据优先 GET /api/collections/:slug（series 分组 + 每章 access/type/series_id）；
 * 接口未落地或该 slug 只是旧专题时，回落 /api/wiki/tree 的同名专题平铺渲染；
 * 两边都没有才 404。章节阅读：有 post slug 走合集阅读器（免费/付费同一 reader），
 * 只有旧章节 id 时走 /books 沉浸阅读。
 */
import { groupChaptersBySeries, type TocChapter } from '~/utils/contentGroups'

const route = useRoute()
const slug = route.params.slug as string

/* 知识库不展示知光共创（2026-12-25）：旧链接跳知识付费合集，数据不删 */
const WIKI_HIDDEN_SLUGS = new Set(['zhiguang', 'sop-199', 'operator-plan', 'traffic-basics', 'redbook-series', 'private-domain-manual', 'private-domain-camp', 'redbook-traffic'])
if (WIKI_HIDDEN_SLUGS.has(slug)) {
  await navigateTo('/paid/zhiguang', { redirectCode: 302 })
}

const { data: coll } = await useFetch<any>(
  () => `/api/collections/${encodeURIComponent(slug)}`,
  { key: `collection-${slug}`, default: () => null },
)
const { data: books } = await useFetch<any[]>('/api/wiki/tree', { key: 'wiki-index', default: () => [] })
const book = computed(() => (books.value ?? []).find((b: any) => b.slug === slug) ?? null)

if (!coll.value && !book.value) {
  throw createError({ statusCode: 404, message: '这个合集不存在', fatal: true })
}

const source = computed(() => coll.value ?? book.value)
const grouped = computed(() => groupChaptersBySeries(source.value))
const seriesCount = computed(() => grouped.value.groups.filter((g) => !g.isUngrouped).length)
const chapter_count = computed(() => source.value?.post_count ?? source.value?.chapter_count ?? grouped.value.flat.length)
const minutes = computed(() => source.value?.minutes ?? 0)
const isPaid = computed(() => source.value?.access === 'paid')
const allPaid = computed(() => grouped.value.flat.length > 0
  && grouped.value.flat.every((c) => c.effective_access === 'paid'))

function chapterHref(c: TocChapter) {
  return c.slug ? `/paid/${slug}/${c.slug}` : `/books/${slug}/${c.id}`
}
const firstChapter = computed(() => grouped.value.flat[0] ?? null)
const { theme, setTheme } = useSiteTheme()
const { hasTech } = useHasTechContent()

function yuan(cents: number) {
  return `¥${(cents / 100).toFixed(cents % 100 === 0 ? 0 : 2)}`
}

useSeo(() => ({
  title: source.value?.seo_title || source.value?.title || '知识库',
  description: source.value?.seo_description || source.value?.summary || source.value?.subtitle || '',
  canonical_path: source.value?.canonical_path || `/wiki/${slug}`,
  image: source.value?.social_image || source.value?.cover || '',
  noindex: source.value?.indexable === 0 || source.value?.indexable === false,
}))
</script>

<template>
  <main id="top" class="kb pd" :data-theme="theme">
    <div class="kb__grain" aria-hidden="true"></div>

    <header class="kb-hero pd-hero">
      <div class="kb-hero__bar">
        <span>
          <NuxtLink to="/wiki" class="kb-back">← 知识库</NuxtLink>
          <NuxtLink v-if="hasTech" to="/tech" class="kb-back" style="margin-left: 18px">技术分享 →</NuxtLink>
        </span>
        <ThemeTaiji :theme="theme" @update:theme="setTheme" />
      </div>

      <p class="pd-kicker">知识库 · 合集</p>
      <h1 class="pd-title">{{ source?.title }}</h1>
      <p v-if="source?.subtitle" class="pd-sub">{{ source.subtitle }}</p>

      <ul class="pd-meta">
        <li v-if="seriesCount">{{ seriesCount }} 个系列</li>
        <li>{{ chapter_count }} 章</li>
        <li v-if="minutes">约 {{ minutes }} 分钟</li>
        <li>
          <span class="pd-tag" :class="isPaid ? 'is-paid' : 'is-free'">
            {{ isPaid ? `付费 ${yuan(source?.price ?? 0)}` : '免费' }}
          </span>
        </li>
      </ul>
      <p v-if="source?.summary" class="pd-summary">{{ source.summary }}</p>
      <p v-if="firstChapter" style="margin-top: 26px">
        <NuxtLink :to="chapterHref(firstChapter)" class="btn btn--primary">开始读</NuxtLink>
      </p>
    </header>

    <div class="pd-grid">
      <!-- 左：三级目录（系列折叠 → 章） -->
      <nav class="pd-toc" aria-label="合集目录">
        <p class="pd-toc__kicker">
          目录
          <span v-if="allPaid" class="pd-toc__allpaid">全部需付费解锁</span>
        </p>
        <SeriesToc
          :groups="grouped.groups"
          :href-for="chapterHref"
          variant="toc"
          show-badges
          :all-paid="allPaid"
        />
        <p v-if="!grouped.flat.length" class="pd-empty">这个合集还没有章节。</p>
      </nav>

      <!-- 右：系列概览 -->
      <section class="pd-read" aria-label="系列概览">
        <div v-for="g in grouped.groups" :key="g.key" style="margin-bottom: 40px">
          <h2 v-if="!g.isUngrouped" class="pd-read__title" style="font-size: 22px">{{ g.title }}</h2>
          <p v-if="g.subtitle" class="pd-sub" style="margin-top: 8px">{{ g.subtitle }}</p>
          <p class="pd-read__kicker" style="margin-top: 10px">{{ g.chapters.length }} 章</p>
          <ol class="pd-toc__list">
            <li v-for="(c, j) in g.chapters" :key="`${g.key}-${c.id}-${j}`">
              <NuxtLink :to="chapterHref(c)" class="pd-toc__item">
                <span class="pd-toc__no">{{ String(c.chapter_no ?? j + 1).padStart(2, '0') }}</span>
                <span class="pd-toc__body">
                  <span class="pd-toc__title">{{ c.title }}</span>
                  <span v-if="c.type !== 'article' || (c.effective_access === 'paid' && !allPaid)" class="pd-toc__sub">
                    <span v-if="c.type !== 'article'" class="pd-badge">{{ c.type === 'video' ? '视频' : '音频' }}</span>
                    <span v-if="c.effective_access === 'paid' && !allPaid" class="pd-badge pd-badge--paid">付费</span>
                  </span>
                </span>
              </NuxtLink>
            </li>
          </ol>
        </div>
        <p v-if="isPaid" class="pd-empty">
          这是付费合集，目录与试看公开，解锁后读全文。
          <NuxtLink :to="`/paid/${slug}`" style="color: var(--kb-accent)">去解锁 →</NuxtLink>
        </p>
      </section>
    </div>
  </main>
</template>
