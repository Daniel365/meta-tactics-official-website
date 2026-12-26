<script setup lang="ts">
import { marked } from 'marked'
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  ArrowUpRight,
  Check,
  Columns2,
  Eye,
  FileText,
  Loader2,
  Pencil,
  Plus,
  Save,
  Trash2,
} from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { toast } from 'vue-sonner'

definePageMeta({ layout: 'admin', middleware: 'admin' })

type ChapterMeta = { id: number; position: number; title: string; chars: number }
type Book = { id: number; slug: string; title: string; subtitle: string; published: number; chapters: ChapterMeta[] }

const route = useRoute()
const id = route.params.id as string
const { data: book, refresh } = await useFetch<Book>(() => `/api/admin/books/${id}`)

const selected = ref<number | null>(null)
const title = ref('')
const md = ref('')
const mode = ref<'split' | 'write' | 'preview'>('split')
const dirty = ref(false)
const saving = ref(false)
const loading = ref(false)
const filter = ref('')
const deleting = ref<ChapterMeta | null>(null)

/* 章程 v5 P6：posts 编辑加合集/系列选择器。系列按所选合集过滤、可空（空 = 直挂合集根）。
   契约：CRUD /api/admin/series，posts 更新支持 series_id。后端并行实现中，加载失败只降级提示、
   不挡正文编辑；保存时只提交真正改过的 collection_id / series_id，未改动的章节保存行为与旧版一致。 */
type CollectionOpt = { id: number; title: string }
type SeriesOpt = { id: number; title: string; collection_id: number; sort: number }
const collections = ref<CollectionOpt[]>([])
const seriesAll = ref<SeriesOpt[]>([])
const seriesReady = ref(false)
const collectionSel = ref('none')
const seriesSel = ref('none')
const loadedCollectionId = ref<number | null>(null)
const loadedSeriesId = ref<number | null>(null)
let suppressDirty = false

function asList(raw: any, keys: string[]): any[] {
  if (Array.isArray(raw)) return raw
  for (const k of keys) if (Array.isArray(raw?.[k])) return raw[k]
  return []
}
const seriesOptions = computed<SeriesOpt[]>(() =>
  collectionSel.value === 'none'
    ? []
    : seriesAll.value
        .filter((s) => s.collection_id === Number(collectionSel.value))
        .sort((a, b) => a.sort - b.sort || a.id - b.id),
)
const metaHint = computed(() => {
  if (!seriesReady.value) return '系列接口未就绪，正文保存不受影响'
  if (collectionSel.value === 'none') return '先选合集，再选系列；系列可空'
  return `${seriesOptions.value.length} 个系列，归属改动随保存生效`
})
function onCollectionChange(v: any) {
  collectionSel.value = String(v)
  if (seriesSel.value !== 'none' && !seriesOptions.value.some((s) => String(s.id) === seriesSel.value)) {
    seriesSel.value = 'none'
  }
}
/** 章节只带 series_id 没带 collection_id 时，从系列反推合集，让选择器能正确回显 */
function applyLoadedMeta() {
  let cid = loadedCollectionId.value
  if (cid == null && loadedSeriesId.value != null) {
    cid = seriesAll.value.find((s) => s.id === loadedSeriesId.value)?.collection_id ?? null
  }
  collectionSel.value = cid != null ? String(cid) : 'none'
  seriesSel.value = loadedSeriesId.value != null ? String(loadedSeriesId.value) : 'none'
}
async function loadMeta() {
  for (const url of ['/api/admin/collections', '/api/collections']) {
    try {
      const raw = await $fetch<any>(url)
      const list = asList(raw, ['items', 'data', 'collections'])
        .map((r: any) => ({ id: Number(r?.id), title: String(r?.title ?? r?.name ?? '') }))
        .filter((c: CollectionOpt) => c.id)
      if (list.length) {
        collections.value = list
        break
      }
    } catch { /* 试下一个 */ }
  }
  try {
    const raw = await $fetch<any>('/api/admin/series')
    seriesAll.value = asList(raw, ['items', 'data', 'series'])
      .map((r: any) => ({
        id: Number(r?.id),
        title: String(r?.title ?? ''),
        collection_id: Number(r?.collection_id ?? r?.collection_id ?? r?.collection?.id ?? 0),
        sort: Number(r?.sort ?? 0) || 0,
      }))
      .filter((s: SeriesOpt) => s.id)
    seriesReady.value = true
    if (selected.value && collectionSel.value === 'none' && loadedSeriesId.value != null) applyLoadedMeta()
  } catch {
    seriesReady.value = false
  }
}
onMounted(loadMeta)

