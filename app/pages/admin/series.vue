<script setup lang="ts">
import {
  ArrowDown,
  ArrowUp,
  Layers,
  Loader2,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow, TableEmpty } from '@/components/ui/table'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import { toast } from 'vue-sonner'

definePageMeta({ layout: 'admin', middleware: 'admin' })

/* 章程 v5 P6：系列 = 合集下的结构单位（本/专题），不参与付费。
   API 契约 CRUD /api/admin/series；后端并行实现中，这里对返回形态做容错：
   数组或 {items|data|series} 包装、snake_case / camelCase 字段都认。 */
type SeriesStatus = 'draft' | 'published' | 'hidden'
type Series = {
  id: number
  slug: string
  collection_id: number
  title: string
  subtitle: string
  cover: string
  sort: number
  status: SeriesStatus
  post_count: number | null
}
type Collection = { id: number; title: string; slug: string }

const STATUS_META: Record<SeriesStatus, { label: string; cls: string }> = {
  published: { label: '已发布', cls: 'is-live' },
  draft: { label: '草稿', cls: 'is-draft' },
  hidden: { label: '隐藏', cls: 'is-hidden' },
}

function asList(raw: any, keys: string[]): any[] {
  if (Array.isArray(raw)) return raw
  for (const k of keys) if (Array.isArray(raw?.[k])) return raw[k]
  return []
}
function normSeries(r: any): Series {
  const status = ['draft', 'published', 'hidden'].includes(r?.status) ? r.status : 'published'
  const count = r?.post_count ?? r?.post_count ?? r?.chapter_count ?? r?.chapter_count ?? r?.count
  return {
    id: Number(r?.id),
    slug: String(r?.slug ?? ''),
    collection_id: Number(r?.collection_id ?? r?.collection_id ?? r?.collection?.id ?? 0),
    title: String(r?.title ?? ''),
    subtitle: String(r?.subtitle ?? r?.description ?? ''),
    cover: String(r?.cover ?? r?.cover_url ?? r?.coverUrl ?? ''),
    sort: Number(r?.sort ?? 0) || 0,
    status,
    post_count: count == null ? null : Number(count),
  }
}
function normCollection(r: any): Collection {
  return { id: Number(r?.id), title: String(r?.title ?? r?.name ?? ''), slug: String(r?.slug ?? '') }
}

const route = useRoute()
const { data: rawSeries, refresh, status, error } = await useFetch<any>('/api/admin/series', { default: () => [] })
const seriesList = computed<Series[]>(() =>
  asList(rawSeries.value, ['items', 'data', 'series']).map(normSeries).filter((s) => s.id),
)

/* 合集列表：优先后台接口，未就绪时回落公开接口（章程 §7 GET /api/collections） */
const collections = ref<Collection[]>([])
const collectionsReady = ref(false)
async function loadCollections() {
  for (const url of ['/api/admin/collections', '/api/collections']) {
    try {
      const raw = await $fetch<any>(url)
      const list = asList(raw, ['items', 'data', 'collections']).map(normCollection).filter((c) => c.id)
      if (list.length) {
        collections.value = list
        collectionsReady.value = true
        return
      }
    } catch { /* 试下一个 */ }
  }
}
onMounted(loadCollections)

const collection_title = (id: number) => collections.value.find((c) => c.id === id)?.title || (id ? `合集 #${id}` : '—')

/* ---------- 过滤与排序 ---------- */
const filterCollection = ref<string>(
  route.query.collection_id ? String(route.query.collection_id) : 'all',
)
const keyword = ref('')
const bySort = (a: Series, b: Series) => a.sort - b.sort || a.id - b.id
const visible = computed<Series[]>(() => {
  const q = keyword.value.trim().toLowerCase()
  return seriesList.value
    .filter((s) => filterCollection.value === 'all' || s.collection_id === Number(filterCollection.value))
    .filter((s) => !q || s.title.toLowerCase().includes(q) || s.slug.toLowerCase().includes(q))
    .sort((a, b) =>
      filterCollection.value === 'all'
        ? collection_title(a.collection_id).localeCompare(collection_title(b.collection_id), 'zh') || bySort(a, b)
        : bySort(a, b),
    )
})
/** 同合集内的有序组：上下移动只在组内换位 */
const groupOf = (s: Series) => seriesList.value.filter((x) => x.collection_id === s.collection_id).sort(bySort)
const groupIndex = (s: Series) => groupOf(s).findIndex((x) => x.id === s.id)

