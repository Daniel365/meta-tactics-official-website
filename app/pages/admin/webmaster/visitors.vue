<script setup lang="ts">
import { Bookmark, Clock3, SearchX, Sparkles, Users } from 'lucide-vue-next'
import { Badge } from '@/components/ui/badge'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow, TableEmpty } from '@/components/ui/table'

definePageMeta({ layout: 'admin', middleware: 'admin' })
useHead({ title: '后台 · 访客与画像', meta: [{ name: 'robots', content: 'noindex,nofollow' }] })

const { data: content } = await useFetch<any>('/api/admin/analytics/content?days=30', {
  default: () => ({ content: [], searches: [], no_result_searches: [] }),
})
const { data: segments } = await useFetch<any>('/api/admin/analytics/segments', {
  default: () => ({ segment_counts: {}, top_interests: [], profiles: [] }),
})

const SEGMENT_LABEL: Record<string, string> = {
  new_visitor: '新访客', returning_visitor: '回访访客', technical_reader: '技术读者',
  paid_intent: '付费意向', collector: '收藏型', finisher: '完读型', paywall_hesitant: '付费墙犹豫者',
  registered_user: '注册用户', paying_user: '付费用户',
}
const STAGE_LABEL: Record<string, string> = {
  visitor: '访客', engaged: '深度阅读', interested: '产生兴趣', paywall: '到达付费墙',
  registered: '已注册', purchased: '已购买', unknown: '未知阶段',
}
const segmentRows = computed(() => Object.entries(segments.value?.segment_counts || {}).map(([key, count]) => ({
  key, label: SEGMENT_LABEL[key] || key, count,
})))
function segmentText(tags?: string[]) {
  return (tags || []).map((tag) => SEGMENT_LABEL[tag] || tag).join(' / ') || '未分群'
}
</script>

<template>
  <AdminPage
    eyebrow="VISITORS / 停留 · 兴趣"
    title="访客与画像"
    lead="临时访客按 guest 主体统计：来了多少、对什么感兴趣、在哪停留久；注册后历史行为归并到用户。"
  >
    <div class="wv-columns">
      <AdminPanel title="分群">
        <ul v-if="segmentRows.length" class="wv-rows">
          <li v-for="item in segmentRows" :key="item.key">
            <span><Users />{{ item.label }}</span><strong>{{ item.count }}</strong>
          </li>
        </ul>
        <p v-else class="wv-empty">暂无分群数据。</p>
      </AdminPanel>

      <AdminPanel title="Top 兴趣">
        <ul v-if="segments.top_interests?.length" class="wv-rows">
          <li v-for="item in segments.top_interests" :key="item.label">
            <span><Sparkles />{{ item.label }}</span><strong>{{ item.score }}</strong>
          </li>
        </ul>
        <p v-else class="wv-empty">暂无兴趣信号。</p>
      </AdminPanel>

      <AdminPanel title="搜索无结果词">
        <ul v-if="content.no_result_searches?.length" class="wv-rows">
          <li v-for="item in content.no_result_searches" :key="item.keyword_normalized">
            <span><SearchX />{{ item.keyword_normalized }}</span><strong>{{ item.searches }} 次</strong>
          </li>
        </ul>
        <p v-else class="wv-empty">暂无无结果搜索。</p>
      </AdminPanel>
    </div>

    <AdminPanel title="内容停留榜" description="近 30 天按活跃停留与完读进度看内容吸引力。" flush>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>内容</TableHead>
            <TableHead class="w-24">浏览</TableHead>
            <TableHead class="w-24">访客</TableHead>
            <TableHead class="w-32">平均停留</TableHead>
            <TableHead class="w-28">完读进度</TableHead>
            <TableHead class="w-24">收藏</TableHead>
            <TableHead class="w-24">付费墙</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow v-for="item in content.content" :key="`${item.post_id}-${item.title}`">
            <TableCell class="wv-title">{{ item.title || '页面' }}</TableCell>
            <TableCell>{{ item.page_views }}</TableCell>
            <TableCell>{{ item.unique_visitors }}</TableCell>
            <TableCell><span class="wv-inline"><Clock3 />{{ Math.round(item.avg_active_seconds || 0) }} 秒</span></TableCell>
            <TableCell>{{ Math.round((item.avg_reading_progress || 0) * 100) }}%</TableCell>
            <TableCell><span class="wv-inline"><Bookmark />{{ item.bookmark_count }}</span></TableCell>
            <TableCell>{{ item.paywall_views }}</TableCell>
          </TableRow>
          <TableEmpty v-if="!content.content?.length" :colspan="7">暂无内容停留数据。</TableEmpty>
        </TableBody>
      </Table>
    </AdminPanel>

    <AdminPanel title="最近访客画像" description="规则分群与兴趣分可解释，不推断敏感属性。">
      <ul v-if="segments.profiles?.length" class="wv-profiles">
        <li v-for="profile in segments.profiles" :key="`${profile.guest_id}-${profile.user_id}`">
          <span class="wv-profile__main">
            <strong>{{ profile.user_id ? `用户 #${profile.user_id}` : '临时访客' }}</strong>
            <small>{{ segmentText(profile.segment_tags) }}</small>
          </span>
          <span class="wv-profile__meta">访问 {{ profile.visit_count }} 次 · 停留 {{ profile.total_active_seconds }} 秒</span>
          <Badge variant="outline">{{ STAGE_LABEL[profile.funnel_stage] || profile.funnel_stage || '未知阶段' }}</Badge>
        </li>
      </ul>
      <p v-else class="wv-empty">暂无访客画像。</p>
    </AdminPanel>
  </AdminPage>