const chapters = computed(() => book.value?.chapters ?? [])
const filtered = computed(() => {
  const q = filter.value.trim().toLowerCase()
  if (!q) return chapters.value
  return chapters.value.filter((c) => c.title.toLowerCase().includes(q))
})
const html = computed(() => {
  if (!md.value) return ''
  const r = new marked.Renderer()
  return marked.parse(md.value, { gfm: true, breaks: true, renderer: r }) as string
})
const stats = computed(() => {
  const chars = md.value.replace(/\s/g, '').length
  return { chars, readMin: Math.max(1, Math.round(chars / 400)) }
})

watch([title, md, collectionSel, seriesSel], () => {
  if (selected.value && !suppressDirty) dirty.value = true
})

/** 未保存就切章：先问一句，避免误丢 */
async function open(chapterId: number) {
  if (chapterId === selected.value) return
  if (dirty.value && !confirm('当前章节有未保存的修改，切换会丢失。继续？')) return
  loading.value = true
  try {
    const full = await $fetch<any>(`/api/admin/books/${id}/chapters/${chapterId}`)
    suppressDirty = true
    selected.value = full.id
    title.value = full.title
    md.value = full.md ?? ''
    const cid = full.collection_id ?? full.collection_id ?? full.collection?.id
    const sid = full.series_id ?? full.series_id ?? full.series?.id
    loadedCollectionId.value = cid == null ? null : Number(cid)
    loadedSeriesId.value = sid == null ? null : Number(sid)
    applyLoadedMeta()
    await nextTick()
    dirty.value = false
    suppressDirty = false
  } catch (e: any) {
    if (e?.statusCode === 401 || e?.data?.statusCode === 401) return navigateTo('/admin')
    toast.error('章节加载失败', { description: errText(e) })
  } finally {
    loading.value = false
  }
}

async function save() {
  if (!selected.value || saving.value) return
  saving.value = true
  try {
    const body: Record<string, unknown> = { title: title.value, md: md.value }
    const nextCollectionId = collectionSel.value === 'none' ? null : Number(collectionSel.value)
    const nextSeriesId = seriesSel.value === 'none' ? null : Number(seriesSel.value)
    /* 只提交改过的归属：posts 更新支持 series_id（可空）；未改动时不带字段，旧保存路径不受影响 */
    if (nextCollectionId !== loadedCollectionId.value) body.collection_id = nextCollectionId
    if (nextSeriesId !== loadedSeriesId.value) body.series_id = nextSeriesId
    await $fetch(`/api/admin/books/${id}/chapters/${selected.value}`, {
      method: 'PUT',
      body,
    })
    loadedCollectionId.value = nextCollectionId
    loadedSeriesId.value = nextSeriesId
    dirty.value = false
    await refresh()
    toast.success('已保存')
  } catch (e: any) {
    toast.error('保存失败', { description: errText(e) })
  } finally {
    saving.value = false
  }
}

async function addChapter() {
  if (dirty.value && !confirm('当前章节有未保存的修改，继续会丢失。继续？')) return
  try {
    const created = await $fetch<{ id: number }>(`/api/admin/books/${id}/chapters`, {
      method: 'POST',
      body: { title: '新章节', md: '' },
    })
    dirty.value = false
    await refresh()
    await open(created.id)
    toast.success('已新增一章')
  } catch (e: any) {
    toast.error('新增失败', { description: errText(e) })
  }
}