const publishedCount = computed(() => seriesList.value.filter((s) => s.status === 'published').length)
const totalPosts = computed(() =>
  seriesList.value.some((s) => s.post_count != null)
    ? seriesList.value.reduce((n, s) => n + (s.post_count ?? 0), 0)
    : null,
)

/* ---------- 增删改 ---------- */
const blank = () => ({
  title: '',
  slug: '',
  collection_id: filterCollection.value !== 'all' ? filterCollection.value : 'none',
  subtitle: '',
  cover: '',
  sort: 0,
  status: 'published' as SeriesStatus,
})
const draft = reactive(blank())
const editingId = ref<number | null>(null)
const dialogOpen = ref(false)
const busy = ref(false)
const formError = ref('')
const deleting = ref<Series | null>(null)
const movingId = ref<number | null>(null)

function openNew() {
  Object.assign(draft, blank())
  editingId.value = null
  formError.value = ''
  dialogOpen.value = true
}
function openEdit(s: Series) {
  Object.assign(draft, {
    title: s.title,
    slug: s.slug,
    collection_id: s.collection_id ? String(s.collection_id) : 'none',
    subtitle: s.subtitle,
    cover: s.cover,
    sort: s.sort,
    status: s.status,
  })
  editingId.value = s.id
  formError.value = ''
  dialogOpen.value = true
}

/** 更新：整单先 PUT、局部先 PATCH，404/405 时换另一种方法重试（契约只定 CRUD，容错后端实现差异） */
async function updateSeries(id: number, body: Record<string, unknown>, partial = false) {
  const [first, second] = partial ? ['PATCH', 'PUT'] : ['PUT', 'PATCH']
  try {
    await $fetch(`/api/admin/series/${id}`, { method: first as any, body })
  } catch (e: any) {
    const code = e?.statusCode ?? e?.data?.statusCode ?? e?.response?.status
    if (code !== 404 && code !== 405) throw e
    await $fetch(`/api/admin/series/${id}`, { method: second as any, body })
  }
}

async function submit() {
  if (busy.value) return
  if (!draft.title.trim()) {
    formError.value = '标题不能为空'
    return
  }
  if (draft.collection_id === 'none') {
    formError.value = '请选择所属合集（系列必须挂在一个合集下）'
    return
  }
  busy.value = true
  formError.value = ''
  const body = {
    title: draft.title.trim(),
    slug: draft.slug.trim() || undefined,
    collection_id: Number(draft.collection_id),
    subtitle: draft.subtitle.trim(),
    cover: draft.cover.trim(),
    sort: Number(draft.sort) || 0,
    status: draft.status,
  }
  try {
    if (editingId.value) await updateSeries(editingId.value, body)
    else await $fetch('/api/admin/series', { method: 'POST', body })
    await refresh()
    dialogOpen.value = false
    toast.success(editingId.value ? '已保存' : '已新建系列')
  } catch (e: any) {
    if (e?.statusCode === 401 || e?.data?.statusCode === 401) return navigateTo('/admin')
    formError.value = errText(e)
  } finally {
    busy.value = false
  }
}

async function move(s: Series, dir: -1 | 1) {
  if (movingId.value) return
  const group = groupOf(s)
  const i = group.findIndex((x) => x.id === s.id)
  const j = i + dir
  if (j < 0 || j >= group.length) return
  ;[group[i], group[j]] = [group[j], group[i]]
  movingId.value = s.id
  try {
    /* 组内重排为 10/20/30…，只提交 sort 真的变化的行（存量 sort 可能全为 0） */
    for (let k = 0; k < group.length; k++) {
      const next = (k + 1) * 10
      if (group[k].sort !== next) await updateSeries(group[k].id, { sort: next }, true)
    }
    await refresh()
  } catch (e: any) {
    toast.error('排序失败', { description: errText(e) })
    await refresh()
  } finally {
    movingId.value = null
  }
}

