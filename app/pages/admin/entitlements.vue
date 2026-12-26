<script setup lang="ts">
import { CreditCard, Loader2, Plus, RefreshCw, Trash2 } from 'lucide-vue-next'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow, TableEmpty } from '@/components/ui/table'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { toast } from 'vue-sonner'

definePageMeta({ layout: 'admin', middleware: 'admin' })
useHead({ title: '后台 · 权益与支付' })

/* PAY2：手工开通（个人收款码补录通道）+ 支付订单 + 退款审核。
   履约只认验签事件；这里的手工开通是管理员确认收款后的补录，带订单号时同步置订单 paid。 */
type Entitlement = { id: number; user_key: string; post_title: string | null; collection_title: string | null; grantedAt: string; expires_at: string | null }
type Order = { biz_order_no: string; payment_no: string | null; channel: string; status: string; subject: string; amount_fen: number; user_key: string; created_at: string }
type Refund = { id: number; refund_no: string; biz_order_no: string; amount_fen: number; reason: string; status: string; created_at: string }

const { data: entitlements, refresh: refreshEnt } = await useFetch<Entitlement[]>('/api/admin/entitlements', { default: () => [] })
const { data: payData, refresh: refreshOrders } = await useFetch<any>('/api/admin/payment/orders', { default: () => ({ channels: null, orders: [] }) })
const { data: refunds, refresh: refreshRefunds } = await useFetch<Refund[]>('/api/admin/payment/refunds', { default: () => [] })
const { data: collections } = await useFetch<any[]>('/api/collections', { default: () => [] })

const orders = computed<Order[]>(() => payData.value?.orders ?? [])
const channels = computed(() => payData.value?.channels)
const yuan = (fen: number) => `¥${(fen / 100).toFixed(2)}`
const STATUS_LABEL: Record<string, string> = {
  pending: '待支付', paid: '已支付', closed: '已关闭', refunding: '退款中', refunded: '已退款', failed: '失败',
  pending_review: '待审核', approved: '已批准', rejected: '已拒绝', success: '已完成', processing: '处理中',
}
const CHANNEL_LABEL: Record<string, string> = { wechat: '微信', alipay: '支付宝', manual: '历史手工单' }

const draft = reactive({ user_key: '', collection_id: '', biz_order_no: '', expires_at: '' })
const busy = ref(false)
async function grant() {
  if (!draft.user_key.trim() || !draft.collection_id) { toast.error('请填写买家凭证并选择合集'); return }
  busy.value = true
  try {
    await $fetch('/api/admin/entitlements', {
      method: 'POST',
      body: { user_key: draft.user_key.trim(), collection_id: Number(draft.collection_id), biz_order_no: draft.biz_order_no.trim() || undefined, expires_at: draft.expires_at || undefined },
    })
    toast.success('已手工开通')
    draft.user_key = ''; draft.biz_order_no = ''
    await Promise.all([refreshEnt(), refreshOrders()])
  } catch (e: any) { toast.error(e?.data?.message || '开通失败') } finally { busy.value = false }
}
async function revoke(id: number) {
  try { await $fetch(`/api/admin/entitlements/${id}`, { method: 'DELETE' }); toast.success('已撤销权益'); await refreshEnt() }
  catch (e: any) { toast.error(e?.data?.message || '撤销失败') }
}
async function requestRefund(o: Order) {
  try {
    await $fetch(`/api/admin/payment/orders/${o.biz_order_no}/refund`, { method: 'POST', body: { reason: '后台发起' } })
    toast.success('退款申请已创建，待审核'); await refreshRefunds()
  } catch (e: any) { toast.error(e?.data?.message || '申请失败') }
}
async function decide(r: Refund, approve: boolean) {
  try {
    const res: any = await $fetch(`/api/admin/payment/refunds/${r.id}/decide`, { method: 'POST', body: { approve } })
    toast.success(res?.note || (approve ? '已批准退款' : '已拒绝退款'))
    await Promise.all([refreshRefunds(), refreshOrders(), refreshEnt()])
  } catch (e: any) { toast.error(e?.data?.message || '审核失败') }
}
async function reloadAll() { await Promise.all([refreshEnt(), refreshOrders(), refreshRefunds()]) }
</script>

