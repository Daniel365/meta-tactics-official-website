<script setup lang="ts">
/**
 * 沉浸式阅读页：一次只显示一章。
 * 左：专题目录（可收起）  中：正文（衬线、行宽 34em、进度条）  右：本文大纲
 * 键盘：← → 翻章，F 全屏专注，E 背景特效开关（默认关），/ 打开目录
 */
import { applySeriesToChapters, groupChaptersBySeries } from '~/utils/contentGroups'

const route = useRoute()
const router = useRouter()
const slug = route.params.slug as string
const chapterId = computed(() => Number(route.params.id))

type IndexChapter = { id: number; position: number; title: string; chars: number; minutes: number }
type IndexBook = { id: number; slug: string; title: string; subtitle: string; chapterCount: number; minutes: number; chapters: IndexChapter[] }

const { data: books } = await useFetch<IndexBook[]>('/api/wiki/tree', { key: 'wiki-index', default: () => [] })
const book = computed(() => books.value.find((b) => b.slug === slug) ?? null)
if (!book.value && !books.value.length) {
  // SSR 时 index 一定先到；空数组说明库是空的
  throw createError({ statusCode: 404, message: '这个专题不存在', fatal: true })
}

/*
 * 章程 v5 P5 三级目录：旧 wiki/tree 章节没有 series 字段，
 * 从 /api/collections/:slug 拿系列归属映射回来（id 对齐或标题逐位对齐才用，
 * 对不齐/接口未落地/404 一律回落旧平铺，阅读不回归）。
 */
const { data: collection } = await useFetch<any>(
  () => `/api/collections/${encodeURIComponent(slug)}`,
  { key: `collection-${slug}`, default: () => null },
)
const grouped = computed(() => groupChaptersBySeries(
  applySeriesToChapters(book.value?.chapters ?? [], collection.value) as any,
))
const currentSeriesTitle = computed(() =>
  grouped.value.groups.find((g) => g.chapters.some((c) => String(c.id) === String(chapterId.value)))?.title ?? null)

type ChapterFull = { id: number; position: number; title: string; md: string; html: string; outline: { level: number; text: string; id: string }[] }
const { data: payload, pending, error } = await useFetch<{
  book: { id: number; slug: string; title: string; subtitle: string; sourceUrl: string }
  chapter: ChapterFull
  prev: { id: number; title: string } | null
  next: { id: number; title: string } | null
  index: number
  total: number
}>(() => `/api/wiki/books/${encodeURIComponent(slug)}/${chapterId.value}`, { key: () => `chapter-${slug}-${chapterId.value}` })

if (error.value) throw createError({ statusCode: 404, message: '章节不存在', fatal: true })

const idx = computed(() => payload.value?.index ?? 0)
const total = computed(() => payload.value?.total ?? 0)
/* 有系列时按 flat 全合集顺序翻章，系列末章自然衔接下一系列首章；无系列用服务端 prev/next 旧行为 */
const flatIdx = computed(() => grouped.value.flat.findIndex((c) => String(c.id) === String(chapterId.value)))
const prev = computed(() => grouped.value.hasSeries && flatIdx.value >= 0
  ? (flatIdx.value > 0
      ? { id: Number(grouped.value.flat[flatIdx.value - 1]!.id), title: grouped.value.flat[flatIdx.value - 1]!.title }
      : null)
  : (payload.value?.prev ?? null))
const next = computed(() => grouped.value.hasSeries && flatIdx.value >= 0
  ? (flatIdx.value < grouped.value.flat.length - 1
      ? { id: Number(grouped.value.flat[flatIdx.value + 1]!.id), title: grouped.value.flat[flatIdx.value + 1]!.title }
      : null)
  : (payload.value?.next ?? null))
function seriesTitleOfId(id?: number | null) {
  if (!id) return null
  return grouped.value.groups.find((g) => g.chapters.some((c) => String(c.id) === String(id)))?.title ?? null
}
const prevSeriesTitle = computed(() => seriesTitleOfId(prev.value?.id))
const nextSeriesTitle = computed(() => seriesTitleOfId(next.value?.id))
const outline = computed(() => payload.value?.chapter.outline ?? [])

function go(id?: number | null) {
  if (!id) return
  router.push(`/books/${slug}/${id}`)
}