async function confirmDelete() {
  const s = deleting.value
  if (!s) return
  try {
    await $fetch(`/api/admin/series/${s.id}`, { method: 'DELETE' })
    deleting.value = null
    await refresh()
    toast.success(`已删除系列「${s.title}」，其下章节已置空归属、未被删除`)
  } catch (e: any) {
    toast.error('删除失败', { description: errText(e) })
  }
}

/* ---------- 合集编辑（含搜索与分享） ---------- */
const collDialogOpen = ref(false)
const collBusy = ref(false)
const collError = ref('')
const collDetail = ref<any>(null)
const collDraft = reactive({ title: '', slug: '', subtitle: '', summary: '', cover: '', status: 'published' })
const collSeo = reactive({ seo_title: '', seo_description: '', social_image: '', canonical_path: '', indexable: true })
async function openCollectionEdit() {
  if (filterCollection.value === 'all') return
  collError.value = ''
  try {
    const d = await $fetch<any>(`/api/admin/collections/${filterCollection.value}`)
    collDetail.value = d
    Object.assign(collDraft, {
      title: d.title ?? '', slug: d.slug ?? '', subtitle: d.subtitle ?? '',
      summary: d.summary ?? '', cover: d.cover ?? '', status: d.status ?? 'published',
    })
    Object.assign(collSeo, {
      seo_title: d.seo_title ?? '', seo_description: d.seo_description ?? '',
      social_image: d.social_image ?? '', canonical_path: d.canonical_path ?? '',
      indexable: d.indexable !== 0 && d.indexable !== false,
    })
    collDialogOpen.value = true
  } catch (e: any) {
    if (e?.statusCode === 401) return navigateTo('/admin')
    toast.error('加载合集失败')
  }
}
async function submitCollection() {
  if (collBusy.value || !collDetail.value) return
  if (!collDraft.title.trim()) { collError.value = '标题不能为空'; return }
  if (collSeo.canonical_path.trim() && !collSeo.canonical_path.trim().startsWith('/')) {
    collError.value = '规范地址须以 / 开头'; return
  }
  collBusy.value = true
  collError.value = ''
  const d = collDetail.value
  try {
    await $fetch(`/api/admin/collections/${d.id}`, {
      method: 'PUT',
      body: {
        title: collDraft.title.trim(), slug: collDraft.slug.trim() || undefined,
        subtitle: collDraft.subtitle.trim(), summary: collDraft.summary.trim(),
        cover: collDraft.cover.trim(), status: collDraft.status,
        kind: d.kind, board: d.board, access: d.access, price: d.price,
        seo_title: collSeo.seo_title.trim(), seo_description: collSeo.seo_description.trim(),
        social_image: collSeo.social_image.trim(), canonical_path: collSeo.canonical_path.trim(),
        indexable: collSeo.indexable,
      },
    })
    await loadCollections()
    collDialogOpen.value = false
    toast.success('已保存合集')
  } catch (e: any) {
    if (e?.statusCode === 401) return navigateTo('/admin')
    collError.value = e?.data?.message || e?.message || '保存失败'
  } finally { collBusy.value = false }
}

useHead({ title: '后台 · 系列管理' })
</script>

