<script setup lang="ts">
import {
  ArrowDown,
  ArrowUp,
  Eye,
  EyeOff,
  Hourglass,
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

const { data: list, refresh, status } = await useFetch<AdminModule[]>('/api/admin/modules', { default: () => [] })
const busy = ref(false)

const STATUS_META: Record<AdminModule['status'], { label: string; cls: string }> = {
  live: { label: '上线', cls: 'is-live' },
  soon: { label: '筹备中', cls: 'is-soon' },
  hidden: { label: '隐藏', cls: 'is-hidden' },
}

const blank = () => ({ key: '', title: '', subtitle: '', href: '/', status: 'soon' as AdminModule['status'] })
const draft = reactive(blank())
const editingId = ref<number | null>(null)
/** 编辑时记住原始 key：没改就不提交，避免空值被服务端按标题重新生成 */
const originalKey = ref('')
const dialogOpen = ref(false)
const formError = ref('')
const deleting = ref<AdminModule | null>(null)

function openNew() {
  Object.assign(draft, blank())
  editingId.value = null
  originalKey.value = ''
  formError.value = ''
  dialogOpen.value = true
}
function openEdit(m: AdminModule) {
  Object.assign(draft, { key: m.key, title: m.title, subtitle: m.subtitle, href: m.href, status: m.status })
  editingId.value = m.id
  originalKey.value = m.key
  formError.value = ''
  dialogOpen.value = true
}

async function submit() {
  if (busy.value) return
  if (!draft.title.trim()) {
    formError.value = '标题不能为空'
    return
  }
  if (!draft.key.trim()) {
    formError.value = '标识 key 不能为空（它是路由与引用用的短标识）'
    return
  }
  busy.value = true
  formError.value = ''
  const body = { key: draft.key, title: draft.title, subtitle: draft.subtitle, href: draft.href, status: draft.status }
  try {
    if (editingId.value) {
      // 只有真的改过 key 才提交这个字段
      if (draft.key === originalKey.value) delete (body as Record<string, unknown>).key
      await $fetch(`/api/admin/modules/${editingId.value}`, { method: 'PATCH', body })
    }
    else await $fetch('/api/admin/modules', { method: 'POST', body })
    await refresh()
    dialogOpen.value = false
    toast.success(editingId.value ? '已保存' : '已新增入口')
  } catch (e: any) {
    if (e?.statusCode === 401 || e?.data?.statusCode === 401) return navigateTo('/admin')
    formError.value = errText(e)
  } finally {
    busy.value = false
  }
}

/** live ⇄ 筹备 / 隐藏：开关只管「上线」，筹备中与隐藏通过菜单切换 */
async function setLive(m: AdminModule, live: boolean) {
  const next = live ? 'live' : 'soon'
  const prev = m.status
  m.status = next
  try {
    await $fetch(`/api/admin/modules/${m.id}`, { method: 'PATCH', body: { status: next } })
    await refresh()
    toast.success(`「${m.title}」已设为${STATUS_META[next].label}`)
  } catch (e: any) {
    m.status = prev
    toast.error('切换失败', { description: errText(e) })
  }
}

async function setStatus(m: AdminModule, next: AdminModule['status']) {
  if (m.status === next) return
  try {
    await $fetch(`/api/admin/modules/${m.id}`, { method: 'PATCH', body: { status: next } })
    await refresh()
    toast.success(`「${m.title}」已设为${STATUS_META[next].label}`)
  } catch (e: any) {
    toast.error('切换失败', { description: errText(e) })
  }
}

async function move(m: AdminModule, dir: 'up' | 'down') {
  try {
    await $fetch(`/api/admin/modules/${m.id}/move?dir=${dir}`, { method: 'POST' })
    await refresh()
  } catch (e: any) {
    toast.error('移动失败', { description: errText(e) })
  }
}

async function confirmDelete() {
  const m = deleting.value
  if (!m) return
  try {
    await $fetch(`/api/admin/modules/${m.id}`, { method: 'DELETE' })
    deleting.value = null
    await refresh()
    toast.success(`已删除「${m.title}」`)
  } catch (e: any) {
    toast.error('删除失败', { description: errText(e) })
  }
}

useHead({ title: '后台 · 首页入口' })
</script>

<template>
  <div class="mod">
    <header class="mod-head">
      <div>
        <p class="mod-head__label">MODULES / 首页入口</p>
        <h1 class="mod-head__title">首页入口</h1>
        <p class="mod-head__lead">首页底部那排卡片。顺序、状态、文案都在这里管，保存后前台立即生效。</p>
      </div>
      <Button size="sm" @click="openNew">
        <Plus />
        新增入口
      </Button>
    </header>

    <div class="mod-table">
      <Table>
        <TableHeader>
          <TableRow class="mod-table__head">
            <TableHead class="w-12">#</TableHead>
            <TableHead>标题 / 标识</TableHead>
            <TableHead>一句话</TableHead>
            <TableHead class="w-40">链接</TableHead>
            <TableHead class="w-24">状态</TableHead>
            <TableHead class="w-16 text-center">上线</TableHead>
            <TableHead class="w-32 text-right">操作</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <template v-if="status === 'pending'">
            <TableRow v-for="i in 3" :key="i">
              <TableCell colspan="7"><Skeleton class="h-5 w-full" /></TableCell>
            </TableRow>
          </template>
          <TableRow v-for="(m, i) in list" :key="m.id" class="mod-row">
            <TableCell class="mod-row__no">{{ String(i + 1).padStart(2, '0') }}</TableCell>
            <TableCell>
              <div class="mod-cell-title">
                <strong>{{ m.title }}</strong>
                <code>{{ m.key }}</code>
              </div>
            </TableCell>
            <TableCell class="mod-row__subtitle">{{ m.subtitle || '—' }}</TableCell>
            <TableCell>
              <a :href="m.href || '#'" target="_blank" class="mod-link">{{ m.href }}</a>
            </TableCell>
            <TableCell>
              <Badge :class="['mod-status', STATUS_META[m.status].cls]" variant="outline">
                <Eye v-if="m.status === 'live'" />
                <Hourglass v-else-if="m.status === 'soon'" />
                <EyeOff v-else />
                {{ STATUS_META[m.status].label }}
              </Badge>
            </TableCell>
            <TableCell class="text-center">
              <Switch
                :model-value="m.status === 'live'"
                size="sm"
                :aria-label="`${m.title} 是否上线`"
                @update:model-value="(v: boolean) => setLive(m, v)"
              />
            </TableCell>
            <TableCell>
              <div class="mod-ops">
                <Button variant="ghost" size="icon-xs" :disabled="i === 0" aria-label="上移" @click="move(m, 'up')">
                  <ArrowUp />
                </Button>
                <Button variant="ghost" size="icon-xs" :disabled="i === list.length - 1" aria-label="下移" @click="move(m, 'down')">
                  <ArrowDown />
                </Button>
                <Button variant="outline" size="xs" @click="openEdit(m)">
                  <Pencil />
                  编辑
                </Button>
                <DropdownMenu>
                  <DropdownMenuTrigger as-child>
                    <Button variant="ghost" size="icon-xs" aria-label="更多">
                      <MoreHorizontal />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" class="w-40">
                    <DropdownMenuItem @select="setStatus(m, 'live')">
                      <Eye />
                      设为上线
                    </DropdownMenuItem>
                    <DropdownMenuItem @select="setStatus(m, 'soon')">
                      <Hourglass />
                      设为筹备中
                    </DropdownMenuItem>
                    <DropdownMenuItem @select="setStatus(m, 'hidden')">
                      <EyeOff />
                      设为隐藏
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem variant="destructive" @select="deleting = m">
                      <Trash2 />
                      删除
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </TableCell>
          </TableRow>
          <TableEmpty v-if="status !== 'pending' && !list.length" :colspan="7">
            <div class="mod-empty">
              <p>还没有入口。</p>
              <Button size="sm" variant="outline" @click="openNew"><Plus />新增第一个</Button>
            </div>
          </TableEmpty>
        </TableBody>
      </Table>
    </div>

    <p class="mod-foot">
      <span>状态：上线 → 可直接点进；筹备中 → 前台点击弹 toast；隐藏 → 首页不显示。</span>
    </p>

    <!-- 编辑弹窗 -->
    <Dialog v-model:open="dialogOpen">
      <DialogContent class="mod-dialog">
        <DialogHeader>
          <DialogTitle>{{ editingId ? '编辑入口' : '新增入口' }}</DialogTitle>
          <DialogDescription>标识用于路由与引用；留空则按标题自动生成。</DialogDescription>
        </DialogHeader>
        <form class="mod-form" @submit.prevent="submit">
          <div class="mod-form__row">
            <div class="mod-form__field">
              <Label>标题</Label>
              <Input v-model="draft.title" maxlength="40" placeholder="知识库" required />
            </div>
            <div class="mod-form__field mod-form__field--key">
              <Label>标识 key</Label>
              <Input v-model="draft.key" maxlength="40" placeholder="wiki" />
            </div>
          </div>
          <div class="mod-form__field">
            <Label>一句话</Label>
            <Input v-model="draft.subtitle" maxlength="120" placeholder="体系化专题，按书分卷" />
          </div>
          <div class="mod-form__field">
            <Label>链接</Label>
            <Input v-model="draft.href" maxlength="300" placeholder="/wiki 或 https://…" />
            <p class="mod-form__hint">站内用 <code>/wiki</code>，外站用 <code>https://</code>。</p>
          </div>
          <div class="mod-form__field">
            <Label>状态</Label>
            <div class="mod-seg">
              <button
                v-for="(meta, key) in STATUS_META"
                :key="key"
                type="button"
                class="mod-seg__btn"
                :class="{ 'is-on': draft.status === key }"
                @click="draft.status = key as AdminModule['status']"
              >
                {{ meta.label }}
              </button>
            </div>
          </div>
          <p v-if="formError" class="mod-form__error">{{ formError }}</p>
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

    <!-- 删除确认 -->
    <AlertDialog :open="!!deleting" @update:open="(v: boolean) => { if (!v) deleting = null }">
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>删除入口「{{ deleting?.title }}」？</AlertDialogTitle>
          <AlertDialogDescription>首页会立即不再显示这个入口。此操作不可撤销。</AlertDialogDescription>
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
.mod-head {
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
  gap: 24px;
  flex-wrap: wrap;
  padding-bottom: 22px;
  border-bottom: 1px solid var(--adm-line4, #1e252f);
}
.mod-head__label {
  font-family: var(--font-mono);
  font-size: 10px;
  letter-spacing: 0.16em;
  color: var(--adm-accent, #ff4d2e);
}
.mod-head__title {
  margin: 8px 0 0;
  font-family: var(--font-display);
  font-size: 28px;
  font-weight: 600;
  letter-spacing: -0.02em;
  color: var(--adm-ink, #ebf0f5);
}
.mod-head__lead {
  margin: 6px 0 0;
  font-size: 13px;
  color: var(--adm-ink-muted2, #8e99a8);
}

.mod-table {
  margin-top: 22px;
  border-radius: 12px;
  border: 1px solid var(--adm-line4, #1e252f);
  background: var(--adm-surface, #0d1015);
  overflow: hidden;
}
.mod-table__head {
  background: var(--adm-surface3, #10141a);
}
.mod-table__head :deep(th) {
  font-family: var(--font-mono);
  font-size: 9.5px;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--adm-ink-dim3, #67717f);
  font-weight: 500;
  padding: 0 14px;
}
.mod-table :deep(td) {
  padding: 12px 14px;
}
.mod-row:hover {
  background: var(--adm-surface4, #10151c);
}
.mod-row__no {
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--adm-ink-dim4, #5c6572);
}
.mod-cell-title {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.mod-cell-title strong {
  font-size: 13.5px;
  font-weight: 500;
  color: var(--adm-ink, #ebf0f5);
}
.mod-cell-title code {
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--adm-ink-dim3, #67717f);
}
.mod-row__subtitle {
  max-width: 320px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--adm-ink-muted2, #8e99a8);
  font-size: 12.5px;
}
.mod-link {
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--adm-ink-muted, #a3adbb);
  padding: 2px 6px;
  border-radius: 5px;
  background: var(--adm-hover, #141a22);
  border: 1px solid var(--adm-line4, #1e252f);
}
.mod-link:hover {
  color: var(--adm-accent-soft-ink, #ff8a76);
  border-color: rgba(255, 77, 46, 0.3);
}
.mod-status {
  gap: 4px;
  font-size: 11px;
  padding: 2px 8px;
}
.mod-status.is-live {
  color: var(--adm-ok, #4ade80) !important;
  border-color: rgba(74, 222, 128, 0.25) !important;
  background: rgba(74, 222, 128, 0.08);
}
.mod-status.is-soon {
  color: var(--adm-warn, #fbbf24) !important;
  border-color: rgba(251, 191, 36, 0.25) !important;
  background: rgba(251, 191, 36, 0.07);
}
.mod-status.is-hidden {
  color: var(--adm-ink-dim3, #67717f) !important;
  border-style: dashed !important;
}
.mod-ops {
  display: flex;
  justify-content: flex-end;
  align-items: center;
  gap: 4px;
}
.mod-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  padding: 20px 0;
  font-size: 13px;
  color: var(--adm-ink-muted2, #8e99a8);
}
.mod-foot {
  margin-top: 14px;
  font-size: 11.5px;
  color: var(--adm-ink-dim4, #5c6572);
}

/* ---------- 弹窗 ---------- */
.mod-dialog {
  max-width: 520px !important;
  background: var(--adm-surface3, #10141a) !important;
}
.mod-form {
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.mod-form__row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 140px;
  gap: 12px;
}
.mod-form__field {
  display: flex;
  flex-direction: column;
  gap: 7px;
  min-width: 0;
}
.mod-form__field :deep(label) {
  font-size: 12px;
  color: var(--adm-ink-muted, #a3adbb);
}
.mod-form__field :deep(input) {
  background: var(--adm-bg, #0b0d11);
}
.mod-form__hint {
  font-size: 11px;
  color: var(--adm-ink-dim3, #67717f);
}
.mod-form__hint code {
  font-family: var(--font-mono);
  color: var(--adm-ink-muted, #a3adbb);
}
.mod-form__error {
  padding: 9px 12px;
  border-radius: 8px;
  font-size: 12.5px;
  color: var(--adm-accent-soft-ink, #ff8a76);
  background: rgba(255, 90, 74, 0.08);
  border: 1px solid rgba(255, 90, 74, 0.22);
}
.mod-seg {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 4px;
  padding: 4px;
  border-radius: 9px;
  background: var(--adm-bg, #0b0d11);
  border: 1px solid var(--adm-line4, #1e252f);
}
.mod-seg__btn {
  padding: 7px 10px;
  border-radius: 6px;
  font-size: 12px;
  color: var(--adm-ink-muted2, #8e99a8);
  transition: all 0.14s ease;
}
.mod-seg__btn:hover {
  color: var(--adm-ink, #ebf0f5);
}
.mod-seg__btn.is-on {
  background: var(--adm-active, #1b222c);
  color: var(--adm-ink, #ebf0f5);
  box-shadow: inset 0 0 0 1px var(--adm-input, #2a3340);
}
</style>
