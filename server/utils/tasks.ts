/**
 * 定时任务注册表：每个任务一条 registerTask()，调度器（server/utils/scheduler.ts）只管
 * 「什么时候跑、跑得怎么样」。
 *
 * 加一个新定时任务 = 在这里多写一个 registerTask()，其余（开关 / cron / 上次结果 / 下次时间 /
 * 后台列表 / 手动运行）都由调度器与 /admin/tasks「定时任务」页接手，不用碰别的地方。
 *
 * 现在挂着的三个（都服务 /admin/trends「内容来源」）：
 *   - aihot   首页「AI 圈最近，在发生什么」的热点榜 + 精选
 *   - trends  英文社区雷达（HN / GitHub / Reddit），给深研当素材
 *   - digest  last30days 跨平台深研简报（本机没装 skill 就跳过，不算失败）
 */
import { isPluginEnabled, runAdminPlugin } from './admin-plugins'
import { isInitialized } from './auth'
import { syncAihot } from './aihot'
import { cfgNumber, cfgString } from './config'
import { getDigest, last30daysInstalled, syncDigest, syncTrends, trendsQuery } from './trends'
import { registerTask, type TaskResult } from './scheduler'
import { assistantPatrol } from './assistant'

/** AIHOT 同一 IP 每小时 150 次总上限：默认 6 小时一次，一天 4 次，给手动刷新留足余量 */
const AIHOT_CRON = '0 */6 * * *'
/** 英文雷达不上首页，一天一次够 */
const TRENDS_CRON = '30 7 * * *'
/** 深研简报要跑本机 skill（最长 90 秒），三天一次 */
const DIGEST_CRON = '0 4 */3 * *'

/** 由 server/plugins/scheduler.ts 在启动时调用；显式函数调用，打包器不会把注册代码摇掉 */
export function registerBuiltinTasks() {
  registerTask({
    id: 'aihot',
    name: 'AIHOT 快照',
    description: '首页「AI 圈最近，在发生什么」的热点榜与精选。两个端点任一挂掉只记错误，不清空缓存。',
    defaultCron: AIHOT_CRON,
    run: async (opts): Promise<TaskResult> => {
      const win = opts?.window === '24h' || opts?.window === '7d' ? opts.window : (cfgString('aihot.default_window') as '24h' | '7d')
      const mode = opts?.mode === 'all' || opts?.mode === 'selected' ? opts.mode : (cfgString('aihot.default_mode') as 'selected' | 'all')
      const { message, status } = await syncAihot(useDb(), { window: win, mode })
      return { status, message }
    },
  })

  registerTask({
    id: 'trends',
    name: '社区雷达',
    description: 'Hacker News / GitHub / Reddit 英文信号，按后台上次用的主题词抓一轮，写进 trends 表。',
    defaultCron: TRENDS_CRON,
    run: async (opts): Promise<TaskResult> => {
      const db = useDb()
      // 后台「内容来源」填了主题词手动抓时，用这一次的词（syncTrends 会把它记成下次定时用的主题词）
      const q = typeof opts?.query === 'string' ? opts.query : ''
      const r = await syncTrends(db, q || trendsQuery(db))
      return { message: `「${r.meta.query}」抓到 ${r.count} 条 · 可用源 ${r.ok}/${r.total}` }
    },
  })

  registerTask({
    id: 'digest',
    name: '跨平台深研简报',
    description: '调用本机 last30days-skill 出一份带引用的简报，首页「跨平台深研」读它。没装 skill 就跳过。',
    defaultCron: DIGEST_CRON,
    run: async (opts): Promise<TaskResult> => {
      const db = useDb()
      if (!last30daysInstalled()) return { status: 'skipped', message: '本机没装 last30days-skill' }
      // 后台手动「深研」会传 { topic }：指定主题词、不等保鲜期（配置中心 trends.digest_fresh_hours）
      const manual = typeof opts?.topic === 'string' && opts.topic.trim()
      const query = manual ? String(opts!.topic).trim() : trendsQuery(db)
      const cur = getDigest(db)
      // 定时跑时，简报还在保鲜期内且非空就不重复烧一次 skill
      const fresh = cur && cur.clusters.length && Date.now() - Date.parse(cur.generated_at) < cfgNumber('trends.digest_fresh_hours') * 3600_000
      if (!manual && opts?.force !== true && fresh) {
        return { status: 'skipped', message: `简报还新（${cur.topic} · ${cur.clusters.length} 个焦点）` }
      }
      const { digest } = await syncDigest(db, query)
      if (!digest.clusters.length) return { status: 'skipped', message: `「${query}」这次没聚出焦点，保留上一版` }
      return { message: `「${query}」→ ${digest.clusters.length} 个焦点` }
    },
  })

  // 管理端插件「运维巡检助手」的定时任务扩展点：默认关闭，管理员在定时任务页开启后才跑；
  // 官网未初始化时直接跳过（不建插件表、不触发初始化），插件停用时也跳过。
  registerTask({
    id: 'admin-plugin-ops-inspection',
    name: '运维巡检（管理插件）',
    description: '只读对照 PORTS.md 与 scripts/lib/projects.mjs 端口登记并逐端口探活；登记不一致只生成提议。默认关闭。',
    defaultCron: '15 */6 * * *',
    defaultEnabled: false,
    run: async (): Promise<TaskResult> => {
      if (!isInitialized()) return { status: 'skipped', message: '官网未初始化，巡检跳过（不触发初始化）' }
      if (!isPluginEnabled('ops-inspection')) return { status: 'skipped', message: '运维巡检插件已停用' }
      const r = await runAdminPlugin('ops-inspection', 'scheduler')
      return { status: r.connection === 'disconnected' ? 'error' : 'ok', message: r.summary }
    },
  })

  // 管理助手只读巡检（P2）：默认关闭，管理员在定时任务页开启；只聚合研判不写业务。
  registerTask({
    id: 'assistant-patrol',
    name: '管理助手巡检（只读）',
    description: '聚合书库/章节/入口/雷达异常并研判；不写业务、不自动执行高风险操作。默认关闭。',
    defaultCron: '30 8 * * *',
    defaultEnabled: false,
    run: async (): Promise<TaskResult> => {
      if (!isInitialized()) return { status: 'skipped', message: '官网未初始化，巡检跳过' }
      return assistantPatrol()
    },
  })
}
