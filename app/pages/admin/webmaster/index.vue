<script setup lang="ts">
import { Bot, CheckCircle2, Circle, Clock3, ExternalLink, FileSearch, Globe, Loader2, MousePointerClick, Send, Users } from 'lucide-vue-next'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { toast } from 'vue-sonner'
import { errText } from '~/composables/useAdmin'

definePageMeta({ layout: 'admin', middleware: 'admin' })
useHead({ title: '后台 · 站长工作台', meta: [{ name: 'robots', content: 'noindex,nofollow' }] })

const { data: overview } = await useFetch<any>('/api/admin/analytics/overview?days=7', { default: () => ({}) })
const { data: health, refresh: refreshHealth } = await useFetch<any>('/api/admin/seo/health', { default: () => ({}) })
const submitResult = ref<any>(null)
const submitting = ref('')

const channels = [
  { key: 'baidu', label: '百度普通收录' },
  { key: 'google', label: 'Google sitemap' },
  { key: 'bing', label: 'Bing sitemap' },
  { key: 'indexnow', label: 'IndexNow 推送' },
]
const SOURCE_LABEL: Record<string, string> = {
  direct: '直接访问', search: '搜索引擎', social: '社交平台', referral: '外链推荐', internal: '站内跳转', unknown: '未知来源',
}
const FUNNEL_LABEL: Record<string, string> = {
  page_view: '页面浏览', page_engage: '活跃停留', content_click: '内容点击', search: '站内搜索',
  bookmark_add: '收藏', paywall_view: '看到付费墙', purchase_click: '点击购买',
  auth_register: '注册', auth_login: '登录', cashier_open: '打开收银台', cashier_paid: '支付成功',
}
const funnelRows = computed(() => Object.entries(overview.value?.funnel || {}).map(([key, value]: [string, any]) => ({
  key, label: FUNNEL_LABEL[key] || key, events: value?.events ?? 0, visitors: value?.visitors ?? 0,
})))

async function submit(channel: string) {
  if (submitting.value) return
  submitting.value = channel
  try {
    submitResult.value = await $fetch('/api/admin/seo/submit', { method: 'POST', body: { channel } })
    toast.success(submitResult.value?.ok ? '已处理提交' : '提交未完成', {
      description: submitResult.value?.note || submitResult.value?.reason || undefined,
    })
  } catch (e: any) {
    submitResult.value = e?.data || { ok: false, reason: errText(e) }
    toast.error('提交失败', { description: submitResult.value.reason || errText(e) })
  } finally {
    submitting.value = ''
    await refreshHealth()
  }
}
</script>

