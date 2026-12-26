<script setup lang="ts">
import {
  ArrowUpRight,
  BookOpen,
  FileText,
  Loader2,
  MoreHorizontal,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Switch } from '@/components/ui/switch'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow, TableEmpty } from '@/components/ui/table'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { toast } from 'vue-sonner'

definePageMeta({ layout: 'admin', middleware: 'admin' })

type Book = {
  id: number
  slug: string
  title: string
  subtitle: string
  source_url: string
  published: number
  chapter_count: number
}
const { data: books, refresh, status } = await useFetch<Book[]>('/api/admin/books', { default: () => [] })

const draft = reactive({ title: '', subtitle: '', slug: '', source_url: '', published: true })
const editingId = ref<number | null>(null)
const dialogOpen = ref(false)
const busy = ref(false)
const formError = ref('')
const deleting = ref<Book | null>(null)

const publishedCount = computed(() => books.value.filter((b) => b.published === 1).length)
const totalChapters = computed(() => books.value.reduce((n, b) => n + (b.chapter_count || 0), 0))

function openNew() {
  Object.assign(draft, { title: '', subtitle: '', slug: '', source_url: '', published: true })
  editingId.value = null
  formError.value = ''
  dialogOpen.value = true
}
function openEdit(b: Book) {
  Object.assign(draft, { title: b.title, subtitle: b.subtitle, slug: b.slug, source_url: b.source_url, published: b.published === 1 })
  editingId.value = b.id
  formError.value = ''
  dialogOpen.value = true
}

async function submit() {
  if (busy.value) return
  if (!draft.title.trim()) {
    formError.value = '标题不能为空'
    return
  }
  busy.value = true
  formError.value = ''
  const body = { ...draft, slug: draft.slug || undefined }
  try {
    if (editingId.value) await $fetch(`/api/admin/books/${editingId.value}`, { method: 'PUT', body })
    else await $fetch('/api/admin/books', { method: 'POST', body })
    await refresh()
    dialogOpen.value = false
    toast.success(editingId.value ? '已保存' : '已新建专题')
  } catch (e: any) {
    if (e?.statusCode === 401 || e?.data?.statusCode === 401) return navigateTo('/admin')
    formError.value = errText(e)
  } finally {
    busy.value = false
  }
}

async function toggle(b: Book, on: boolean) {
  const prev = b.published
  b.published = on ? 1 : 0
  try {
    await $fetch(`/api/admin/books/${b.id}`, { method: 'PATCH', body: { published: on } })
    await refresh()
    toast.success(`《${b.title}》已${on ? '发布' : '转为草稿'}`)
  } catch (e: any) {
    b.published = prev
    toast.error('状态更新失败', { description: errText(e) })
  }
}

async function confirmDelete() {
  const b = deleting.value
  if (!b) return
  try {
    await $fetch(`/api/admin/books/${b.id}`, { method: 'DELETE' })
    deleting.value = null
    await refresh()
    toast.success(`已删除《${b.title}》`)
  } catch (e: any) {
    toast.error('删除失败', { description: errText(e) })
  }
}

useHead({ title: '后台 · 知识库' })
</script>