async function confirmDelete() {
  const c = deleting.value
  if (!c) return
  try {
    await $fetch(`/api/admin/books/${id}/chapters/${c.id}`, { method: 'DELETE' })
    if (selected.value === c.id) {
      selected.value = null
      title.value = ''
      md.value = ''
      loadedCollectionId.value = null
      loadedSeriesId.value = null
      collectionSel.value = 'none'
      seriesSel.value = 'none'
      dirty.value = false
    }
    deleting.value = null
    await refresh()
    toast.success(`已删除「${c.title}」`)
  } catch (e: any) {
    toast.error('删除失败', { description: errText(e) })
  }
}

async function move(c: ChapterMeta, dir: -1 | 1) {
  const ids = chapters.value.map((x) => x.id)
  const i = ids.indexOf(c.id)
  const j = i + dir
  if (j < 0 || j >= ids.length) return
  ;[ids[i], ids[j]] = [ids[j], ids[i]]
  try {
    await $fetch(`/api/admin/books/${id}/reorder`, { method: 'PUT', body: { order: ids } })
    await refresh()
  } catch (e: any) {
    toast.error('排序失败', { description: errText(e) })
  }
}

/** 正文第一个 # 标题 → 章节名 */
function useHeadingAsTitle() {
  const m = /^#\s+(.+)$/m.exec(md.value)
  if (m) title.value = m[1].trim()
  else toast.info('正文里没有一级标题（# 开头）')
}

function onPaste(e: ClipboardEvent) {
  const text = e.clipboardData?.getData('text/plain') ?? ''
  if (!text) return
  if (!title.value.trim() || title.value === '新章节') {
    const m = /^#\s+(.+)$/m.exec(text)
    if (m) title.value = m[1].trim()
  }
}

function fmtChars(n: number) {
  return n > 999 ? `${(n / 1000).toFixed(1)}k` : String(n)
}

function onKey(e: KeyboardEvent) {
  if ((e.metaKey || e.ctrlKey) && e.key === 's') {
    e.preventDefault()
    save()
  }
}
onMounted(() => window.addEventListener('keydown', onKey))
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))

useHead({ title: computed(() => `后台 · ${book.value?.title ?? '专题'}`) })
</script>

