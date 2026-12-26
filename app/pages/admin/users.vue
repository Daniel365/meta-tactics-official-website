<script setup lang="ts">
import {
  BadgeCheck, Ban, CalendarDays, ChevronLeft, ChevronRight, Eye, Loader2,
  LogOut, MailCheck, Search, ShieldCheck, UserCheck, Users,
} from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow, TableEmpty } from '@/components/ui/table'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { toast } from 'vue-sonner'

definePageMeta({ layout: 'admin', middleware: 'admin' })
useHead({ title: '后台 · 用户管理', meta: [{ name: 'robots', content: 'noindex,nofollow' }] })

const keyword = ref('')
const debounced_keyword = ref('')
const status_filter = ref('all')
const verified_filter = ref('all')
const page = ref(1)
const page_size = 20
let keyword_timer: ReturnType<typeof setTimeout> | undefined
watch(keyword, (value) => {
  clearTimeout(keyword_timer)
  keyword_timer = setTimeout(() => {
    debounced_keyword.value = value.trim()
    page.value = 1
  }, 300)
})
watch([status_filter, verified_filter], () => { page.value = 1 })

const query = computed(() => ({
  keyword: debounced_keyword.value || undefined,
  status: status_filter.value,
  verified: verified_filter.value,
  page: page.value,
  page_size,
}))
const { data, refresh, status } = await useFetch<any>('/api/admin/users', {
  query,
  default: () => ({ users: [], total: 0, page: 1, page_size, summary: {} }),
})
const users = computed<any[]>(() => data.value?.users || [])
const total = computed(() => Number(data.value?.total || 0))
const summary = computed(() => data.value?.summary || {})
const page_count = computed(() => Math.max(1, Math.ceil(total.value / page_size)))

const STATUS_LABEL: Record<string, string> = { active: '正常', disabled: '已停用' }
const ORDER_STATUS_LABEL: Record<string, string> = {
  pending: '待支付', paid: '已支付', closed: '已关闭', expired: '已过期',
  refunded: '已退款', refund_pending: '退款待审', failed: '失败',
}
const ACTION_LABEL: Record<string, string> = {
  registered: '注册', login: '登录', guest_merged: '合并访客数据',
  legacy_entitlements_claimed: '认领历史权益', password_reset: '重置密码',
  user_profile_updated: '管理员改昵称', user_disabled: '管理员停用',
  user_enabled: '管理员恢复', user_sessions_revoked: '管理员强制下线',
  user_email_verified_by_admin: '管理员标记邮箱已验证',
}

function format_time(value?: string | null) {
  if (!value) return '—'
  return String(value).replace('T', ' ').slice(0, 16)
}
function format_money(amount_fen?: number | null) {
  return `¥${(Number(amount_fen || 0) / 100).toFixed(2)}`
}
function user_name(user: any) {
  return user?.display_name?.trim() || '未设置昵称'
}
function session_state(session: any) {
  if (session?.revoked_at) return '已撤销'
  const expires_at = Date.parse(String(session?.expires_at || '').replace(' ', 'T'))
  return Number.isFinite(expires_at) && expires_at <= Date.now() ? '已过期' : '有效'
}

const detail_open = ref(false)
const detail_loading = ref(false)
const detail = ref<any>(null)
const display_name_draft = ref('')
const busy_action = ref('')

async function open_detail(user: any) {
  detail_open.value = true
  detail_loading.value = true
  detail.value = null
  try {
    detail.value = await $fetch<any>(`/api/admin/users/${user.user_id}`)
    display_name_draft.value = detail.value?.user?.display_name || ''
  } catch (e: any) {
    if (e?.statusCode === 401) return navigateTo('/admin')
    toast.error(e?.data?.message || '加载用户详情失败')
    detail_open.value = false
  } finally {
    detail_loading.value = false
  }
}

async function reload_detail() {
  const user_id = detail.value?.user?.user_id
  if (!user_id) return
  detail.value = await $fetch<any>(`/api/admin/users/${user_id}`)
  display_name_draft.value = detail.value?.user?.display_name || ''
}