</template>

<style scoped>
.wv-columns { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14px; align-items: start; }
.wv-rows, .wv-profiles { list-style: none; margin: 0; padding: 0; }
.wv-rows li { display: flex; align-items: center; justify-content: space-between; gap: 14px; padding: 9px 0; border-top: 1px solid var(--adm-line); font-size: 13px; color: var(--adm-ink-muted); }
.wv-rows li:first-child { border-top: 0; padding-top: 0; }
.wv-rows li:last-child { padding-bottom: 0; }
.wv-rows li > span { display: inline-flex; align-items: center; gap: 7px; min-width: 0; overflow-wrap: anywhere; }
.wv-rows svg { width: 14px; height: 14px; flex: 0 0 auto; color: var(--adm-accent); }
.wv-rows strong { color: var(--adm-ink); font-weight: 550; white-space: nowrap; }
.wv-empty { margin: 0; font-size: 12.5px; line-height: 1.6; color: var(--adm-ink-dim3); }
.wv-title { min-width: 260px; white-space: normal; font-weight: 550; color: var(--adm-ink); }
.wv-inline { display: inline-flex; align-items: center; gap: 6px; white-space: nowrap; }
.wv-inline svg { width: 14px; height: 14px; color: var(--adm-ink-dim3); }
.wv-profiles li { display: grid; grid-template-columns: minmax(0, 1fr) auto auto; align-items: center; gap: 14px; padding: 11px 0; border-top: 1px solid var(--adm-line); }
.wv-profiles li:first-child { border-top: 0; padding-top: 0; }
.wv-profiles li:last-child { padding-bottom: 0; }
.wv-profile__main { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.wv-profile__main strong { font-size: 13.5px; font-weight: 550; color: var(--adm-ink); }
.wv-profile__main small { font-size: 12px; color: var(--adm-ink-dim3); overflow-wrap: anywhere; }
.wv-profile__meta { font-size: 12.5px; color: var(--adm-ink-muted); white-space: nowrap; }
@media (max-width: 1100px) { .wv-columns { grid-template-columns: 1fr; } }
@media (max-width: 720px) {
  .wv-profiles li { grid-template-columns: minmax(0, 1fr) auto; }
  .wv-profile__meta { grid-column: 1 / -1; }
}
</style>