<template>
  <AdminPage
    eyebrow="WEBMASTER / SEO · 收录"
    title="站长工作台"
    lead="访客、内容健康、收录就绪与 GEO 引用放在一处看；正式域名未就绪时只做检测，不向搜索引擎外发。"
  >
    <div class="wm-stats">
      <AdminStat label="近 7 天访客" :value="overview.visitors ?? 0" :hint="`会话 ${overview.sessions ?? 0} · 回访 ${overview.returning_visitors ?? 0} · 爬虫会话 ${overview.bot_sessions ?? 0}`">
        <Users />
      </AdminStat>
      <AdminStat label="平均活跃停留" :value="`${overview.avg_active_seconds ?? 0} 秒`" hint="只算页面可见的活跃停留，切后台暂停。">
        <Clock3 />
      </AdminStat>
      <AdminStat label="可收录 URL" :value="health.indexing?.indexable_url_count ?? 0" :hint="health.canonical_origin_configured ? health.canonical_origin : '正式域名尚未在后台配置'">
        <Globe />
      </AdminStat>
      <AdminStat label="GEO 引用率" :value="health.geo?.citation_rate != null ? `${health.geo.citation_rate}%` : '—'" :hint="`抽查 ${health.geo?.checks_total ?? 0} 次 · 已引用 ${health.geo?.cited_total ?? 0} 次`">
        <Bot />
      </AdminStat>
    </div>

    <AdminPanel
      title="收录就绪检测"
      :description="health.indexing?.ready_to_submit
        ? '正式域名已就绪，可以逐渠道验证并提交。提交只缩短发现时间，不保证抓取、收录或 AI 引用。'
        : `还不能真正提交收录：${health.indexing?.blocked_reason || '正式域名未就绪'}。localhost 搜索引擎抓不到；先定正式域名、部署 HTTPS 并在后台站点设置填域名，下面清单会逐项变绿。`"
    >
      <template #actions>
        <Badge :variant="health.indexing?.ready_to_submit ? 'secondary' : 'outline'">
          {{ health.indexing?.ready_to_submit ? '可提交' : '未就绪' }}
        </Badge>
      </template>
      <ul class="wm-checks">
        <li v-for="item in health.indexing?.checklist || []" :key="item.key">
          <component :is="item.status === 'ready' ? CheckCircle2 : Circle" :class="item.status === 'ready' ? 'is-ready' : 'is-blocked'" />
          <span><strong>{{ item.label }}</strong><small>{{ item.detail }}</small></span>
          <Badge variant="outline">{{ item.status === 'ready' ? '就绪' : '待处理' }}</Badge>
        </li>
        <li v-if="!(health.indexing?.checklist || []).length" class="wm-empty">暂无检测结果。</li>
      </ul>
      <div class="wm-actions">
        <Button
          v-for="channel in channels"
          :key="channel.key"
          variant="outline"
          :disabled="!health.indexing?.ready_to_submit || submitting === channel.key"
          @click="submit(channel.key)"
        >
          <Loader2 v-if="submitting === channel.key" class="animate-spin" />
          <Send v-else />
          {{ submitting === channel.key ? '提交中…' : `提交${channel.label}` }}
        </Button>
      </div>
      <p v-if="submitResult" class="wm-result">
        {{ submitResult.ok ? '已处理' : '未提交' }}：{{ submitResult.action || submitResult.note || submitResult.reason || submitResult.status || '' }}
        <span v-if="submitResult.sitemap_url">sitemap：{{ submitResult.sitemap_url }}</span>
      </p>
      <ul v-if="health.submissions?.length" class="wm-rows">
        <li v-for="item in health.submissions" :key="item.id">
          <span><strong>{{ item.channel }}</strong><small>{{ item.created_at }} · {{ item.receipt }}</small></span>
          <Badge variant="outline">{{ item.status }}</Badge>
        </li>
      </ul>
    </AdminPanel>

    <div class="wm-columns">
      <AdminPanel title="内容健康">
        <ul class="wm-rows">
          <li><span>已发布文章 / 合集</span><strong>{{ health.posts_total ?? 0 }} / {{ health.collections_total ?? 0 }}</strong></li>
          <li><span>缺摘要 / 缺封面 / 缺作者</span><strong>{{ health.posts_missing_summary ?? 0 }} / {{ health.posts_missing_cover ?? 0 }} / {{ health.posts_missing_author ?? 0 }}</strong></li>
          <li><span>孤儿文章 / 重定向</span><strong>{{ health.orphan_posts ?? 0 }} / {{ health.redirects_total ?? 0 }}</strong></li>
        </ul>
      </AdminPanel>

      <AdminPanel title="收录与发现">
        <ul class="wm-rows">
          <li><span>canonical 域名</span><strong>{{ health.canonical_origin || '—' }}</strong></li>
          <li><span>AI 训练爬虫</span><strong>{{ health.ai_training_crawlers_allowed ? '允许' : '不允许' }}</strong></li>
          <li>
            <span>公开文件</span>
            <span class="wm-links">
              <a href="/robots.txt" target="_blank" rel="noopener">robots<ExternalLink /></a>
              <a href="/sitemap.xml" target="_blank" rel="noopener">sitemap<ExternalLink /></a>
              <a href="/feed.xml" target="_blank" rel="noopener">RSS<ExternalLink /></a>
              <a href="/llms.txt" target="_blank" rel="noopener">llms<ExternalLink /></a>
            </span>
          </li>
        </ul>
        <p class="wm-note">搜索型 AI 爬虫默认放行；付费正文不进入公开文件。</p>
      </AdminPanel>
    </div>

    <div class="wm-columns">
      <AdminPanel title="来源构成" description="近 7 天会话按来源归类。">
        <ul v-if="overview.sources?.length" class="wm-rows">
          <li v-for="item in overview.sources" :key="item.source">
            <span>{{ SOURCE_LABEL[item.source] || item.source }}</span><strong>{{ item.sessions }} 会话</strong>
          </li>
        </ul>
        <p v-else class="wm-empty">暂无来源数据。</p>
      </AdminPanel>

      <AdminPanel title="漏斗事件" description="事件次数与触达访客数。">
        <ul v-if="funnelRows.length" class="wm-rows">
          <li v-for="item in funnelRows" :key="item.key">
            <span class="wm-funnel"><MousePointerClick />{{ item.label }}</span>
            <strong>{{ item.events }} 次 / {{ item.visitors }} 人</strong>
          </li>
        </ul>
        <p v-else class="wm-empty">暂无漏斗事件。</p>
      </AdminPanel>
    </div>

    <AdminPanel title="GEO 引用检测" :description="health.geo?.note || '记录 AI 搜索是否引用官网。'">
      <template #actions>
        <Button as="a" href="/admin/webmaster/geo" variant="outline" size="sm"><FileSearch />记录抽查</Button>
      </template>
      <ul class="wm-rows">
        <li><span>抽查 / 已引用</span><strong>{{ health.geo?.checks_total ?? 0 }} / {{ health.geo?.cited_total ?? 0 }}</strong></li>
        <li v-for="bot in health.geo?.bot_sessions_30d || []" :key="bot.bot_name">
          <span>近 30 天爬虫 · {{ bot.bot_name }}</span><strong>{{ bot.sessions }} 会话</strong>
        </li>
      </ul>
    </AdminPanel>
  </AdminPage>
