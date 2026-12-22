<script setup lang="ts">
type IndexChapter = { id: number; position: number; title: string; chars: number; minutes: number }
type IndexBook = {
  id: number; slug: string; title: string; subtitle: string; sourceUrl: string
  chapterCount: number; minutes: number; chapters: IndexChapter[]
}

const { data: books, pending } = await useFetch<IndexBook[]>('/api/wiki/tree', { key: 'wiki-index', default: () => [] })

const totalChapters = computed(() => books.value.reduce((n, b) => n + b.chapterCount, 0))
const totalMinutes = computed(() => books.value.reduce((n, b) => n + b.minutes, 0))

/* 搜索：书名 / 副标题 / 章节标题，纯前端过滤，键盘 Cmd+K 聚焦 */
const q = ref('')
const searchEl = ref<HTMLInputElement | null>(null)
const results = computed(() => {
  const k = q.value.trim().toLowerCase()
  if (!k) return []
  const out: { book: IndexBook; chapter: IndexChapter }[] = []
  for (const b of books.value) {
    if (b.title.toLowerCase().includes(k)) {
      b.chapters.slice(0, 2).forEach((c) => out.push({ book: b, chapter: c }))
    }
    for (const c of b.chapters) {
      if (c.title.toLowerCase().includes(k)) out.push({ book: b, chapter: c })
    }
  }
  const seen = new Set<string>()
  return out.filter((r) => {
    const key = `${r.book.id}-${r.chapter.id}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  }).slice(0, 8)
})

/* 阅读进度：记录上次读到的章节，书架上显示「继续读」 */
const progress = ref<Record<string, { id: number; title: string }>>({})
function readProgress() {
  if (!import.meta.client) return
  try {
    progress.value = JSON.parse(localStorage.getItem('wiki:progress') || '{}')
  } catch {
    progress.value = {}
  }
}
onMounted(() => {
  readProgress()
  window.addEventListener('storage', readProgress)
  const onKey = (e: KeyboardEvent) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault()
      searchEl.value?.focus()
    }
  }
  window.addEventListener('keydown', onKey)
  onBeforeUnmount(() => window.removeEventListener('keydown', onKey))
})

/* 进度存在 localStorage 里；库重新导入后章节 id 会变，过期进度要忽略（不然「继续读」会 404） */
function resumeOf(b: IndexBook): IndexChapter | null {
  const p = progress.value[b.slug]
  return p ? (b.chapters.find((c) => c.id === p.id) ?? null) : null
}
function startHref(b: IndexBook) {
  const hit = resumeOf(b) ?? b.chapters[0]
  return `/books/${b.slug}${hit ? `/${hit.id}` : ''}`
}
function startLabel(b: IndexBook) {
  return resumeOf(b) ? '继续读' : '开始读'
}

/* 明暗跟着首页那枚太极走：同一枚 cookie，书架和阅读页都能直接切 */
const { theme, setTheme } = useSiteTheme()

const qrOpen = ref(false)
useHead({
  title: '知识库',
  meta: [{ name: 'description', content: `沉浸式阅读：${books.value.length} 个专题，${totalChapters.value} 章，约 ${totalMinutes.value} 分钟读完。` }],
})
</script>

<template>
  <main id="top" class="kb" :data-theme="theme">
    <div class="kb__grain" aria-hidden="true"></div>

    <!-- 头部 -->
    <header class="kb-hero">
      <div class="kb-hero__bar">
        <NuxtLink to="/" class="kb-back">← 回到名片</NuxtLink>
        <div class="kb-hero__tools">
          <span class="kb-hero__count">
            {{ books.length }} 个专题 · {{ totalChapters }} 章 · 约 {{ totalMinutes }} 分钟
          </span>
          <ThemeTaiji :theme="theme" @update:theme="setTheme" />
        </div>
      </div>

      <h1 class="kb-hero__title">慢慢读，<br />读完就能动手。</h1>
      <p class="kb-hero__lead">
        没有标题党，没有凑字数的章节。每一本都在回答一个具体问题，每章末尾都有能当天做完的练习。
      </p>

      <label class="kb-search">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="11" cy="11" r="7" stroke="currentColor" stroke-width="1.8" /><path d="m20 20-3.6-3.6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" /></svg>
        <input ref="searchEl" v-model="q" type="search" placeholder="搜索章节，比如「选品」「标题」" aria-label="搜索知识库" />
        <kbd>⌘K</kbd>
      </label>
      <ul v-if="q.trim()" class="kb-results">
        <li v-for="r in results" :key="`${r.book.id}-${r.chapter.id}`">
          <NuxtLink :to="`/books/${r.book.slug}/${r.chapter.id}`">
            <span class="kb-results__book">{{ r.book.title }}</span>
            <span class="kb-results__ch">{{ r.chapter.title }}</span>
            <span class="kb-results__min">{{ r.chapter.minutes }} 分钟</span>
          </NuxtLink>
        </li>
        <li v-if="!results.length" class="kb-results__empty">没有匹配。换个词，或者直接翻下面的书架。</li>
      </ul>
    </header>

    <!-- 书架 -->
    <section class="kb-shelf" aria-label="专题">
      <p v-if="pending" class="kb-state">正在加载…</p>
      <p v-else-if="!books.length" class="kb-state">还没有专题。登录 <NuxtLink to="/admin/wiki">后台</NuxtLink> 新建第一本。</p>

      <ol v-else class="kb-list">
        <li v-for="(b, i) in books" :key="b.id" class="kb-book">
          <div class="kb-book__no" aria-hidden="true">{{ String(i + 1).padStart(2, '0') }}</div>

          <div class="kb-book__main">
            <NuxtLink :to="startHref(b)" class="kb-book__title">{{ b.title }}</NuxtLink>
            <p class="kb-book__sub">{{ b.subtitle }}</p>
            <p class="kb-book__meta">
              <span>{{ b.chapterCount }} 章</span>
              <span>约 {{ b.minutes }} 分钟</span>
              <span v-if="resumeOf(b)" class="kb-book__resume">上次读到「{{ resumeOf(b)!.title }}」</span>
            </p>
            <ol class="kb-book__toc">
              <li v-for="(c, j) in b.chapters" :key="c.id">
                <NuxtLink :to="`/books/${b.slug}/${c.id}`">
                  <span class="kb-book__toc-no">{{ String(j + 1).padStart(2, '0') }}</span>
                  <span class="kb-book__toc-title">{{ c.title }}</span>
                  <span class="kb-book__toc-min">{{ c.minutes }}′</span>
                </NuxtLink>
              </li>
            </ol>
          </div>

          <NuxtLink :to="startHref(b)" class="kb-book__cta">
            {{ startLabel(b) }}
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" /></svg>
          </NuxtLink>
        </li>
      </ol>
    </section>

    <!-- 结尾：想聊，扫码 -->
    <footer class="kb-end">
      <p class="kb-end__kicker">END OF THE SHELF</p>
      <h2>读完还卡住？<br />来找我聊。</h2>
      <button type="button" class="btn btn--primary" @click="qrOpen = true">加我微信</button>
    </footer>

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
