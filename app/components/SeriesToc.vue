<script setup lang="ts">
/**
 * 章程 v5 P5：三级目录的「系列 → 章」两级渲染（合集标题由各页面自己出）。
 * - 有系列：系列头可折叠（当前章所在系列默认展开，无当前章时展开第一个），
 *   章号用系列内 chapter_no；折叠用 v-show，SSR HTML 里链接齐全。
 * - series_id 全空（旧数据）：只有一个未分组组，不渲染系列头，平铺旧行为。
 * variant 只调密度：toc=合集详情左栏 / tree=阅读页左目录 / shelf=/wiki 书架 / drawer=移动抽屉。
 * 颜色全部走 library.css 的 --kb-* 令牌，明暗自动跟随。
 */
import type { SeriesGroup, TocChapter } from '~/utils/contentGroups'
import { chapter_noLabel } from '~/utils/contentGroups'

const props = withDefaults(defineProps<{
  groups: SeriesGroup[]
  currentId?: number | string | null
  currentSlug?: string | null
  hrefFor: (chapter: TocChapter) => string
  variant?: 'toc' | 'tree' | 'shelf' | 'drawer'
  /** 付费/视频/音频徽标（合集详情开，免费阅读页关） */
  showBadges?: boolean
  /** 整部全付费时不逐章重复挂付费徽标 */
  allPaid?: boolean
}>(), { variant: 'toc', showBadges: false, allPaid: false, currentId: null, currentSlug: null })

const emit = defineEmits<{ navigate: [] }>()

const uid = useId()
const openKeys = ref<Set<string>>(new Set())

function isCurrent(c: TocChapter) {
  if (props.currentSlug) return c.slug === props.currentSlug
  if (props.currentId !== null && props.currentId !== undefined) return String(c.id) === String(props.currentId)
  return false
}

function syncOpen() {
  const next = new Set(openKeys.value)
  const currentGroup = props.groups.find((g) => g.chapters.some(isCurrent))
  if (currentGroup) next.add(currentGroup.key)
  else if (!next.size) {
    const first = props.groups.find((g) => !g.isUngrouped) ?? props.groups[0]
    if (first) next.add(first.key)
  }
  for (const g of props.groups) if (g.isUngrouped) next.add(g.key)
  openKeys.value = next
}
// SSR 首帧就要定好展开态，否则服务端 HTML 全折叠、水合后跳动
syncOpen()
watch(() => [props.currentId, props.currentSlug, props.groups], syncOpen)

function toggle(key: string) {
  const next = new Set(openKeys.value)
  if (next.has(key)) next.delete(key)
  else next.add(key)
  openKeys.value = next
}

function fmtDuration(s: number) {
  if (!s) return ''
  const m = Math.floor(s / 60)
  return m >= 60 ? `${Math.floor(m / 60)} 小时 ${m % 60} 分` : `${m} 分钟`
}
function typeLabel(t: string) {
  return t === 'video' ? '视频' : t === 'audio' ? '音频' : ''
}
</script>

<template>
  <div class="stoc" :class="`stoc--${variant}`">
    <section v-for="g in groups" :key="g.key" class="stoc__group">
      <button
        v-if="!g.isUngrouped"
        type="button"
        class="stoc__head"
        :aria-expanded="openKeys.has(g.key)"
        :aria-controls="`${uid}-${g.key}`"
        @click="toggle(g.key)"
      >
        <span class="stoc__head-main">
          <span class="stoc__head-title">{{ g.title }}</span>
          <span v-if="g.subtitle" class="stoc__head-sub">{{ g.subtitle }}</span>
        </span>
        <span class="stoc__head-count">{{ g.chapters.length }} 章</span>
        <svg class="stoc__chev" :class="{ 'is-open': openKeys.has(g.key) }" width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M6 9l6 6 6-6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" /></svg>
      </button>

      <ol v-show="openKeys.has(g.key)" :id="`${uid}-${g.key}`" class="stoc__list">
        <li v-for="(c, j) in g.chapters" :key="`${g.key}-${c.id}-${j}`">
          <NuxtLink
            :to="hrefFor(c)"
            class="stoc__item"
            :class="{ 'is-active': isCurrent(c) }"
            :aria-current="isCurrent(c) ? 'page' : undefined"
            @click="emit('navigate')"
          >
            <span class="stoc__no">{{ chapter_noLabel(g, c, j) }}</span>
            <span class="stoc__body">
              <span class="stoc__title">{{ c.title }}</span>
              <span v-if="showBadges && (typeLabel(c.type) || (c.effective_access === 'paid' && !allPaid) || c.duration)" class="stoc__sub">
                <span v-if="typeLabel(c.type)" class="stoc__badge">{{ typeLabel(c.type) }}</span>
                <span v-if="c.effective_access === 'paid' && !allPaid" class="stoc__badge stoc__badge--paid">付费</span>
                <span v-if="c.duration" class="stoc__dur">{{ fmtDuration(c.duration) }}</span>
              </span>
            </span>
            <span v-if="c.minutes" class="stoc__min">{{ c.minutes }}′</span>
          </NuxtLink>
        </li>
      </ol>
    </section>
  </div>
