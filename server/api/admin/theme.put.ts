/**
 * 首页主题切换（墨黑 / 纸白）。后台顶栏直接调，不需要提交整份 profile。
 */
export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const body = await readBody<{ theme?: unknown }>(event)
  const theme = body?.theme
  if (theme !== 'dark' && theme !== 'light') throw createError({ statusCode: 400, statusMessage: '主题只能是 dark 或 light' })
  const current = getProfile()
  current.theme = theme
  setSetting('profile', current)
  return { theme }
})
