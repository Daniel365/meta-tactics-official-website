<script setup lang="ts">
import { Loader2, Pencil, Search } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow, TableEmpty } from '@/components/ui/table'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { toast } from 'vue-sonner'

definePageMeta({ layout: 'admin', middleware: 'admin' })
useHead({ title: '后台 · 文章管理' })

const BOARD_LABEL: Record<string, string> = { wiki: '知识库', tech: '技术分享', paid: '知识付费' }
const STATUS_LABEL: Record<string, string> = { published: '已发布', draft: '草稿', hidden: '隐藏' }

const { data: raw, refresh, status } = await useFetch<any[]>('/api/admin/posts', { default: () => [] })
const posts = computed<any[]>(() => (Array.isArray(raw.value) ? raw.value : []))
const keyword = ref('')
const boardFilter = ref('all')
const visible = computed(() => posts.value.filter((p) =>
  (boardFilter.value === 'all' || p.board === boardFilter.value)
  && (!keyword.value.trim() || `${p.title} ${p.slug}`.toLowerCase().includes(keyword.value.trim().toLowerCase())),
))

const dialogOpen = ref(false)
const busy = ref(false)
const formError = ref('')
const detail = ref<any>(null)
const draft = reactive({
  title: '', slug: '', summary: '', board: 'wiki', access: 'free', price: 0, status: 'draft', cover: '',
})
const seo = reactive({ seo_title: '', seo_description: '', social_image: '', canonical_path: '', indexable: true })

async function openEdit(p: any) {
  formError.value = ''
  try {
    const d = await $fetch<any>(`/api/admin/posts/${p.id}`)
    detail.value = d
    Object.assign(draft, {
      title: d.title ?? '', slug: d.slug ?? '', summary: d.summary ?? '', board: d.board ?? 'wiki',
      access: d.access ?? 'free', price: Number(d.price) || 0, status: d.status ?? 'draft', cover: d.cover ?? '',
    })
    Object.assign(seo, {
      seo_title: d.seo_title ?? '', seo_description: d.seo_description ?? '',
      social_image: d.social_image ?? '', canonical_path: d.canonical_path ?? '',
      indexable: d.indexable !== 0 && d.indexable !== false,
    })
    dialogOpen.value = true
  } catch (e: any) {
    if (e?.statusCode === 401) return navigateTo('/admin')
    toast.error('加载文章失败')
  }
}

async function submit() {
  if (busy.value || !detail.value) return
  if (!draft.title.trim()) { formError.value = '标题不能为空'; return }
  if (seo.canonical_path.trim() && !seo.canonical_path.trim().startsWith('/')) {
    formError.value = '规范地址须以 / 开头'; return
  }
  busy.value = true
  formError.value = ''
  const d = detail.value
  try {
    await $fetch(`/api/admin/posts/${d.id}`, {
      method: 'PUT',
      body: {
        title: draft.title.trim(), slug: draft.slug.trim() || undefined, summary: draft.summary.trim(),
        board: draft.board, access: draft.access, price: Number(draft.price) || 0,
        status: draft.status, cover: draft.cover.trim(),
        category_id: d.category_id ?? null, collection_id: d.collection_id ?? null, series_id: d.series_id ?? null,
        type: d.type, preview: d.preview ?? '', body: d.body ?? '', media_url: d.media_url ?? '',
        duration: d.duration ?? 0, preview_seconds: d.preview_seconds ?? 0, chapter_no: d.chapter_no ?? 0,
        seo_title: seo.seo_title.trim(), seo_description: seo.seo_description.trim(),
        social_image: seo.social_image.trim(), canonical_path: seo.canonical_path.trim(),
        indexable: seo.indexable,
      },
    })
    await refresh()
    dialogOpen.value = false
    toast.success('已保存')
  } catch (e: any) {
    if (e?.statusCode === 401) return navigateTo('/admin')
    formError.value = e?.data?.message || e?.message || '保存失败'
  } finally { busy.value = false }
}
</script>

