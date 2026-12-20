<script setup lang="ts">
import booksData from '~/data/books.json'

const route = useRoute()
const books = booksData.books
const book = computed(() => books.find((b) => b.slug === route.params.slug))

if (!book.value) {
  throw createError({ statusCode: 404, statusMessage: '书籍不存在' })
}

useHead({
  title: computed(() => book.value?.title || '书籍'),
  meta: [
    { name: 'description', content: computed(() => `${book.value?.title || ''}：${book.value?.subtitle || ''} 共 ${book.value?.chapterCount || 0} 章。`) },
  ],
})

// 飞书预览式大纲：点击平滑定位，滚动时高亮当前章
const activeChapter = ref(0)

function scrollToChapter(index: number) {
  activeChapter.value = index
  document.getElementById(`chapter-${index}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

function onScroll() {
  const chapters = document.querySelectorAll<HTMLElement>('.chapter')
  if (!chapters.length) return
  const navH = document.querySelector('header.nav')?.clientHeight ?? 72
  const line = navH + 140
  let current = 0
  chapters.forEach((el, i) => {
    if (el.getBoundingClientRect().top <= line) current = i
  })
  activeChapter.value = current
}

onMounted(() => {
  window.addEventListener('scroll', onScroll, { passive: true })
  onScroll()
})
onBeforeUnmount(() => window.removeEventListener('scroll', onScroll))
</script>

<template>
  <main v-if="book" id="top" class="book-page">
    <!-- 紧凑标题栏：打开即读，不再用整屏 hero -->
    <section class="book-bar" aria-labelledby="book-title">
      <div class="wrap grid book-bar__inner">
        <NuxtLink class="back-link" to="/">← 返回书库</NuxtLink>
        <div class="book-bar__id">
          <p class="t-label">第 {{ String(book.id).padStart(2, '0') }} 卷 · {{ book.chapterCount }} 章</p>
          <h1 id="book-title">{{ book.title }}</h1>
          <p class="lead">{{ book.subtitle }}</p>
        </div>
        <div class="book-bar__actions">
          <a class="btn btn--secondary" href="#chapter-0">开始阅读</a>
          <a class="btn btn--primary" :href="book.sourceUrl" target="_blank" rel="noopener">查看原文</a>
        </div>
      </div>
    </section>

    <!-- 飞书预览双栏：左章节，右内容 -->
    <section class="book-content" aria-label="正文">
      <div class="wrap grid book-layout">
        <aside class="book-toc" aria-label="章节目录">
          <p class="book-toc__title">目录 <span>{{ book.chapterCount }} 章</span></p>
          <nav>
            <button v-for="(ch, i) in book.chapters" :key="ch.id" type="button"
              class="toc-item" :class="{ 'is-active': activeChapter === i }"
              :aria-current="activeChapter === i ? 'location' : undefined"
              @click="scrollToChapter(i)">
              <span class="toc-item__dot" aria-hidden="true"></span>
              <span class="toc-item__text">{{ ch.title }}</span>
            </button>
          </nav>
        </aside>
        <article class="book-body">
          <section v-for="(ch, i) in book.chapters" :id="`chapter-${i}`" :key="ch.id" class="chapter">
            <h2>{{ ch.title }}</h2>
            <template v-for="(blk, bi) in ch.blocks" :key="bi">
              <h3 v-if="blk.text && /heading/i.test(blk.type)" class="chapter__h3">{{ blk.text }}</h3>
              <p v-else-if="blk.text" class="chapter__p">{{ blk.text }}</p>
              <figure v-if="blk.imgs && blk.imgs.length" class="chapter__figure">
                <img v-for="(img, ii) in blk.imgs" :key="ii" :src="img" :alt="`${ch.title} 配图 ${ii + 1}`" loading="lazy" />
              </figure>
            </template>
            <ContactCard v-if="i === 0 || i === book.chapters.length - 1" variant="inline" :compact="true" />
          </section>
        </article>
      </div>
    </section>
  </main>
</template>
