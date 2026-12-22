/**
 * 定时任务注册表：每个任务一条 registerTask()，调度器只管「什么时候跑、跑得怎么样」。
 *
 * 加一个新定时任务 = 在这里多写一个 registerTask()，其余（开关 / cron / 状态落库 /
 * 后台列表 / 手动运行）都由 server/utils/scheduler.ts 和 /admin/trends 的「定时任务」区接手。
 *
 * 三个内容源任务：
 *   - aihot      首页「AI 圈最近，在发生什么」的热点榜 + 精选
 *   - trends     英文社区雷达（HN / GitHub / Reddit），给深研当素材
 *   - digest     last30days 跨平台深研简报（本机没装 skill 就跳过，不算失败）
 */
import { syncAihot } from './aihot'
import { collectDigest, getDigest, last30daysInstalled, saveDigest, syncTrends, trendsQuery } from './trends'
import { registerTask, type TaskResult } from './scheduler'

/** AIHOT 同一 IP 每小时 150 次总上限：默认 6 小时一次，一天 4 次，留足手动刷新的余量 */
const AIHOT_CRON = '0 */6 * * *'
/** 英文雷达不上首页，一天一次够 */
const TRENDS_CRON = '30 7 * * *'
/** 深研简报要跑本机 skill（最长 90 秒），三天一次 */
const DIGEST_CRON = '0 4 */3 * *'

registerTask({
  id: 'aihot',
  name: 'AIHOT 快照',
  description: '首页「AI 圈最近，在发生什么」的热点榜与精选。两个端点任一挂掉只记错误，不清空缓存。',
  defaultCron: AIHOT_CRON,
  run: async (): Promise<TaskResult> => {
    const { message, status } = await syncAihot(useDb(), { window: '7d', mode: 'selected' })
    return { status, message }
  },
})

registerTask({
  id: 'trends',
  name: '社区雷达',
  description: 'Hacker News / GitHub / Reddit 英文信号，按后台上次用的主题词抓一轮，写进 trends 表。',
  defaultCron: TRENDS_CRON,
  run: async (): Promise<TaskResult> => {
    const db = useDb()
    const r = await syncTrends(db, trendsQuery(db))
    return { message: `「${r.meta.query}」抓到 ${r.count} 条 · 可用源 ${r.ok}/${r.total}` }
  },
})

registerTask({
  id: 'digest',
  name: '跨平台深研简报',
  description: '调用本机 last30days-skill 出一份带引用的简报，首页「跨平台深研」读它。没装 skill 就跳过。',
  defaultCron: DIGEST_CRON,
  run: async (): Promise<TaskResult> => {
    const db = useDb()
    if (!last30daysInstalled()) return { status: 'skipped', message: '本机没装 last30days-skill' }
    const query = trendsQuery(db)
    const cur = getDigest(db)
    // 简报还在 72 小时内且非空：不重复烧一次 skill
    if (cur && cur.clusters.length && Date.now() - Date.parse(cur.generated_at) < 72 * 3600_000) {
      return { status: 'skipped', message: `简报还新（${cur.topic} · ${cur.clusters.length} 个焦点）` }
    }
    const digest = await collectDigest(query)
    if (!digest.clusters.length) return { status: 'skipped', message: `「${query}」这次没聚出焦点，保留上一版` }
    saveDigest(db, digest)
    return { message: `「${query}」→ ${digest.clusters.length} 个焦点` }
  },
})