</template>

<style scoped>
.wm-stats { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; }
.wm-columns { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; align-items: start; }
.wm-checks, .wm-rows { list-style: none; margin: 0; padding: 0; }
.wm-checks li { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: 10px; padding: 10px 0; border-top: 1px solid var(--adm-line); }
.wm-checks li:first-child { border-top: 0; padding-top: 0; }
.wm-checks svg { width: 17px; height: 17px; }
.wm-checks .is-ready { color: var(--adm-ok); }
.wm-checks .is-blocked { color: var(--adm-ink-dim4); }
.wm-checks span { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.wm-checks strong { font-size: 13.5px; font-weight: 550; color: var(--adm-ink); }
.wm-checks small { font-size: 12px; line-height: 1.5; color: var(--adm-ink-dim3); overflow-wrap: anywhere; }
.wm-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 16px; }
.wm-result { margin: 14px 0 0; font-size: 12.5px; line-height: 1.65; color: var(--adm-ink-muted); overflow-wrap: anywhere; }
.wm-rows li { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 9px 0; border-top: 1px solid var(--adm-line); font-size: 13px; color: var(--adm-ink-muted); }
.wm-rows li:first-child { border-top: 0; padding-top: 0; }
.wm-rows li:last-child { padding-bottom: 0; }
.wm-rows strong { color: var(--adm-ink); font-weight: 550; text-align: right; overflow-wrap: anywhere; }
.wm-rows li > span:first-child { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.wm-rows small { font-size: 11.5px; color: var(--adm-ink-dim3); overflow-wrap: anywhere; }
.wm-links { display: inline-flex; flex-wrap: wrap; justify-content: flex-end; gap: 6px 12px; }
.wm-links a { display: inline-flex; align-items: center; gap: 4px; color: var(--adm-ink); text-decoration: none; }
.wm-links a:hover { color: var(--adm-accent); }
.wm-links svg { width: 12px; height: 12px; }
.wm-note, .wm-empty { margin: 12px 0 0; font-size: 12.5px; line-height: 1.6; color: var(--adm-ink-dim3); }
.wm-empty { margin-top: 0; }
.wm-funnel { flex-direction: row !important; align-items: center; gap: 7px !important; }
.wm-funnel svg { width: 14px; height: 14px; color: var(--adm-accent); }
@media (max-width: 1100px) { .wm-stats { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 820px) { .wm-columns { grid-template-columns: 1fr; } }
@media (max-width: 560px) {
  .wm-stats { grid-template-columns: 1fr; }
  .wm-checks li { grid-template-columns: auto minmax(0, 1fr); }
  .wm-checks :deep([data-slot='badge']) { grid-column: 2; justify-self: start; }
}
</style>