<template>
  <div class="sr">
    <header class="sr-head">
      <div>
        <p class="sr-head__label">SERIES / 系列</p>
        <h1 class="sr-head__title">系列管理</h1>
        <p class="sr-head__lead">合集 → 系列 → 章：系列是目录分组单位（独立简介 / 封面 / 排序），不参与付费。</p>
      </div>
      <Button size="sm" @click="openNew">
        <Plus />
        新建系列
      </Button>
    </header>

    <p v-if="error" class="sr-warn">
      系列接口 <code>/api/admin/series</code> 尚未就绪或加载失败（{{ errText(error) }}），列表暂为空；接口上线后刷新即可。
    </p>

    <div class="sr-stats">
      <div class="sr-stat">
        <span class="sr-stat__icon"><Layers class="size-4" /></span>
        <div>
          <strong>{{ seriesList.length }}</strong>
          <small>系列</small>
        </div>
      </div>
      <div class="sr-stat">
        <span class="sr-stat__icon sr-stat__icon--live"><ArrowUp class="size-4" /></span>
        <div>
          <strong>{{ publishedCount }}</strong>
          <small>已发布</small>
        </div>
      </div>
      <div class="sr-stat">
        <span class="sr-stat__icon"><Layers class="size-4" /></span>
        <div>
          <strong>{{ totalPosts ?? '—' }}</strong>
          <small>已归入系列的章</small>
        </div>
      </div>
    </div>

    <div class="sr-filter">
      <Select v-model="filterCollection">
        <SelectTrigger class="sr-filter__select" aria-label="按合集过滤">
          <SelectValue placeholder="全部合集" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">全部合集</SelectItem>
          <SelectItem v-for="c in collections" :key="c.id" :value="String(c.id)">{{ c.title }}</SelectItem>
        </SelectContent>
      </Select>
      <Input v-model="keyword" class="sr-filter__search" placeholder="搜索系列标题 / 地址" aria-label="搜索系列" />
      <Button v-if="filterCollection !== 'all'" variant="outline" size="sm" @click="openCollectionEdit">
        <Pencil />编辑合集
      </Button>
      <span class="sr-filter__count">{{ visible.length }} 个系列</span>
    </div>

    <div class="sr-table">
      <Table>
        <TableHeader>
          <TableRow class="sr-table__head">
            <TableHead class="w-10">#</TableHead>
            <TableHead>系列</TableHead>
            <TableHead class="w-40">所属合集</TableHead>
            <TableHead class="w-14 text-center">章数</TableHead>
            <TableHead class="w-24">状态</TableHead>
            <TableHead class="w-44 text-right">操作</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <template v-if="status === 'pending'">
            <TableRow v-for="i in 4" :key="i">
              <TableCell colspan="6"><Skeleton class="h-5 w-full" /></TableCell>
            </TableRow>
          </template>
          <TableRow v-for="(s, i) in visible" :key="s.id" class="sr-row">
            <TableCell class="sr-row__no">{{ String(i + 1).padStart(2, '0') }}</TableCell>
            <TableCell>
              <div class="sr-title">
                <img v-if="s.cover" :src="s.cover" alt="" class="sr-cover" />
                <span v-else class="sr-cover sr-cover--empty"><Layers class="size-4" /></span>
                <span class="sr-title__text">
                  <strong>{{ s.title }}</strong>
                  <small>{{ s.subtitle || (s.slug ? `/${s.slug}` : '—') }}</small>
                </span>
              </div>
            </TableCell>
            <TableCell>
              <Badge variant="secondary" class="sr-collection">{{ collection_title(s.collection_id) }}</Badge>
            </TableCell>
            <TableCell class="text-center">
              <Badge variant="secondary" class="sr-count">{{ s.post_count ?? '—' }}</Badge>
            </TableCell>
            <TableCell>
              <span class="sr-status" :class="STATUS_META[s.status].cls">{{ STATUS_META[s.status].label }}</span>
            </TableCell>
            <TableCell>
              <div class="sr-ops">
                <Button
                  variant="ghost" size="icon-xs" aria-label="上移"
                  :disabled="groupIndex(s) <= 0 || movingId === s.id"
                  @click="move(s, -1)"
                >
                  <ArrowUp />
                </Button>
                <Button
                  variant="ghost" size="icon-xs" aria-label="下移"
                  :disabled="groupIndex(s) >= groupOf(s).length - 1 || movingId === s.id"
                  @click="move(s, 1)"
                >
                  <ArrowDown />
                </Button>
                <Button variant="outline" size="xs" @click="openEdit(s)">
                  <Pencil />
                  编辑
                </Button>
                <Button variant="ghost" size="icon-xs" aria-label="删除" @click="deleting = s">
                  <Trash2 />
                </Button>
              </div>
            </TableCell>
          </TableRow>
          <TableEmpty v-if="status !== 'pending' && !visible.length" :colspan="6">
            <div class="sr-empty">
              <p>{{ seriesList.length ? '当前过滤下没有系列。' : '还没有系列。' }}</p>
              <Button size="sm" variant="outline" @click="openNew"><Plus />新建系列</Button>
            </div>
          </TableEmpty>
        </TableBody>
      </Table>
    </div>

    <Dialog v-model:open="dialogOpen">
      <DialogContent class="sr-dialog">
        <DialogHeader>
          <DialogTitle>{{ editingId ? '编辑系列' : '新建系列' }}</DialogTitle>
          <DialogDescription>地址 slug 留空会自动生成；系列只做目录分组，不参与付费。</DialogDescription>
        </DialogHeader>
        <form class="sr-form" @submit.prevent="submit">
          <div class="sr-form__row">
            <div class="sr-form__field">
              <Label>标题</Label>
              <Input v-model="draft.title" maxlength="80" placeholder="共创199销转SOP" required />
            </div>
            <div class="sr-form__field">
              <Label>所属合集</Label>
              <Select v-model="draft.collection_id">
                <SelectTrigger class="sr-form__select" aria-label="所属合集">
                  <SelectValue placeholder="选择合集" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none" disabled>选择合集</SelectItem>
                  <SelectItem v-for="c in collections" :key="c.id" :value="String(c.id)">{{ c.title }}</SelectItem>
                </SelectContent>
              </Select>
              <small v-if="!collectionsReady" class="sr-form__hint">合集列表接口未就绪，暂时无法选择。</small>
            </div>
          </div>
          <div class="sr-form__field">
            <Label>简介</Label>
            <Textarea v-model="draft.subtitle" maxlength="300" rows="3" placeholder="这个系列讲什么、适合谁读" />
          </div>
          <div class="sr-form__field">
            <Label>封面 URL（可选）</Label>
            <div class="sr-form__cover">
              <Input v-model="draft.cover" maxlength="500" placeholder="https://…/cover.jpg" />
              <img v-if="draft.cover" :src="draft.cover" alt="封面预览" class="sr-form__cover-img" />
            </div>
          </div>
          <div class="sr-form__row sr-form__row--3">
            <div class="sr-form__field">
              <Label>地址 slug</Label>
              <Input v-model="draft.slug" maxlength="60" placeholder="sop-199" />
            </div>
            <div class="sr-form__field">
              <Label>排序</Label>
              <Input v-model.number="draft.sort" type="number" step="1" />
            </div>
            <div class="sr-form__field">
              <Label>状态</Label>
              <Select v-model="draft.status">
                <SelectTrigger class="sr-form__select" aria-label="状态">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="published">已发布</SelectItem>
                  <SelectItem value="draft">草稿</SelectItem>
                  <SelectItem value="hidden">隐藏</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <p v-if="formError" class="sr-form__error">{{ formError }}</p>
          <DialogFooter>
            <Button type="button" variant="outline" @click="dialogOpen = false">取消</Button>
            <Button type="submit" :disabled="busy">
              <Loader2 v-if="busy" class="animate-spin" />
              {{ busy ? '保存中…' : '保存' }}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>

    <AdminDialog v-model:open="collDialogOpen" title="编辑合集" description="改地址会自动记录旧地址跳转；付费与板块不在此修改。" size="lg">
      <div class="sr-coll-form">
        <div class="sr-coll-form__row"><Label>标题 *</Label><Input v-model="collDraft.title" maxlength="80" required /></div>
        <div class="sr-coll-form__row"><Label>地址</Label><Input v-model="collDraft.slug" maxlength="60" placeholder="留空按标题生成" /></div>
        <div class="sr-coll-form__row"><Label>副标题</Label><Input v-model="collDraft.subtitle" maxlength="200" /></div>
        <div class="sr-coll-form__row"><Label>摘要</Label><Textarea v-model="collDraft.summary" rows="3" maxlength="500" /></div>
        <div class="sr-coll-form__row"><Label>封面</Label><Input v-model="collDraft.cover" maxlength="500" placeholder="图片地址" /></div>
        <div class="sr-coll-form__row"><Label>状态</Label>
          <Select v-model="collDraft.status"><SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="published">已发布</SelectItem>
              <SelectItem value="draft">草稿</SelectItem>
              <SelectItem value="hidden">隐藏</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <AdminSeoFields v-model="collSeo" />
        <p v-if="collError" class="sr-coll-form__error">{{ collError }}</p>
      </div>
      <template #footer>
        <Button variant="outline" @click="collDialogOpen = false">取消</Button>
        <Button :disabled="collBusy" @click="submitCollection">
          <Loader2 v-if="collBusy" class="animate-spin" />保存
        </Button>
      </template>
    </AdminDialog>

    <AlertDialog :open="!!deleting" @update:open="(v: boolean) => { if (!v) deleting = null }">
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>删除系列「{{ deleting?.title }}」？</AlertDialogTitle>
          <AlertDialogDescription>
            只删系列本身：它下面的{{ deleting?.post_count != null ? ` ${deleting.post_count} ` : '' }}章节不会被删除，
            章节的系列归属将被置空（改为直挂合集根）。系列删除后不可恢复。
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>取消</AlertDialogCancel>
          <AlertDialogAction variant="destructive" @click="confirmDelete">删除系列</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>