async function run_action(action: string, body: Record<string, any> = {}, success = '已保存') {
  const user_id = detail.value?.user?.user_id
  if (!user_id || busy_action.value) return false
  busy_action.value = action
  try {
    await $fetch(`/api/admin/users/${user_id}`, {
      method: 'PATCH',
      body: { action, ...body },
    })
    await Promise.all([refresh(), reload_detail()])
    toast.success(success)
    return true
  } catch (e: any) {
    if (e?.statusCode === 401) {
      await navigateTo('/admin')
      return false
    }
    toast.error(e?.data?.message || e?.message || '操作失败')
    return false
  } finally {
    busy_action.value = ''
  }
}

async function save_profile() {
  await run_action('update_profile', { display_name: display_name_draft.value.trim() }, '昵称已保存')
}

type PendingAction = {
  action: string
  title: string
  description: string
  confirm_label: string
  need_reason?: boolean
  body?: Record<string, any>
  success: string
}
const confirm_open = ref(false)
const pending_action = ref<PendingAction | null>(null)
const action_reason = ref('')
const action_error = ref('')

function ask_action(next: PendingAction) {
  pending_action.value = next
  action_reason.value = ''
  action_error.value = ''
  confirm_open.value = true
}
async function confirm_action() {
  const next = pending_action.value
  if (!next) return
  if (next.need_reason && !action_reason.value.trim()) {
    action_error.value = '请填写原因，原因会写入审计记录'
    return
  }
  const ok = await run_action(next.action, {
    ...(next.body || {}),
    reason: action_reason.value.trim() || undefined,
  }, next.success)
  if (ok) confirm_open.value = false
}
</script>