<template>
  <div class="ed">
    <header class="ed-head">
      <div class="ed-head__main">
        <NuxtLink to="/admin/wiki" class="ed-back">
          <ArrowLeft class="size-3.5" />
          全部专题
        </NuxtLink>
        <h1 class="ed-head__title">{{ book?.title ?? '…' }}</h1>
        <p class="ed-head__lead">
          {{ chapters.length }} 章 · 正文是 Markdown，可以直接从飞书 / Notion 粘贴
        </p>
      </div>
      <div class="ed-head__actions">
        <Badge v-if="book" :variant="book.published === 1 ? 'secondary' : 'outline'" class="ed-pub">
          {{ book.published === 1 ? '已发布' : '草稿' }}
        </Badge>
        <Button v-if="book" as="a" :href="`/books/${book.slug}`" target="_blank" variant="outline" size="sm">
          <ArrowUpRight />
          前台预览
        </Button>
        <Button size="sm" @click="addChapter"><Plus />新章节</Button>
      </div>
    </header>

    <div class="ed-grid">
      <!-- 章节列表 -->
      <aside class="ed-list">
        <div class="ed-list__head">
          <p class="ed-list__label">CHAPTERS</p>
          <span class="ed-list__count">{{ chapters.length }}</span>
        </div>
        <div v-if="chapters.length > 8" class="ed-list__search">
          <SearchBox v-model="filter" placeholder="搜索章节" aria-label="搜索章节" />
        </div>
        <ol class="ed-list__items">
          <template v-if="!book">
            <li v-for="i in 4" :key="i" class="ed-list__skeleton"><Skeleton class="h-8 w-full" /></li>
          </template>
          <li
            v-for="c in filtered"
            :key="c.id"
            class="ed-item"
            :class="{ 'is-active': selected === c.id }"
          >
            <button type="button" class="ed-item__main" @click="open(c.id)">
              <span class="ed-item__no">{{ String(c.position + 1).padStart(2, '0') }}</span>
              <span class="ed-item__text">
                <span class="ed-item__title">{{ c.title }}</span>
                <small>{{ fmtChars(c.chars) }} 字</small>
              </span>
            </button>
            <span class="ed-item__ops">
              <Button variant="ghost" size="icon-xs" aria-label="上移" :disabled="c.position === 0" @click="move(c, -1)">
                <ArrowUp />
              </Button>
              <Button variant="ghost" size="icon-xs" aria-label="下移" :disabled="c.position === chapters.length - 1" @click="move(c, 1)">
                <ArrowDown />
              </Button>
              <Button variant="ghost" size="icon-xs" aria-label="删除" @click="deleting = c">
                <Trash2 />
              </Button>
            </span>
          </li>
          <li v-if="book && !chapters.length" class="ed-list__empty">
            还没有章节，点右上「新章节」。
          </li>
          <li v-else-if="book && !filtered.length" class="ed-list__empty">没有匹配「{{ filter }}」的章节。</li>
        </ol>
      </aside>

      <!-- 编辑器 -->
      <section class="ed-doc">
        <template v-if="selected">
          <div class="ed-bar">
            <Input v-model="title" class="ed-bar__title" maxlength="120" placeholder="章节标题" />
            <Tabs :model-value="mode" @update:model-value="(v: any) => (mode = v)">
              <TabsList class="ed-modes">
                <TabsTrigger value="write"><Pencil />写</TabsTrigger>
                <TabsTrigger value="split"><Columns2 />分屏</TabsTrigger>
                <TabsTrigger value="preview"><Eye />预览</TabsTrigger>
              </TabsList>
            </Tabs>
            <Button variant="ghost" size="xs" title="用正文第一个 # 标题作为章节名" @click="useHeadingAsTitle">
              <FileText />
              用 # 标题
            </Button>
            <span class="ed-bar__stats">
              {{ stats.chars }} 字 · 约 {{ stats.readMin }} 分钟
              <em v-if="dirty">· 未保存</em>
              <em v-else-if="md" class="ed-bar__ok"><Check class="size-3" />已保存</em>
            </span>
            <Button size="sm" :disabled="saving || !dirty" @click="save">
              <Loader2 v-if="saving" class="animate-spin" />
              <Save v-else />
              {{ saving ? '保存中…' : '保存' }}
              <kbd class="ed-kbd">⌘S</kbd>
            </Button>
          </div>

          <div class="ed-meta">
            <span class="ed-meta__label">归属</span>
            <Select :model-value="collectionSel" @update:model-value="onCollectionChange">
              <SelectTrigger class="ed-meta__select" aria-label="所属合集">
                <SelectValue placeholder="选择合集（可空）" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">不挂合集</SelectItem>
                <SelectItem v-for="c in collections" :key="c.id" :value="String(c.id)">{{ c.title }}</SelectItem>
              </SelectContent>
            </Select>
            <Select v-model="seriesSel" :disabled="collectionSel === 'none'">
              <SelectTrigger class="ed-meta__select ed-meta__select--series" aria-label="所属系列">
                <SelectValue placeholder="选择系列（可空）" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">不挂系列（直挂合集根）</SelectItem>
                <SelectItem v-for="s in seriesOptions" :key="s.id" :value="String(s.id)">{{ s.title }}</SelectItem>
              </SelectContent>
            </Select>
            <span class="ed-meta__hint">{{ metaHint }}</span>
            <NuxtLink to="/admin/series" class="ed-meta__link">管理系列</NuxtLink>
          </div>

          <div class="ed-panes" :class="`mode-${mode}`">
            <div v-if="loading" class="ed-loading"><Loader2 class="animate-spin size-5" /></div>
            <textarea
              v-if="mode !== 'preview'"
              v-model="md"
              class="ed-write"
              spellcheck="false"
              placeholder="# 章节标题&#10;&#10;把飞书文档复制过来：标题用 # / ##，列表用 - ，引用用 > ，表格用 |。&#10;&#10;也可以直接在后台手写。"
              @paste="onPaste"
            />
            <div v-if="mode !== 'write'" class="ed-preview">
              <div v-if="!md.trim()" class="ed-preview__empty">
                <p>这一章还是空的。</p>
                <span>切到「写」把正文粘进来。</span>
              </div>
              <article v-else class="doc-md" v-html="html" />
            </div>
          </div>
        </template>
        <div v-else class="ed-empty">
          <div class="ed-empty__mark">
            <FileText class="size-5" />
          </div>
          <h2>左边选一章开始编辑</h2>
          <p>或者点右上「新章节」新建一章。粘贴飞书内容时会自动识别 <code># 标题</code>。</p>
          <Button variant="outline" size="sm" @click="addChapter"><Plus />新章节</Button>
        </div>
      </section>
    </div>

    <AlertDialog :open="!!deleting" @update:open="(v: boolean) => { if (!v) deleting = null }">
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>删除章节「{{ deleting?.title }}」？</AlertDialogTitle>
          <AlertDialogDescription>删除后无法恢复。</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>取消</AlertDialogCancel>
          <AlertDialogAction variant="destructive" @click="confirmDelete">删除</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>