<template>
  <div class="bk">
    <header class="bk-head">
      <div>
        <p class="bk-head__label">WIKI / 知识库</p>
        <h1 class="bk-head__title">专题</h1>
        <p class="bk-head__lead">一个专题 = 前台一张卡片，里面是若干章 Markdown。点「编辑章节」进去粘贴文档。</p>
      </div>
      <Button size="sm" @click="openNew">
        <Plus />
        新建专题
      </Button>
    </header>

    <div class="bk-stats">
      <div class="bk-stat">
        <span class="bk-stat__icon"><BookOpen class="size-4" /></span>
        <div>
          <strong>{{ books.length }}</strong>
          <small>专题</small>
        </div>
      </div>
      <div class="bk-stat">
        <span class="bk-stat__icon"><FileText class="size-4" /></span>
        <div>
          <strong>{{ totalChapters }}</strong>
          <small>章节</small>
        </div>
      </div>
      <div class="bk-stat">
        <span class="bk-stat__icon bk-stat__icon--live"><ArrowUpRight class="size-4" /></span>
        <div>
          <strong>{{ publishedCount }}</strong>
          <small>已发布</small>
        </div>
      </div>
    </div>

    <div class="bk-table">
      <Table>
        <TableHeader>
          <TableRow class="bk-table__head">
            <TableHead class="w-10">#</TableHead>
            <TableHead>专题</TableHead>
            <TableHead class="w-44">地址</TableHead>
            <TableHead class="w-14 text-center">章节</TableHead>
            <TableHead class="w-24">发布</TableHead>
            <TableHead class="w-36 text-right">操作</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <template v-if="status === 'pending'">
            <TableRow v-for="i in 4" :key="i">
              <TableCell colspan="6"><Skeleton class="h-5 w-full" /></TableCell>
            </TableRow>
          </template>
          <TableRow v-for="(b, i) in books" :key="b.id" class="bk-row">
            <TableCell class="bk-row__no">{{ String(i + 1).padStart(2, '0') }}</TableCell>
            <TableCell>
              <NuxtLink :to="`/admin/wiki/${b.id}`" class="bk-title">
                <strong>{{ b.title }}</strong>
                <small>{{ b.subtitle || '—' }}</small>
              </NuxtLink>
            </TableCell>
            <TableCell>
              <code class="bk-slug">/books/{{ b.slug }}</code>
            </TableCell>
            <TableCell class="text-center">
              <Badge variant="secondary" class="bk-count">{{ b.chapter_count }}</Badge>
            </TableCell>
            <TableCell>
              <div class="bk-pub">
                <Switch
                  :model-value="b.published === 1"
                  size="sm"
                  :aria-label="`${b.title} 是否发布`"
                  @update:model-value="(v: boolean) => toggle(b, v)"
                />
                <span :class="{ 'is-on': b.published === 1 }">{{ b.published === 1 ? '已发布' : '草稿' }}</span>
              </div>
            </TableCell>
            <TableCell>
              <div class="bk-ops">
                <Button variant="outline" size="xs" as="a" :href="`/admin/wiki/${b.id}`">
                  <Pencil />
                  章节
                </Button>
                <a :href="`/books/${b.slug}`" target="_blank" class="bk-ghost" aria-label="前台查看">
                  <ArrowUpRight class="size-4" />
                </a>
                <DropdownMenu>
                  <DropdownMenuTrigger as-child>
                    <Button variant="ghost" size="icon-xs" aria-label="更多">
                      <MoreHorizontal />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" class="w-40">
                    <DropdownMenuItem @select="openEdit(b)">
                      <Pencil />
                      专题设置
                    </DropdownMenuItem>
                    <DropdownMenuItem @select="toggle(b, b.published !== 1)">
                      <FileText />
                      {{ b.published === 1 ? '转为草稿' : '立即发布' }}
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem variant="destructive" @select="deleting = b">
                      <Trash2 />
                      删除
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </TableCell>
          </TableRow>
          <TableEmpty v-if="status !== 'pending' && !books.length" :colspan="6">
            <div class="bk-empty">
              <p>还没有专题。</p>
              <Button size="sm" variant="outline" @click="openNew"><Plus />新建第一个</Button>
            </div>
          </TableEmpty>
        </TableBody>
      </Table>
    </div>

    <Dialog v-model:open="dialogOpen">
      <DialogContent class="bk-dialog">
        <DialogHeader>
          <DialogTitle>{{ editingId ? '专题设置' : '新建专题' }}</DialogTitle>
          <DialogDescription>地址留空会自动生成；发布后前台 <code>/wiki</code> 立刻可见。</DialogDescription>
        </DialogHeader>
        <form class="bk-form" @submit.prevent="submit">
          <div class="bk-form__field">
            <Label>标题</Label>
            <Input v-model="draft.title" maxlength="80" placeholder="小红书起号实操" required />
          </div>
          <div class="bk-form__field">
            <Label>副标题</Label>
            <Input v-model="draft.subtitle" maxlength="160" placeholder="从 0 到 1 万粉的完整路径" />
          </div>
          <div class="bk-form__row">
            <div class="bk-form__field">
              <Label>地址</Label>
              <Input v-model="draft.slug" maxlength="60" placeholder="xhs-startup" />
            </div>
            <div class="bk-form__field bk-form__field--check">
              <Label>发布状态</Label>
              <label class="bk-check">
                <Switch v-model:model-value="draft.published" />
                <span>{{ draft.published ? '前台可见' : '仅后台草稿' }}</span>
              </label>
            </div>
          </div>
          <div class="bk-form__field">
            <Label>原文链接（可选）</Label>
            <Input v-model="draft.source_url" maxlength="500" placeholder="https://… 飞书原文" />
          </div>
          <p v-if="formError" class="bk-form__error">{{ formError }}</p>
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

    <AlertDialog :open="!!deleting" @update:open="(v: boolean) => { if (!v) deleting = null }">
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>删除《{{ deleting?.title }}》？</AlertDialogTitle>
          <AlertDialogDescription>
            连同它下面的 {{ deleting?.chapter_count ?? 0 }} 个章节一起删除，不可恢复。
          </AlertDialogDescription>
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
.bk-head {
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
  gap: 24px;
  flex-wrap: wrap;
  padding-bottom: 22px;
  border-bottom: 1px solid var(--adm-line4, #1e252f);
}
.bk-head__label {
  font-family: var(--font-mono);
  font-size: 10px;
  letter-spacing: 0.16em;
  color: var(--adm-accent, #ff4d2e);
}
.bk-head__title {
  margin: 8px 0 0;
  font-family: var(--font-display);
  font-size: 28px;
  font-weight: 600;
  letter-spacing: -0.02em;
  color: var(--adm-ink, #ebf0f5);
}
.bk-head__lead {
  margin: 6px 0 0;
  font-size: 13px;
  color: var(--adm-ink-muted2, #8e99a8);
}

.bk-stats {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
  margin-top: 22px;
}
.bk-stat {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 14px 16px;
  border-radius: 11px;
  border: 1px solid var(--adm-line4, #1e252f);
  background: var(--adm-surface, #0d1015);
}
.bk-stat__icon {
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  border-radius: 9px;
  background: var(--adm-active, #161d26);
  color: var(--adm-ink-muted, #a3adbb);
}
.bk-stat__icon--live {
  background: rgba(74, 222, 128, 0.09);
  color: var(--adm-ok, #4ade80);
}
.bk-stat strong {
  display: block;
  font-family: var(--font-display);
  font-size: 22px;
  font-weight: 600;
  line-height: 1;
  color: var(--adm-ink, #ebf0f5);
}
.bk-stat small {
  display: block;
  margin-top: 4px;
  font-size: 11px;
  color: var(--adm-ink-dim3, #67717f);
}

.bk-table {
  margin-top: 18px;
  border-radius: 12px;
  border: 1px solid var(--adm-line4, #1e252f);
  background: var(--adm-surface, #0d1015);
  overflow: hidden;
}
.bk-table__head {
  background: var(--adm-surface3, #10141a);
}
.bk-table__head :deep(th) {
  font-family: var(--font-mono);
  font-size: 9.5px;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--adm-ink-dim3, #67717f);
  font-weight: 500;
  padding: 0 14px;
}
.bk-table :deep(td) {
  padding: 12px 14px;
}
.bk-row:hover {
  background: var(--adm-surface4, #10151c);
}
.bk-row__no {
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--adm-ink-dim4, #5c6572);
}
.bk-title {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
  max-width: 360px;
}
.bk-title strong {
  font-size: 13.5px;
  font-weight: 500;
  color: var(--adm-ink, #ebf0f5);
}
.bk-title:hover strong {
  color: var(--adm-accent-soft-ink, #ff8a76);
}
.bk-title small {
  max-width: 420px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 11.5px;
  color: var(--adm-ink-dim3, #67717f);
}
.bk-slug {
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--adm-ink-muted2, #8e99a8);
}
.bk-count {
  font-family: var(--font-mono);
  font-size: 11px;
}
.bk-pub {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  color: var(--adm-ink-dim3, #67717f);
}
.bk-pub span.is-on {
  color: var(--adm-ok, #4ade80);
}
.bk-ops {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  align-items: center;
  gap: 4px;
}
.bk-ghost {
  display: grid;
  place-items: center;
  width: 26px;
  height: 26px;
  border-radius: 6px;
  color: var(--adm-ink-dim3, #67717f);
}
.bk-ghost:hover {
  background: var(--adm-active, #161d26);
  color: var(--adm-ink, #ebf0f5);
}
.bk-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  padding: 20px 0;
  font-size: 13px;
  color: var(--adm-ink-muted2, #8e99a8);
}

/* ---------- 弹窗 ---------- */
.bk-dialog {
  max-width: 540px !important;
  background: var(--adm-surface3, #10141a) !important;
}
.bk-form {
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.bk-form__row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 190px;
  gap: 12px;
}
.bk-form__field {
  display: flex;
  flex-direction: column;
  gap: 7px;
  min-width: 0;
}
.bk-form__field :deep(label) {
  font-size: 12px;
  color: var(--adm-ink-muted, #a3adbb);
}
.bk-form__field :deep(input) {
  background: var(--adm-bg, #0b0d11);
}
.bk-check {
  display: flex;
  align-items: center;
  gap: 9px;
  height: 36px;
  font-size: 12.5px;
  color: var(--adm-ink-muted2, #8e99a8);
  cursor: pointer;
}
.bk-form__error {
  padding: 9px 12px;
  border-radius: 8px;
  font-size: 12.5px;
  color: var(--adm-accent-soft-ink, #ff8a76);
  background: rgba(255, 90, 74, 0.08);
  border: 1px solid rgba(255, 90, 74, 0.22);
}

@media (max-width: 760px) {
  .bk-stats {
    grid-template-columns: 1fr;
  }
  .bk-form__row {
    grid-template-columns: 1fr;
  }
}
</style>
