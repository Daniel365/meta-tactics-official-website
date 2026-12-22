/**
 * 定时任务总览：每个任务的 cron、人话描述、上次结果、下次时间。
 * 内容源页（/admin/trends）顶部那排状态卡就读它。
 */
export default defineEventHandler((event) => {
  requireAdmin(event)
  return getSchedulerSnapshot()
})
