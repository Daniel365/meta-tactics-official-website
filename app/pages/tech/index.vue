<script setup lang="ts">
/**
 * 章程 v5 P7：/tech 技术分享 —— 专题门面装单篇流水，不挂合集、只用 category 过滤。
 * 数据 GET /api/posts?board=tech&category=；接口未落地/无内容时给体面空态，
 * 不空白、不报错（导航显隐由 useHasTechContent 按同一接口判定）。
 * 后端若暂未实现 category 过滤，前端按篇目自带分类再兜底过滤一次。
 */
import { normalizeCategories, normalizePostList, normalizeTechPost } from '~/utils/contentGroups'

const route = useRoute()
const router = useRouter()
const category = computed(() => (typeof route.query.category === 'string' ? route.query.category : ''))

const { data: rawPosts, pending } = await useFetch<any>('/api/posts', {
  key: () => `tech-posts-${category.value || 'all'}`,
  query: computed(() => category.value ? { board: 'tech', category: category.value } : { board: 'tech' }),
  default: () => null,
  watch: [category],
})
/* 分类 chips 从未过滤流水推导，否则选中分类后 chips 会缩到只剩当前分类 */
const { data: rawAll } = await useFetch<any>('/api/posts', {
  key: 'tech-posts-all',
  query: { board: 'tech' },
  default: () => null,
})
const { data: rawCategories } = await useFetch<any>('/api/categories', {
  key: 'categories',
  default: () => null,
})

const allPosts = computed(() => normalizePostList(rawPosts.value).map(normalizeTechPost))
const posts = computed(() => {
  if (!category.value) return allPosts.value
  const tagged = allPosts.value.filter((p) => p.categorySlug || p.category_name)
  if (!tagged.length) return allPosts.value // 篇目没带分类信息时信任服务端过滤结果
  return allPosts.value.filter((p) => p.categorySlug === category.value || p.category_name === category.value)
})

/* 分类 chips：接口分类优先，只保留 tech 流水里实际出现过的；接口没有就从篇目里推导 */
const categories = computed(() => {
  const fromApi = normalizeCategories(rawCategories.value)
  const seen = new Map<string, string>()
  for (const p of normalizePostList(rawAll.value).map(normalizeTechPost)) {
    if (p.categorySlug) seen.set(p.categorySlug, p.category_name ?? p.categorySlug)
  }
  if (fromApi.length && seen.size) {
    const hit = fromApi.filter((c) => seen.has(c.slug) || [...seen.values()].includes(c.name))
    if (hit.length) return hit
  }
  if (seen.size) return [...seen.entries()].map(([slug, name]) => ({ slug, name }))
  return fromApi
})

function setCategory(slug: string) {
  router.replace({ query: slug ? { category: slug } : {} })
}