<template>
  <AdminPage
    eyebrow="USERS / 注册用户"
    title="用户管理"
    lead="官网注册账号、邮箱验证、权益订单与登录会话；访客与画像在站长菜单查看。"
  >
    <section class="au-summary" aria-label="用户汇总">
      <AdminStat label="全部用户" :value="summary.total_users || 0"><Users /></AdminStat>
      <AdminStat label="正常账号" :value="summary.active_users || 0"><ShieldCheck /></AdminStat>
      <AdminStat label="邮箱已验证" :value="summary.verified_users || 0"><BadgeCheck /></AdminStat>
      <AdminStat label="近 7 天新增" :value="summary.new_7d_users || 0"><CalendarDays /></AdminStat>
      <AdminStat label="已停用" :value="summary.disabled_users || 0"><Ban /></AdminStat>
    </section>

    <div class="au-filter">
      <div class="au-filter__search">
        <Search class="size-4" />
        <Input v-model="keyword" placeholder="搜索邮箱 / 昵称 / 用户编号" aria-label="搜索用户" />
      </div>
      <Select v-model="status_filter">
        <SelectTrigger class="au-filter__select" aria-label="按账号状态筛选"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value="all">全部状态</SelectItem>
          <SelectItem value="active">正常</SelectItem>
          <SelectItem value="disabled">已停用</SelectItem>
        </SelectContent>
      </Select>
      <Select v-model="verified_filter">
        <SelectTrigger class="au-filter__select" aria-label="按邮箱验证筛选"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value="all">全部邮箱</SelectItem>
          <SelectItem value="verified">已验证</SelectItem>
          <SelectItem value="unverified">未验证</SelectItem>
        </SelectContent>
      </Select>
      <span class="au-filter__count">共 {{ total }} 人</span>
    </div>

    <div class="au-table">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>用户</TableHead>
            <TableHead class="w-28">状态</TableHead>
            <TableHead class="w-28">邮箱</TableHead>
            <TableHead class="w-32">权益 / 订单</TableHead>
            <TableHead class="w-28">活跃会话</TableHead>
            <TableHead class="w-40">最近登录</TableHead>
            <TableHead class="w-40">注册时间</TableHead>
            <TableHead class="w-24 text-right">操作</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow v-for="user in users" :key="user.user_id">
            <TableCell>
              <div class="au-user">
                <span class="au-avatar">
                  <img v-if="user.avatar_url" :src="user.avatar_url" alt="" />
                  <template v-else>{{ user_name(user).slice(0, 1) }}</template>
                </span>
                <span class="au-user__text">
                  <strong>{{ user_name(user) }}</strong>
                  <small>{{ user.email }} · #{{ user.user_id }}</small>
                </span>
              </div>
            </TableCell>
            <TableCell>
              <Badge :variant="user.status === 'disabled' ? 'destructive' : 'secondary'">
                {{ STATUS_LABEL[user.status] || user.status }}
              </Badge>
            </TableCell>
            <TableCell>{{ user.email_verified_at ? '已验证' : '未验证' }}</TableCell>
            <TableCell>{{ user.entitlement_count || 0 }} / {{ user.order_count || 0 }}</TableCell>
            <TableCell>{{ user.active_session_count || 0 }}</TableCell>
            <TableCell>{{ format_time(user.last_login_at) }}</TableCell>
            <TableCell>{{ format_time(user.created_at) }}</TableCell>
            <TableCell class="text-right">
              <Button variant="outline" size="xs" @click="open_detail(user)"><Eye />查看</Button>
            </TableCell>
          </TableRow>
          <TableEmpty v-if="status !== 'pending' && !users.length" :colspan="8">
            没有符合条件的注册用户。
          </TableEmpty>
        </TableBody>
      </Table>
    </div>

    <div v-if="page_count > 1" class="au-pagination">
      <Button variant="outline" size="sm" :disabled="page <= 1" @click="page--">
        <ChevronLeft />上一页
      </Button>
      <span>{{ page }} / {{ page_count }}</span>
      <Button variant="outline" size="sm" :disabled="page >= page_count" @click="page++">
        下一页<ChevronRight />
      </Button>
    </div>

    <AdminDialog
      v-model:open="detail_open"
      title="用户详情"
      :description="detail?.user ? `${detail.user.email} · #${detail.user.user_id}` : '加载中'"
      size="xl"
    >
      <div v-if="detail_loading" class="au-loading"><Loader2 class="animate-spin" />加载中</div>
      <div v-else-if="detail?.user" class="au-detail">
        <section class="au-section">
          <div class="au-section__head">
            <h2>账号</h2>
            <Badge :variant="detail.user.status === 'disabled' ? 'destructive' : 'secondary'">
              {{ STATUS_LABEL[detail.user.status] || detail.user.status }}
            </Badge>
          </div>
          <dl class="au-meta">
            <div><dt>邮箱</dt><dd>{{ detail.user.email }}</dd></div>
            <div><dt>邮箱验证</dt><dd>{{ detail.user.email_verified_at ? format_time(detail.user.email_verified_at) : '未验证' }}</dd></div>
            <div><dt>注册时间</dt><dd>{{ format_time(detail.user.created_at) }}</dd></div>
            <div><dt>最近登录</dt><dd>{{ format_time(detail.user.last_login_at) }}</dd></div>
          </dl>
          <div class="au-profile">
            <div class="au-field">
              <Label>昵称</Label>
              <Input v-model="display_name_draft" maxlength="80" placeholder="未设置" />
            </div>
            <Button variant="outline" :disabled="Boolean(busy_action)" @click="save_profile">
              <Loader2 v-if="busy_action === 'update_profile'" class="animate-spin" />保存昵称
            </Button>
          </div>
          <div class="au-actions">
            <Button
              v-if="!detail.user.email_verified_at"
              variant="outline"
              :disabled="Boolean(busy_action)"
              @click="ask_action({ action: 'mark_email_verified', title: '标记邮箱已验证', description: '仅在已通过其他方式确认邮箱归属时使用，操作会写入审计。', confirm_label: '确认标记', success: '邮箱已标记为已验证' })"
            ><MailCheck />标记邮箱已验证</Button>
            <Button
              variant="outline"
              :disabled="Boolean(busy_action)"
              @click="ask_action({ action: 'revoke_sessions', title: '强制下线', description: '撤销该用户全部登录会话，用户需要重新登录。', confirm_label: '强制下线', success: '已强制下线' })"
            ><LogOut />强制下线</Button>
            <Button
              v-if="detail.user.status !== 'disabled'"
              variant="destructive"
              :disabled="Boolean(busy_action)"
              @click="ask_action({ action: 'set_status', title: '停用用户', description: '停用后不能登录，现有会话立即撤销；订单与权益保留。', confirm_label: '停用用户', need_reason: true, body: { status: 'disabled' }, success: '用户已停用' })"
            ><Ban />停用用户</Button>
            <Button
              v-else
              :disabled="Boolean(busy_action)"
              @click="ask_action({ action: 'set_status', title: '恢复用户', description: '恢复后用户可重新登录，旧会话不会恢复。', confirm_label: '恢复用户', body: { status: 'active' }, success: '用户已恢复' })"
            ><UserCheck />恢复用户</Button>
          </div>
        </section>

        <section class="au-section">
          <div class="au-section__head"><h2>权益</h2><span>{{ detail.entitlements.length }} 项</span></div>
          <p v-if="!detail.entitlements.length" class="au-empty">暂无权益。</p>
          <ul v-else class="au-list">
            <li v-for="item in detail.entitlements" :key="item.id">
              <span><strong>{{ item.collection_title || item.post_title || '未命名权益' }}</strong><small>{{ item.grant_source || '购买开通' }}<template v-if="item.source_order_no"> · {{ item.source_order_no }}</template></small></span>
              <span>{{ item.expires_at ? `至 ${format_time(item.expires_at)}` : '长期有效' }}</span>
            </li>
          </ul>
        </section>

        <section class="au-section">
          <div class="au-section__head"><h2>订单</h2><span>{{ detail.orders.length }} 笔</span></div>
          <p v-if="!detail.orders.length" class="au-empty">暂无订单。</p>
          <ul v-else class="au-list">
            <li v-for="order in detail.orders" :key="order.biz_order_no">
              <span><strong>{{ order.subject || order.biz_order_no }}</strong><small>{{ order.biz_order_no }} · {{ format_time(order.created_at) }}</small></span>
              <span>{{ format_money(order.amount_fen) }} · {{ ORDER_STATUS_LABEL[order.status] || order.status }}</span>
            </li>
          </ul>
        </section>

        <div class="au-columns">
          <section class="au-section">
            <div class="au-section__head"><h2>登录会话</h2><span>{{ detail.sessions.length }} 条</span></div>
            <p v-if="!detail.sessions.length" class="au-empty">暂无会话。</p>
            <ul v-else class="au-list au-list--compact">
              <li v-for="session in detail.sessions" :key="session.session_id">
                <span><strong>{{ session.device_label || '未知设备' }}</strong><small>最近活动 {{ format_time(session.last_seen_at) }}</small></span>
                <span>{{ session_state(session) }}</span>
              </li>
            </ul>
          </section>
          <section class="au-section">
            <div class="au-section__head"><h2>收藏</h2><span>{{ detail.favorites.length }} 篇</span></div>
            <p v-if="!detail.favorites.length" class="au-empty">暂无收藏。</p>
            <ul v-else class="au-list au-list--compact">
              <li v-for="favorite in detail.favorites" :key="favorite.post_id">
                <span><strong>{{ favorite.title || `文章 #${favorite.post_id}` }}</strong><small>{{ format_time(favorite.created_at) }}</small></span>
              </li>
            </ul>
          </section>
        </div>

        <section class="au-section">
          <div class="au-section__head"><h2>身份审计</h2><span>{{ detail.audit_logs.length }} 条</span></div>
          <p v-if="!detail.audit_logs.length" class="au-empty">暂无审计记录。</p>
          <ul v-else class="au-list au-list--compact">
            <li v-for="log in detail.audit_logs" :key="log.id">
              <span><strong>{{ ACTION_LABEL[log.action] || log.action }}</strong><small>{{ log.actor_type }} · {{ log.actor_id }}<template v-if="log.detail"> · {{ log.detail }}</template></small></span>
              <span>{{ format_time(log.created_at) }}</span>
            </li>
          </ul>
        </section>
      </div>
      <template #footer>
        <Button variant="outline" @click="detail_open = false">关闭</Button>
      </template>
    </AdminDialog>

    <AdminDialog
      v-model:open="confirm_open"
      :title="pending_action?.title || '确认操作'"
      :description="pending_action?.description || ''"
      size="sm"
    >
      <div v-if="pending_action?.need_reason" class="au-field">
        <Label>停用原因 *</Label>
        <Input v-model="action_reason" maxlength="200" placeholder="写入审计记录" />
      </div>
      <p v-if="action_error" class="au-error">{{ action_error }}</p>
      <template #footer>
        <Button variant="outline" @click="confirm_open = false">取消</Button>
        <Button
          :variant="pending_action?.body?.status === 'disabled' ? 'destructive' : 'default'"
          :disabled="Boolean(busy_action)"
          @click="confirm_action"
        >
          <Loader2 v-if="busy_action" class="animate-spin" />{{ pending_action?.confirm_label || '确认' }}
        </Button>
      </template>
    </AdminDialog>
  </AdminPage>