/* 阅读进度：写 localStorage，书架页显示「继续读」 */
watchEffect(() => {
  const ch = payload.value?.chapter
  if (!import.meta.client || !ch) return
  try {
    const all = JSON.parse(localStorage.getItem('wiki:progress') || '{}')
    all[slug] = { id: ch.id, title: ch.title }
    localStorage.setItem('wiki:progress', JSON.stringify(all))
  } catch {}
})

/* 滚动进度 + 大纲高亮 */
const progress = ref(0)
const activeHeading = ref('')
const tocOpen = ref(false)
const focus = ref(false)

function onScroll() {
  const doc = document.documentElement
  const max = doc.scrollHeight - window.innerHeight
  progress.value = max > 0 ? Math.min(1, window.scrollY / max) : 0
  let cur = ''
  for (const o of outline.value) {
    const el = document.getElementById(o.id)
    if (el && el.getBoundingClientRect().top <= 140) cur = o.id
  }
  activeHeading.value = cur
}

function onKey(e: KeyboardEvent) {
  const t = e.target as HTMLElement | null
  if (t && /INPUT|TEXTAREA|SELECT/.test(t.tagName)) return
  if (e.metaKey || e.ctrlKey || e.altKey) return
  if (e.key === 'ArrowLeft' && prev.value) go(prev.value.id)
  else if (e.key === 'ArrowRight' && next.value) go(next.value.id)
  else if (e.key.toLowerCase() === 'f') focus.value = !focus.value
  else if (e.key.toLowerCase() === 'e') toggleEffects()
  else if (e.key === '/') {
    e.preventDefault()
    tocOpen.value = true
  } else if (e.key === 'Escape') {
    tocOpen.value = false
    focus.value = false
  }
}

onMounted(() => {
  window.addEventListener('scroll', onScroll, { passive: true })
  window.addEventListener('keydown', onKey)
  onScroll()
})
onBeforeUnmount(() => {
  window.removeEventListener('scroll', onScroll)
  window.removeEventListener('keydown', onKey)
})
watch(chapterId, () => {
  window.scrollTo({ top: 0 })
  tocOpen.value = false
})

/* 明暗跟着首页那枚太极走：同一枚 cookie，顶栏里也能直接切 */
const { theme, setTheme } = useSiteTheme()
/* 背景特效（全站星网）阅读页默认关，顶栏开关记住选择 */
const { effectsOn, toggleEffects } = useReadingEffects()

const qrOpen = ref(false)

useHead({
  title: computed(() => (payload.value ? `${payload.value.chapter.title} · ${payload.value.book.title}` : '知识库')),
  meta: [{ name: 'description', content: computed(() => payload.value?.book.subtitle || '') }],
})
</script>