const { theme, setTheme } = useSiteTheme()
useSeo({
  title: '技术分享',
  description: '最近在搞什么：踩坑记录、工具折腾与工程取舍，单篇流水更新。',
  canonical_path: '/tech',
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
          <NuxtLink to="/paid" class="kb-back" style="margin-left: 18px">知识付费 →</NuxtLink>
        </span>
        <div class="kb-hero__tools">
          <span class="kb-hero__count">{{ posts.length }} 篇</span>
          <ThemeTaiji :theme="theme" @update:theme="setTheme" />
        </div>
      </div>

      <h1 class="kb-hero__title">最近在搞什么。</h1>
      <p class="kb-hero__lead">
        不成体系的单篇流水：踩过的坑、折腾的工具、做过的取舍。系统学去知识库，这里看现场。
      </p>

      <nav v-if="categories.length" class="tech-cats" aria-label="按分类过滤">
        <button type="button" class="tech-cat" :class="{ 'is-active': !category }" @click="setCategory('')">全部</button>
        <button
          v-for="c in categories"
          :key="c.slug"
          type="button"
          class="tech-cat"
          :class="{ 'is-active': category === c.slug }"
          @click="setCategory(category === c.slug ? '' : c.slug)"
        >{{ c.name }}</button>
      </nav>
    </header>

    <section class="kb-shelf" aria-label="技术分享列表">
      <p v-if="pending" class="kb-state" style="padding-left: 0">正在加载…</p>
      <div v-else-if="!posts.length" class="tech-empty">
        <p class="tech-empty__title">{{ category ? '这个分类下还没有文章。' : '技术分享正在整理。' }}</p>
        <p class="tech-empty__text">
          <template v-if="category">换个分类看看，或者</template>
          先去<NuxtLink to="/wiki">知识库</NuxtLink>读成体系的专题，这里有新内容时会出现在导航里。
        </p>
        <button v-if="category" type="button" class="btn btn--primary" @click="setCategory('')">看全部</button>
      </div>

      <ol v-else class="tech-list">
        <li v-for="p in posts" :key="p.id" class="tech-card">
          <NuxtLink :to="p.href" class="tech-card__link">
            <p class="tech-card__meta">
              <span v-if="p.category_name" class="tech-card__cat">{{ p.category_name }}</span>
              <span v-if="p.type !== 'article'" class="pd-badge">{{ p.type === 'video' ? '视频' : '音频' }}</span>
              <span v-if="p.effective_access === 'paid'" class="pd-badge pd-badge--paid">付费</span>
              <span v-if="p.dateLabel">{{ p.dateLabel }}</span>
              <span v-if="p.minutes">约 {{ p.minutes }} 分钟</span>
            </p>
            <h2 class="tech-card__title">{{ p.title }}</h2>
            <p v-if="p.summary" class="tech-card__summary">{{ p.summary }}</p>
            <span class="tech-card__more">读这篇 →</span>
          </NuxtLink>
        </li>
      </ol>
    </section>
  </main>
</template>

<style scoped>
/* 令牌复用 library.css --kb-*，与书架/阅读页同一套明暗 */
.tech-cats { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 34px; }
.tech-cat {
  padding: 8px 16px; border-radius: 999px; cursor: pointer;
  border: 1px solid var(--kb-line); background: var(--kb-panel); color: var(--kb-muted);
  font: 500 13px/1 "Noto Sans SC", sans-serif;
  transition: color .16s, border-color .16s, background .16s;
}
.tech-cat:hover { color: var(--kb-ink); border-color: var(--kb-line-strong); }
.tech-cat.is-active { background: var(--kb-accent); border-color: var(--kb-accent); color: var(--kb-accent-ink); }

.tech-list {
  list-style: none; margin: 0; padding: 0;
  display: grid; gap: 14px;
  grid-template-columns: repeat(auto-fill, minmax(min(380px, 100%), 1fr));
}
.tech-card {
  border: 1px solid var(--kb-line); border-radius: 16px; background: var(--kb-panel);
  transition: border-color .18s, transform .18s;
}
.tech-card:hover { border-color: color-mix(in oklab, var(--kb-accent) 45%, transparent); transform: translateY(-2px); }
.tech-card__link { display: block; padding: 24px 26px; text-decoration: none; }
.tech-card__meta {
  display: flex; flex-wrap: wrap; align-items: center; gap: 8px 14px; margin: 0 0 14px;
  font: 500 11px/1 var(--font-mono); letter-spacing: .8px; color: var(--kb-muted);
}
.tech-card__cat { color: var(--kb-accent); font-family: "Noto Sans SC", sans-serif; font-weight: 600; letter-spacing: .4px; }
.tech-card__title {
  margin: 0; font: 600 21px/1.4 "Noto Serif SC", serif; color: var(--kb-ink);
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
}
.tech-card:hover .tech-card__title { color: var(--kb-accent); }
.tech-card__summary {
  margin: 12px 0 0; font: 400 14px/1.75 "Noto Sans SC", sans-serif; color: var(--kb-muted);
  display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden;
}
.tech-card__more { display: inline-block; margin-top: 18px; font: 500 12.5px/1 "Noto Sans SC", sans-serif; color: var(--kb-accent); }

.tech-empty {
  max-width: 560px; padding: 48px 0 24px;
}
.tech-empty__title { margin: 0 0 12px; font: 600 24px/1.4 "Noto Serif SC", serif; color: var(--kb-ink); }
.tech-empty__text { margin: 0 0 24px; font: 400 15px/1.8 "Noto Sans SC", sans-serif; color: var(--kb-muted); }
.tech-empty__text a { color: var(--kb-accent); }
</style>
