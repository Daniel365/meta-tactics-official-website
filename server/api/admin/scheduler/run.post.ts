/**
 * 立即跑一个定时任务（不等 cron）。跑的是真的那一份逻辑，不是复制品。
 * 内容源页的「立即运行」和以后任何任务的手动触发都走这里。
 */
export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const body = await readBody<{ id?: string; opts?: Record<string, any> }>(event).catch(() => ({} as { id?: string }))
  const id = String(body?.id ?? '').trim()
  if (!id) throw createError({ statusCode: 400, statusMessage: '缺 id：告诉调度器跑哪个任务' })
  return runTaskNow(id, body?.opts)
})