</template>

<style scoped>
.au-summary{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:12px}
.au-filter{display:flex;gap:10px;align-items:center;flex-wrap:wrap}
.au-filter__search{display:flex;align-items:center;gap:8px;flex:1;min-width:240px}
.au-filter__select{width:150px}
.au-filter__count{opacity:.7;white-space:nowrap}
.au-table{overflow-x:auto;border:1px solid var(--border);border-radius:12px}
.au-user{display:flex;align-items:center;gap:10px;min-width:240px}
.au-avatar{display:grid;place-items:center;flex:0 0 auto;width:32px;height:32px;border-radius:50%;overflow:hidden;background:var(--muted);font-weight:600}
.au-avatar img{width:100%;height:100%;object-fit:cover}
.au-user__text{display:flex;flex-direction:column;gap:2px;min-width:0}
.au-user__text strong,.au-user__text small{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.au-user__text small{opacity:.62}
.au-pagination{display:flex;align-items:center;justify-content:flex-end;gap:12px}
.au-loading{display:flex;align-items:center;justify-content:center;gap:8px;padding:32px;opacity:.75}
.au-detail{display:flex;flex-direction:column;gap:14px;font-size:14px}
.au-section{border:1px solid var(--border);border-radius:12px;padding:14px;display:flex;flex-direction:column;gap:12px;min-width:0}
.au-section__head{display:flex;align-items:center;justify-content:space-between;gap:12px}
.au-section__head h2{font-size:15px;margin:0}
.au-section__head span{opacity:.65}
.au-meta{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px 18px;margin:0}
.au-meta div{min-width:0}.au-meta dt{font-size:12px;opacity:.62}.au-meta dd{margin:2px 0 0;overflow-wrap:anywhere}
.au-profile{display:flex;align-items:flex-end;gap:10px}.au-field{display:flex;flex-direction:column;gap:6px;flex:1}.au-field label{font-size:12px;opacity:.75}
.au-actions{display:flex;gap:8px;flex-wrap:wrap}
.au-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column}
.au-list li{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:9px 0;border-top:1px solid var(--border)}
.au-list li:first-child{border-top:0;padding-top:0}.au-list li:last-child{padding-bottom:0}
.au-list li>span:first-child{display:flex;flex-direction:column;gap:2px;min-width:0}
.au-list strong,.au-list small{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.au-list small{opacity:.62}.au-list li>span:last-child{white-space:nowrap;opacity:.78}
.au-list--compact li{align-items:flex-start}.au-list--compact li>span:last-child{white-space:normal;text-align:right}
.au-columns{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}
.au-empty{margin:0;opacity:.65}.au-error{color:#e5484d;margin:0}
@media(max-width:1100px){.au-summary{grid-template-columns:repeat(3,minmax(0,1fr))}}
@media(max-width:760px){.au-summary{grid-template-columns:repeat(2,minmax(0,1fr))}.au-columns,.au-meta{grid-template-columns:1fr}.au-profile{align-items:stretch;flex-direction:column}.au-filter__select{flex:1}}
</style>