</template>

<style scoped>
.stoc { display: flex; flex-direction: column; }
.stoc__group + .stoc__group { margin-top: 6px; }
.stoc__head {
  display: flex; align-items: center; gap: 8px; width: 100%; text-align: left;
  padding: 10px 10px; margin: 0 -10px; border: 0; border-radius: 9px; background: transparent;
  cursor: pointer; color: var(--kb-ink); font-family: "Noto Sans SC", sans-serif;
  transition: background .16s;
}
.stoc__head:hover { background: var(--kb-panel-2); }
.stoc__head-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.stoc__head-title { font: 600 13.5px/1.45 "Noto Sans SC", sans-serif; }
.stoc__head-sub {
  font: 400 11.5px/1.5 "Noto Sans SC", sans-serif; color: var(--kb-muted);
  display: -webkit-box; -webkit-line-clamp: 1; -webkit-box-orient: vertical; overflow: hidden;
}
.stoc__head-count { font: 500 10.5px/1 var(--font-mono); color: var(--kb-muted); white-space: nowrap; }
.stoc__chev { flex: none; color: var(--kb-muted); transition: transform .2s ease; }
.stoc__chev.is-open { transform: rotate(180deg); }
.stoc__list { list-style: none; margin: 0; padding: 0; }
.stoc__item {
  display: grid; grid-template-columns: 26px minmax(0, 1fr) auto; gap: 6px; align-items: baseline;
  padding: 9px 10px; margin: 0 -10px 2px; border-radius: 9px;
  text-decoration: none; transition: background .16s;
}
.stoc__item:hover { background: var(--kb-panel-2); }
.stoc__item.is-active { background: var(--kb-accent-soft); }
.stoc__no { font: 500 11px/1.5 var(--font-mono); color: var(--kb-muted); padding-top: 2px; }
.stoc__item.is-active .stoc__no { color: var(--kb-accent); }
.stoc__body { min-width: 0; display: flex; flex-direction: column; gap: 4px; }
.stoc__title {
  font: 500 13.5px/1.45 "Noto Sans SC", sans-serif; color: var(--kb-ink);
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
}
.stoc__sub { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.stoc__badge {
  font: 600 9.5px/1 "Noto Sans SC", sans-serif; letter-spacing: .4px;
  padding: 3px 6px; border-radius: 4px; color: var(--kb-muted);
  background: var(--kb-panel-2); border: 1px solid var(--kb-line);
}
.stoc__badge--paid { color: var(--kb-accent); background: var(--kb-accent-soft); border-color: transparent; }
.stoc__dur, .stoc__min { font: 500 10.5px/1 var(--font-mono); color: var(--kb-muted); white-space: nowrap; }

/* 阅读页左目录：贴左边线、当前章左边框高亮，和旧 .rd-tree 同语言 */
.stoc--tree .stoc__list { border-left: 1px solid var(--kb-line); }
.stoc--tree .stoc__item {
  grid-template-columns: 22px minmax(0, 1fr) auto; margin: 0 0 1px -1px;
  border-left: 2px solid transparent; border-radius: 0 8px 8px 0;
}
.stoc--tree .stoc__item:hover { background: var(--kb-panel); }
.stoc--tree .stoc__item.is-active { background: var(--kb-panel); border-left-color: var(--kb-accent); }
.stoc--tree .stoc__title { font-weight: 400; color: var(--kb-muted); }
.stoc--tree .stoc__item:hover .stoc__title, .stoc--tree .stoc__item.is-active .stoc__title { color: var(--kb-ink); }
.stoc--tree .stoc__item.is-active .stoc__title { font-weight: 500; }
.stoc--tree .stoc__head { margin: 0; padding: 10px 8px; }
.stoc--tree .stoc__min { display: none; }

/* 书架：行更松、标题 14.5px，和旧 .kb-book__toc 同密度 */
.stoc--shelf { max-width: 640px; margin-top: 22px; }
.stoc--shelf .stoc__item { grid-template-columns: 32px minmax(0, 1fr) auto; gap: 10px; padding: 9px 12px; margin: 0 0 2px -12px; }
.stoc--shelf .stoc__item:hover { background: var(--kb-panel); }
.stoc--shelf .stoc__item:hover .stoc__title { color: var(--kb-accent); }
.stoc--shelf .stoc__title { font: 400 14.5px/1.55 "Noto Sans SC", sans-serif; -webkit-line-clamp: 1; }
.stoc--shelf .stoc__head { margin: 0 0 2px -12px; padding: 10px 12px; width: calc(100% + 12px); }
.stoc--shelf .stoc__head-title { font-size: 14.5px; }

/* 移动抽屉 */
.stoc--drawer .stoc__item { padding: 12px; margin: 0; }
.stoc--drawer .stoc__title { font-weight: 400; font-size: 14px; line-height: 1.5; }
.stoc--drawer .stoc__item.is-active .stoc__title { color: var(--kb-accent); }
.stoc--drawer .stoc__head { margin: 0; }
</style>