<template>
  <div class="ep">
    <header class="ep-head">
      <div>
        <p class="ep-head__label">ENTITLEMENTS / PAYMENT</p>
        <h1 class="ep-head__title">权益与支付</h1>
        <p class="ep-head__lead">个人收款码 + 手工开通保留；真实渠道开关默认关，未配置不假下单。履约只认验签事件 payment.paid。</p>
      </div>
      <Button size="sm" variant="outline" @click="reloadAll"><RefreshCw />刷新</Button>
    </header>

    <div v-if="channels" class="ep-channels">
      <Badge v-for="c in channels.channels" :key="c.channel" variant="secondary">
        {{ CHANNEL_LABEL[c.channel] }}：{{ c.available ? '已开通' : c.enabled ? `已开开关，缺 ${c.missing_count} 项商户参数` : '未开通（默认关）' }}
      </Badge>
      <Badge variant="secondary">真实支付：{{ channels.payment_enabled ? '开' : '关' }}</Badge>
      <Badge variant="secondary">事件密钥：{{ channels.event_secret_configured ? '已配置' : '未配置（事件入口拒绝履约）' }}</Badge>
      <span class="ep-channels__hint">渠道与商户参数在「支付配置页」维护。</span>
    </div>

    <section class="ep-card">
      <h2><Plus class="size-4" /> 手工开通</h2>
      <form class="ep-form" @submit.prevent="grant">
        <div class="ep-field"><Label>买家凭证</Label><Input v-model="draft.user_key" placeholder="邮箱或凭证号" maxlength="200" /></div>
        <div class="ep-field">
          <Label>合集</Label>
          <Select v-model="draft.collection_id">
            <SelectTrigger aria-label="选择合集"><SelectValue placeholder="选择合集" /></SelectTrigger>
            <SelectContent>
              <SelectItem v-for="c in collections" :key="c.id" :value="String(c.id)">{{ c.title }}（{{ yuan(c.price) }}）</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div class="ep-field"><Label>关联订单号（可选）</Label><Input v-model="draft.biz_order_no" placeholder="OF…" maxlength="64" /></div>
        <div class="ep-field"><Label>到期日（可选）</Label><Input v-model="draft.expires_at" type="date" /></div>
        <Button type="submit" :disabled="busy"><Loader2 v-if="busy" class="animate-spin" />开通</Button>
      </form>
    </section>

    <section class="ep-card">
      <h2><CreditCard class="size-4" /> 支付订单</h2>
      <Table>
        <TableHeader><TableRow>
          <TableHead>订单号</TableHead><TableHead>商品</TableHead><TableHead>买家</TableHead>
          <TableHead>渠道</TableHead><TableHead>金额</TableHead><TableHead>状态</TableHead><TableHead class="text-right">操作</TableHead>
        </TableRow></TableHeader>
        <TableBody>
          <TableRow v-for="o in orders" :key="o.biz_order_no">
            <TableCell><code>{{ o.biz_order_no }}</code><small v-if="o.payment_no" class="ep-sub">{{ o.payment_no }}</small></TableCell>
            <TableCell>{{ o.subject }}</TableCell>
            <TableCell>{{ o.user_key }}</TableCell>
            <TableCell>{{ CHANNEL_LABEL[o.channel] || o.channel }}</TableCell>
            <TableCell>{{ yuan(o.amount_fen) }}</TableCell>
            <TableCell><Badge variant="secondary">{{ STATUS_LABEL[o.status] || o.status }}</Badge></TableCell>
            <TableCell class="text-right">
              <Button v-if="o.status === 'paid'" size="xs" variant="outline" @click="requestRefund(o)">申请退款</Button>
            </TableCell>
          </TableRow>
          <TableEmpty v-if="!orders.length" :colspan="7">还没有支付订单。买家建单后会出现在这里。</TableEmpty>
        </TableBody>
      </Table>
    </section>

    <section class="ep-card">
      <h2>退款审核</h2>
      <Table>
        <TableHeader><TableRow>
          <TableHead>退款单</TableHead><TableHead>订单号</TableHead><TableHead>金额</TableHead>
          <TableHead>原因</TableHead><TableHead>状态</TableHead><TableHead class="text-right">操作</TableHead>
        </TableRow></TableHeader>
        <TableBody>
          <TableRow v-for="r in refunds" :key="r.id">
            <TableCell><code>{{ r.refund_no }}</code></TableCell>
            <TableCell><code>{{ r.biz_order_no }}</code></TableCell>
            <TableCell>{{ yuan(r.amount_fen) }}</TableCell>
            <TableCell>{{ r.reason || '—' }}</TableCell>
            <TableCell><Badge variant="secondary">{{ STATUS_LABEL[r.status] || r.status }}</Badge></TableCell>
            <TableCell class="text-right">
              <span v-if="r.status === 'pending_review'" class="ep-ops">
                <Button size="xs" @click="decide(r, true)">批准</Button>
                <Button size="xs" variant="outline" @click="decide(r, false)">拒绝</Button>
              </span>
            </TableCell>
          </TableRow>
          <TableEmpty v-if="!refunds.length" :colspan="6">没有退款申请。</TableEmpty>
        </TableBody>
      </Table>
      <p class="ep-note">退款审核在支付配置通用项里控制：开启时申请先待审，批准后渠道单等待原路退款与退款事件回收权益、手工单批准即回收；关闭时发起即按批准路径执行。真实支付总开关不挡退款。</p>
    </section>

    <section class="ep-card">
      <h2>已开通权益</h2>
      <Table>
        <TableHeader><TableRow>
          <TableHead>买家凭证</TableHead><TableHead>内容</TableHead><TableHead>开通时间</TableHead><TableHead>到期</TableHead><TableHead class="text-right">操作</TableHead>
        </TableRow></TableHeader>
        <TableBody>
          <TableRow v-for="e in entitlements" :key="e.id">
            <TableCell>{{ e.user_key }}</TableCell>
            <TableCell>{{ e.collection_title || e.post_title || '—' }}</TableCell>
            <TableCell>{{ e.grantedAt }}</TableCell>
            <TableCell>{{ e.expires_at || '永久' }}</TableCell>
            <TableCell class="text-right">
              <Button size="icon-xs" variant="ghost" aria-label="撤销权益" @click="revoke(e.id)"><Trash2 /></Button>
            </TableCell>
          </TableRow>
          <TableEmpty v-if="!entitlements.length" :colspan="5">还没有已开通权益。</TableEmpty>
        </TableBody>
      </Table>
    </section>
  </div>
</template>

<style scoped>
.ep { display: flex; flex-direction: column; gap: 16px; font-size: 14px; }
.ep-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; }
.ep-head__label { font-size: 11px; letter-spacing: .18em; opacity: .55; margin: 0; }
.ep-head__title { font-size: 22px; margin: 4px 0; }
.ep-head__lead { opacity: .7; margin: 0; max-width: 720px; }
.ep-channels { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.ep-channels__hint, .ep-note { opacity: .6; font-size: 12px; }
.ep-card { border: 1px solid color-mix(in srgb, currentColor 14%, transparent); border-radius: 14px; padding: 16px; background: color-mix(in srgb, currentColor 3%, transparent); }
.ep-card h2 { font-size: 15px; margin: 0 0 12px; display: flex; align-items: center; gap: 6px; }
.ep-form { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 12px; align-items: end; }
.ep-field { display: flex; flex-direction: column; gap: 6px; }
.ep-sub { display: block; opacity: .55; }
.ep-ops { display: inline-flex; gap: 6px; }
code { font-size: 12px; }
</style>