<template>
  <main id="top" class="rd" :class="{ 'is-focus': focus }" :data-theme="theme">
    <div class="rd__progress" :style="{ transform: `scaleX(${progress})` }" aria-hidden="true"></div>

    <!-- 顶栏 -->
    <header class="rd-bar">
      <NuxtLink to="/wiki" class="rd-bar__back">← 书架</NuxtLink>
      <span class="rd-bar__book">{{ payload?.book.title }}</span>
      <span class="rd-bar__chapter">{{ idx + 1 }} / {{ total }}</span>
      <span class="rd-bar__spacer" />
      <ThemeTaiji class="rd-bar__theme" :theme="theme" @update:theme="setTheme" />
      <button type="button" class="rd-bar__btn" :aria-pressed="effectsOn" :title="effectsOn ? '关闭背景特效 (E)' : '开启背景特效 (E)'" @click="toggleEffects">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" /><circle cx="12" cy="12" r="2.2" fill="currentColor" /></svg>
        <span>特效</span>
      </button>
      <button type="button" class="rd-bar__btn" :aria-pressed="focus" title="专注模式 (F)" @click="focus = !focus">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" /></svg>
        <span>专注</span>
      </button>
      <button type="button" class="rd-bar__btn rd-bar__btn--toc" @click="tocOpen = true">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h10" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" /></svg>
        <span>目录</span>
      </button>
    </header>

    <div class="rd-grid">
      <!-- 左：专题目录 -->
      <aside class="rd-tree" aria-label="专题目录">
        <p class="rd-tree__kicker">CONTENTS</p>
        <p class="rd-tree__title">{{ book?.title }}</p>
        <p class="rd-tree__meta">{{ book?.chapterCount }} 章 · 约 {{ book?.minutes }} 分钟</p>
        <nav>
          <SeriesToc
            :groups="grouped.groups"
            :current-id="chapterId"
            :href-for="(c) => `/books/${slug}/${c.id}`"
            variant="tree"
          />
        </nav>
        <div class="rd-tree__ring" aria-hidden="true" :style="{ '--p': total ? (idx + 1) / total : 0 }">
          <span>{{ idx + 1 }}</span>
        </div>
      </aside>

      <!-- 中：正文 -->
      <article class="rd-article">
        <p v-if="pending" class="rd-loading">正在翻页…</p>
        <template v-else-if="payload">
          <header class="rd-head">
            <p class="rd-head__kicker">CHAPTER {{ String(idx + 1).padStart(2, '0') }}</p>
            <h1 class="rd-head__title">{{ payload.chapter.title }}</h1>
            <p class="rd-head__meta">
              <span>{{ book?.title }}</span>
              <template v-if="currentSeriesTitle"><span>·</span><span>{{ currentSeriesTitle }}</span></template>
              <span>·</span>
              <span>约 {{ Math.max(1, Math.round((book?.chapters?.[idx]?.chars ?? 0) / 500)) }} 分钟</span>
            </p>
          </header>

          <div class="rd-md" v-html="payload.chapter.html"></div>

          <nav class="rd-pager" aria-label="翻章">
            <button type="button" class="rd-pager__btn" :disabled="!prev" @click="go(prev?.id)">
              <span class="rd-pager__dir">← 上一章<template v-if="prevSeriesTitle && prevSeriesTitle !== currentSeriesTitle"> · {{ prevSeriesTitle }}</template></span>
              <span class="rd-pager__title">{{ prev?.title ?? '已经是第一章' }}</span>
            </button>
            <button type="button" class="rd-pager__btn rd-pager__btn--next" :disabled="!next" @click="go(next?.id)">
              <span class="rd-pager__dir"><template v-if="nextSeriesTitle && nextSeriesTitle !== currentSeriesTitle">{{ nextSeriesTitle }} · </template>下一章 →</span>
              <span class="rd-pager__title">{{ next?.title ?? '这本读完了' }}</span>
            </button>
          </nav>

          <div class="rd-end">
            <p>读完这章，做一下末尾的练习。<br />卡住了？</p>
            <button type="button" class="btn btn--primary" @click="qrOpen = true">加我微信聊聊</button>
          </div>
        </template>
      </article>

      <!-- 右：大纲 -->
      <aside class="rd-outline" aria-label="本文大纲">
        <p class="rd-outline__kicker">ON THIS PAGE</p>
        <nav v-if="outline.length">
          <a
            v-for="o in outline"
            :key="o.id"
            :href="`#${o.id}`"
            class="rd-outline__item"
            :class="[`lv-${o.level}`, { 'is-active': activeHeading === o.id }]"
          >
            {{ o.text }}
          </a>
        </nav>
        <p v-else class="rd-outline__empty">本章没有小标题</p>
      </aside>
    </div>

    <!-- 移动端目录抽屉 -->
    <Transition name="qr">
      <div v-if="tocOpen" class="rd-drawer" role="dialog" aria-modal="true" aria-label="专题目录" @click.self="tocOpen = false">
        <div class="rd-drawer__box">
          <div class="rd-drawer__head">
            <strong>{{ book?.title }}</strong>
            <button type="button" aria-label="关闭" @click="tocOpen = false">×</button>
          </div>
          <SeriesToc
            :groups="grouped.groups"
            :current-id="chapterId"
            :href-for="(c) => `/books/${slug}/${c.id}`"
            variant="drawer"
            @navigate="tocOpen = false"
          />
        </div>
      </div>
    </Transition>

    <Transition name="qr">
      <div v-if="qrOpen" class="qr-modal" role="dialog" aria-modal="true" aria-label="微信二维码" @click.self="qrOpen = false">
        <div class="qr-modal__box">
          <button type="button" class="qr-modal__close" aria-label="关闭" @click="qrOpen = false">×</button>
          <img src="/img/wechat-qr.jpg" alt="微信二维码" />
          <p>打开微信扫一扫</p>
        </div>
      </div>
    </Transition>
  </main>
</template>