<template>
  <AdminPage
    eyebrow="POSTS / 文章"
    title="文章管理"
    lead="全部文章与章节的标题、状态与搜索分享设置；改地址会自动记录旧地址跳转。"
  >

    <div class="ap-filter">
      <Select v-model="boardFilter">
        <SelectTrigger class="ap-filter__select" aria-label="按板块过滤">
          <SelectValue placeholder="全部板块" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">全部板块</SelectItem>
          <SelectItem value="wiki">知识库</SelectItem>
          <SelectItem value="tech">技术分享</SelectItem>
          <SelectItem value="paid">知识付费</SelectItem>
        </SelectContent>
      </Select>
      <div class="ap-filter__search">
        <Search class="size-4" />
        <Input v-model="keyword" placeholder="搜索标题 / 地址" aria-label="搜索文章" />
      </div>
      <span class="ap-filter__count">{{ visible.length }} 篇</span>
    </div>

    <div class="ap-table">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>文章</TableHead>
            <TableHead class="w-28">板块</TableHead>
            <TableHead class="w-24">状态</TableHead>
            <TableHead class="w-24">收录</TableHead>
            <TableHead class="w-28 text-right">操作</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow v-for="p in visible" :key="p.id">
            <TableCell>
              <div class="ap-title"><strong>{{ p.title }}</strong><small>/{{ p.slug }}</small></div>
            </TableCell>
            <TableCell><Badge variant="secondary">{{ BOARD_LABEL[p.board] || p.board }}</Badge></TableCell>
            <TableCell>{{ STATUS_LABEL[p.status] || p.status }}</TableCell>
            <TableCell>{{ p.indexable === 0 ? '不收录' : '允许' }}</TableCell>
            <TableCell class="text-right">
              <Button variant="outline" size="xs" @click="openEdit(p)"><Pencil />编辑</Button>
            </TableCell>
          </TableRow>
          <TableEmpty v-if="status !== 'pending' && !visible.length" :colspan="5">还没有文章。</TableEmpty>
        </TableBody>
      </Table>
    </div>

    <AdminDialog v-model:open="dialogOpen" title="编辑文章" description="正文不在此编辑，保存不会改动正文。" size="lg">
      <div class="ap-form">
        <div class="ap-form__row"><Label>标题 *</Label><Input v-model="draft.title" maxlength="200" required /></div>
        <div class="ap-form__row"><Label>地址</Label><Input v-model="draft.slug" maxlength="60" placeholder="留空按标题生成" /></div>
        <div class="ap-form__row"><Label>摘要</Label><Textarea v-model="draft.summary" rows="3" maxlength="400" /></div>
        <div class="ap-form__row"><Label>板块</Label>
          <Select v-model="draft.board"><SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="wiki">知识库</SelectItem>
              <SelectItem value="tech">技术分享</SelectItem>
              <SelectItem value="paid">知识付费</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div class="ap-form__row"><Label>状态</Label>
          <Select v-model="draft.status"><SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="published">已发布</SelectItem>
              <SelectItem value="draft">草稿</SelectItem>
              <SelectItem value="hidden">隐藏</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div class="ap-form__row"><Label>封面</Label><Input v-model="draft.cover" maxlength="500" placeholder="图片地址" /></div>
        <AdminSeoFields v-model="seo" />
        <p v-if="formError" class="ap-form__error">{{ formError }}</p>
      </div>
      <template #footer>
        <Button variant="outline" @click="dialogOpen = false">取消</Button>
        <Button :disabled="busy" @click="submit">
          <Loader2 v-if="busy" class="animate-spin" />保存
        </Button>
      </template>
    </AdminDialog>
  </AdminPage>
</template>

<style scoped>
.ap-filter{display:flex;gap:10px;align-items:center;flex-wrap:wrap}
.ap-filter__select{width:160px}
.ap-filter__search{display:flex;align-items:center;gap:8px;flex:1;min-width:200px}
.ap-filter__count{opacity:.7}
.ap-title{display:flex;flex-direction:column;gap:2px}
.ap-title small{opacity:.6}
.ap-form{display:flex;flex-direction:column;gap:14px;font-size:14px}
.ap-form__row{display:flex;flex-direction:column;gap:6px}
.ap-form__row label{font-size:12px;opacity:.75}
.ap-form__row input,.ap-form__row textarea{font-size:14px}
.ap-form__error{color:#e5484d;margin:0}
</style>