</template>

<style scoped>
.sr {
  font-size: 14px;
}
.sr-head {
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
  gap: 24px;
  flex-wrap: wrap;
  padding-bottom: 22px;
  border-bottom: 1px solid var(--adm-line4, #1e252f);
}
.sr-head__label {
  font-family: var(--font-mono);
  font-size: 10px;
  letter-spacing: 0.16em;
  color: var(--adm-accent, #ff4d2e);
}
.sr-head__title {
  margin: 8px 0 0;
  font-family: var(--font-display);
  font-size: 28px;
  font-weight: 600;
  letter-spacing: -0.02em;
  color: var(--adm-ink, #ebf0f5);
}
.sr-head__lead {
  margin: 6px 0 0;
  font-size: 13px;
  color: var(--adm-ink-muted2, #8e99a8);
}
.sr-warn {
  margin-top: 16px;
  padding: 10px 14px;
  border-radius: 9px;
  font-size: 13px;
  line-height: 1.6;
  color: var(--adm-warn, #fbbf24);
  background: rgba(251, 191, 36, 0.07);
  border: 1px solid rgba(251, 191, 36, 0.22);
}
.sr-warn code {
  font-family: var(--font-mono);
  font-size: 12px;
}

.sr-stats {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
  margin-top: 22px;
}
.sr-stat {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 14px 16px;
  border-radius: 11px;
  border: 1px solid var(--adm-line4, #1e252f);
  background: var(--adm-surface, #0d1015);
}
.sr-stat__icon {
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  border-radius: 9px;
  background: var(--adm-active, #161d26);
  color: var(--adm-ink-muted, #a3adbb);
}
.sr-stat__icon--live {
  background: rgba(74, 222, 128, 0.09);
  color: var(--adm-ok, #4ade80);
}
.sr-stat strong {
  display: block;
  font-family: var(--font-display);
  font-size: 22px;
  font-weight: 600;
  line-height: 1;
  color: var(--adm-ink, #ebf0f5);
}
.sr-stat small {
  display: block;
  margin-top: 4px;
  font-size: 11px;
  color: var(--adm-ink-dim3, #67717f);
}

.sr-filter {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  margin-top: 18px;
}
.sr-filter__select {
  width: 200px;
  background: var(--adm-surface, #0d1015);
}
.sr-filter__search {
  width: 240px;
  background: var(--adm-surface, #0d1015);
}
.sr-filter__count {
  font-size: 12px;
  color: var(--adm-ink-dim3, #67717f);
}

.sr-table {
  margin-top: 14px;
  border-radius: 12px;
  border: 1px solid var(--adm-line4, #1e252f);
  background: var(--adm-surface, #0d1015);
  overflow: hidden;
}
.sr-table__head {
  background: var(--adm-surface3, #10141a);
}
.sr-table__head :deep(th) {
  font-family: var(--font-mono);
  font-size: 9.5px;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--adm-ink-dim3, #67717f);
  font-weight: 500;
  padding: 0 14px;
}
.sr-table :deep(td) {
  padding: 12px 14px;
}
.sr-row:hover {
  background: var(--adm-surface4, #10151c);
}
.sr-row__no {
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--adm-ink-dim4, #5c6572);
}
.sr-title {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
}
.sr-cover {
  flex: none;
  width: 44px;
  height: 32px;
  border-radius: 7px;
  object-fit: cover;
  border: 1px solid var(--adm-line4, #1e252f);
}
.sr-cover--empty {
  display: grid;
  place-items: center;
  background: var(--adm-active, #161d26);
  color: var(--adm-ink-dim3, #67717f);
}
.sr-title__text {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
  max-width: 380px;
}
.sr-title__text strong {
  font-size: 14px;
  font-weight: 500;
  color: var(--adm-ink, #ebf0f5);
}
.sr-title__text small {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
  color: var(--adm-ink-dim3, #67717f);
}
.sr-collection,
.sr-count {
  font-size: 11.5px;
}
.sr-count {
  font-family: var(--font-mono);
}
.sr-status {
  font-size: 12.5px;
  color: var(--adm-ink-dim3, #67717f);
}
.sr-status.is-live {
  color: var(--adm-ok, #4ade80);
}
.sr-status.is-hidden {
  color: var(--adm-accent-soft-ink, #ff8a76);
}
.sr-ops {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  align-items: center;
  gap: 4px;
}
.sr-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  padding: 20px 0;
  font-size: 13px;
  color: var(--adm-ink-muted2, #8e99a8);
}

/* ---------- 弹窗 ---------- */
.sr-dialog {
  max-width: 560px !important;
  background: var(--adm-surface3, #10141a) !important;
}
.sr-form {
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.sr-form__row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 12px;
}
.sr-form__row--3 {
  grid-template-columns: minmax(0, 1.2fr) 90px minmax(0, 1fr);
}
.sr-form__field {
  display: flex;
  flex-direction: column;
  gap: 7px;
  min-width: 0;
}
.sr-form__field :deep(label) {
  font-size: 12px;
  color: var(--adm-ink-muted, #a3adbb);
}
.sr-form__field :deep(input),
.sr-form__field :deep(textarea) {
  background: var(--adm-bg, #0b0d11);
  font-size: 14px;
}
.sr-form__select {
  width: 100%;
  background: var(--adm-bg, #0b0d11);
}
.sr-form__hint {
  font-size: 11.5px;
  color: var(--adm-warn, #fbbf24);
}
.sr-form__cover {
  display: flex;
  align-items: center;
  gap: 10px;
}
.sr-form__cover :deep(input) {
  flex: 1;
}
.sr-form__cover-img {
  flex: none;
  width: 64px;
  height: 44px;
  border-radius: 8px;
  object-fit: cover;
  border: 1px solid var(--adm-line4, #1e252f);
}
.sr-coll-form{display:flex;flex-direction:column;gap:14px;font-size:14px}
.sr-coll-form__row{display:flex;flex-direction:column;gap:6px}
.sr-coll-form__row label{font-size:12px;opacity:.75}
.sr-coll-form__row input,.sr-coll-form__row textarea{font-size:14px}
.sr-coll-form__error{color:#e5484d;margin:0}
.sr-form__error {
  padding: 9px 12px;
  border-radius: 8px;
  font-size: 12.5px;
  color: var(--adm-accent-soft-ink, #ff8a76);
  background: rgba(255, 90, 74, 0.08);
  border: 1px solid rgba(255, 90, 74, 0.22);
}

@media (max-width: 760px) {
  .sr-stats {
    grid-template-columns: 1fr;
  }
  .sr-form__row,
  .sr-form__row--3 {
    grid-template-columns: 1fr;
  }
  .sr-filter__select,
  .sr-filter__search {
    width: 100%;
  }
}
</style>
