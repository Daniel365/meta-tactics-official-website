/**
 * 单条热点 / 故事详情：AIHOT 的 /api/v1/stories/:id 给多源综述 + 时间线。
 * 服务端带 1 小时内存缓存（AIHOT 同一 IP 每小时 150 次上限），前端弹窗直接读。
 */
export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id') ?? ''
  if (!id) throw createError({ statusCode: 400, statusMessage: '缺少 story id' })
  const story = await fetchStory(id)
  if (!story) throw createError({ statusCode: 404, statusMessage: '没有这条故事' })
  return story
})