</template>

<style scoped>
.ed-head {
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
  gap: 24px;
  flex-wrap: wrap;
  padding-bottom: 18px;
  border-bottom: 1px solid var(--adm-line4, #1e252f);
}
.ed-back {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-family: var(--font-mono);
  font-size: 10px;
  letter-spacing: 0.12em;
  color: var(--adm-ink-dim3, #67717f);
  text-transform: uppercase;
}
.ed-back:hover {
  color: var(--adm-ink, #ebf0f5);
}
.ed-head__title {
  margin: 10px 0 0;
  font-family: var(--font-display);
  font-size: 26px;
  font-weight: 600;
  letter-spacing: -0.02em;
  color: var(--adm-ink, #ebf0f5);
}
.ed-head__lead {
  margin: 6px 0 0;
  font-size: 12.5px;
  color: var(--adm-ink-muted2, #8e99a8);
}
.ed-head__actions {
  display: flex;
  align-items: center;
  gap: 8px;
}
.ed-pub {
  font-size: 11px;
}

.ed-grid {
  display: grid;
  grid-template-columns: 272px minmax(0, 1fr);
  gap: 20px;
  margin-top: 18px;
  align-items: start;
}

/* ---------- 章节列表 ---------- */
.ed-list {
  position: sticky;
  top: 76px;
  display: flex;
  flex-direction: column;
  max-height: calc(100svh - 100px);
  border-radius: 12px;
  border: 1px solid var(--adm-line4, #1e252f);
  background: var(--adm-surface, #0d1015);
  overflow: hidden;
}
.ed-list__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 14px 10px;
  border-bottom: 1px solid var(--adm-line, #1a212b);
}
.ed-list__label {
  font-family: var(--font-mono);
  font-size: 9.5px;
  letter-spacing: 0.16em;
  color: var(--adm-ink-dim3, #67717f);
}
.ed-list__count {
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--adm-ink-muted, #a3adbb);
  padding: 1px 7px;
  border-radius: 999px;
  background: var(--adm-active, #161d26);
}
.ed-list__search {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 10px 10px 4px;
  padding: 2px 4px;
  border-radius: 8px;
  background: var(--adm-bg, #0b0d11);
  border: 1px solid var(--adm-line4, #1e252f);
  color: var(--adm-ink-dim3, #67717f);
}
.ed-list__search input {
  flex: 1;
  min-width: 0;
  height: 28px;
  background: transparent;
  border: 0;
  outline: none;
  box-shadow: none;
  font-size: 12px;
  color: var(--adm-ink, #ebf0f5);
}
.ed-list__search input:focus-visible {
  border-color: transparent;
  box-shadow: none;
}
.ed-list__search button {
  width: 24px;
  height: 24px;
}
.ed-list__items {
  flex: 1;
  overflow: auto;
  padding: 4px 6px 8px;
}
.ed-list__skeleton {
  padding: 6px;
}
.ed-item {
  display: flex;
  align-items: center;
  border-radius: 8px;
  transition: background 0.14s ease;
}
.ed-item:hover {
  background: var(--adm-surface5, #121820);
}
.ed-item.is-active {
  background: var(--adm-active, #161d26);
  box-shadow: inset 2px 0 0 var(--adm-accent, #ff4d2e);
}
.ed-item__main {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: flex-start;
  gap: 9px;
  padding: 8px 10px;
  text-align: left;
}
.ed-item__no {
  flex: none;
  font-family: var(--font-mono);
  font-size: 10px;
  line-height: 1.7;
  color: var(--adm-ink-dim4, #5c6572);
}
.ed-item__text {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.ed-item__title {
  font-size: 12.5px;
  line-height: 1.5;
  color: var(--adm-ink2, #c8d0da);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.ed-item.is-active .ed-item__title {
  color: var(--adm-ink, #ebf0f5);
}
.ed-item__text small {
  font-family: var(--font-mono);
  font-size: 9.5px;
  color: var(--adm-ink-dim4, #5c6572);
}
.ed-item__ops {
  display: none;
  align-items: center;
  padding-right: 4px;
}
.ed-item:hover .ed-item__ops,
.ed-item.is-active .ed-item__ops {
  display: flex;
}
.ed-list__empty {
  padding: 22px 14px;
  font-size: 12px;
  line-height: 1.7;
  color: var(--adm-ink-dim3, #67717f);
}

/* ---------- 编辑器 ---------- */
.ed-doc {
  display: flex;
  flex-direction: column;
  min-height: calc(100svh - 200px);
  border-radius: 12px;
  border: 1px solid var(--adm-line4, #1e252f);
  background: var(--adm-surface, #0d1015);
  overflow: hidden;
}
.ed-bar {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  padding: 10px 14px;
  border-bottom: 1px solid var(--adm-line, #1a212b);
  background: var(--adm-surface3, #10141a);
}
.ed-bar__title {
  flex: 1 1 220px;
  min-width: 160px;
  height: 36px;
  background: transparent;
  border-color: transparent;
  font-family: var(--font-display);
  font-size: 16px;
  font-weight: 600;
  color: var(--adm-ink, #ebf0f5);
}
.ed-bar__title:hover {
  border-color: var(--adm-line4, #1e252f);
}
.ed-bar__title:focus-visible {
  background: var(--adm-bg, #0b0d11);
  border-color: var(--adm-accent, #ff4d2e);
}
.ed-modes {
  height: 34px;
}
.ed-modes :deep(button) {
  padding: 0 10px;
  font-size: 12px;
}
.ed-bar__stats {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-family: var(--font-mono);
  font-size: 10px;
  letter-spacing: 0.04em;
  color: var(--adm-ink-dim3, #67717f);
  white-space: nowrap;
}
.ed-bar__stats em {
  font-style: normal;
  color: var(--adm-warn, #fbbf24);
}
.ed-bar__stats em.ed-bar__ok {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  color: var(--adm-ok, #4ade80);
}
.ed-kbd {
  margin-left: 4px;
  padding: 1px 5px;
  border-radius: 4px;
  font-family: var(--font-mono);
  font-size: 9.5px;
  color: var(--adm-kbd-ink, rgba(255, 255, 255, 0.75));
  background: var(--adm-kbd-bg, rgba(0, 0, 0, 0.22));
  border: 1px solid var(--adm-kbd-line, rgba(255, 255, 255, 0.16));
}

.ed-meta {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  padding: 10px 14px;
  border-bottom: 1px solid var(--adm-line, #1a212b);
  font-size: 14px;
}
.ed-meta__label {
  font-family: var(--font-mono);
  font-size: 10px;
  letter-spacing: 0.14em;
  color: var(--adm-ink-dim3, #67717f);
}
.ed-meta__select {
  width: 200px;
  background: var(--adm-bg, #0b0d11);
}
.ed-meta__select--series {
  width: 240px;
}
.ed-meta__hint {
  font-size: 12px;
  color: var(--adm-ink-dim3, #67717f);
}
.ed-meta__link {
  margin-left: auto;
  font-size: 12.5px;
  color: var(--adm-ink-muted, #a3adbb);
}
.ed-meta__link:hover {
  color: var(--adm-accent-soft-ink, #ff8a76);
}

.ed-panes {
  position: relative;
  display: grid;
  flex: 1;
  min-height: 0;
  height: calc(100svh - 322px);
  min-height: 440px;
}
.ed-panes.mode-split {
  grid-template-columns: 1fr 1fr;
}
.ed-panes.mode-write,
.ed-panes.mode-preview {
  grid-template-columns: 1fr;
}
.ed-loading {
  position: absolute;
  inset: 0;
  z-index: 2;
  display: grid;
  place-items: center;
  background: var(--adm-scrim, rgba(13, 16, 21, 0.6));
  color: var(--adm-accent, #ff4d2e);
}
.ed-write {
  width: 100%;
  height: 100%;
  resize: none;
  border: 0;
  border-right: 1px solid var(--adm-line, #1a212b);
  background: var(--adm-bg, #0b0d11);
  color: var(--adm-ink3, #d8dfe7);
  padding: 22px 26px;
  font-family: var(--font-mono);
  font-size: 13.5px;
  line-height: 1.85;
  outline: none;
}
.ed-panes.mode-write .ed-write {
  border-right: 0;
}
.ed-write::placeholder {
  color: var(--adm-ink-dim5, #4f5866);
}
.ed-preview {
  height: 100%;
  overflow: auto;
  padding: 22px 30px 60px;
}
.ed-preview__empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 100%;
  font-size: 12.5px;
  color: var(--adm-ink-dim3, #67717f);
}
.ed-preview__empty p {
  color: var(--adm-ink-muted, #a3adbb);
  font-size: 14px;
}

.ed-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  flex: 1;
  padding: 60px 24px;
  text-align: center;
}
.ed-empty__mark {
  display: grid;
  place-items: center;
  width: 46px;
  height: 46px;
  border-radius: 12px;
  background: var(--adm-hover, #141a22);
  border: 1px solid var(--adm-line4, #1e252f);
  color: var(--adm-ink-dim3, #67717f);
}
.ed-empty h2 {
  margin: 4px 0 0;
  font-family: var(--font-display);
  font-size: 16px;
  font-weight: 600;
  color: var(--adm-ink, #ebf0f5);
}
.ed-empty p {
  max-width: 360px;
  font-size: 12.5px;
  line-height: 1.7;
  color: var(--adm-ink-dim3, #67717f);
}
.ed-empty code {
  font-family: var(--font-mono);
  color: var(--adm-ink-muted, #a3adbb);
}

@media (max-width: 980px) {
  .ed-grid {
    grid-template-columns: 1fr;
  }
  .ed-list {
    position: static;
    max-height: 300px;
  }
  .ed-panes {
    height: 70svh;
  }
  .ed-panes.mode-split {
    grid-template-columns: 1fr;
  }
  .ed-panes.mode-split .ed-write {
    border-right: 0;
  }
}
</style>
