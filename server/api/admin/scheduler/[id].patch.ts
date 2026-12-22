/**
 * 改一个定时任务：开关（enabled）或 cron 表达式。
 * 传 run=true 则忽略这两项，直接跑一次（后台「立即运行」按钮）。
 */
export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const id = getRouterParam(event, 'id')!
  const body = await readBody<{ enabled?: unknown; cron?: unknown; run?: unknown }>(event).catch(() => ({} as Record<string, unknown>))
  if (body?.run === true) return runTaskNow(id)
  const patch: { enabled?: boolean; cron?: string } = {}
  if (typeof body?.enabled === 'boolean') patch.enabled = body.enabled
  if (typeof body?.cron === 'string') patch.cron = body.cron
  if (!Object.keys(patch).length) throw createError({ statusCode: 400, statusMessage: '要改点什么：enabled 或 cron' })
  return updateTask(id, patch)
})
