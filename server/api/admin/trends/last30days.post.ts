/**
 * 后台「深研」：调用本机的 last30days-skill 引擎，返回结构化 JSON 的摘要字段。
 * 没装 skill 时明确告诉前端（installed:false），不假装成功。
 */
export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const body = await readBody<{ topic?: string }>(event).catch(() => ({} as { topic?: string }))
  const topic = (body?.topic ?? '').trim()
  if (!topic) throw createError({ statusCode: 400, statusMessage: '先填一个主题' })
  if (!last30daysInstalled()) return { installed: false, topic, items: [], status: {} }

  let raw: string
  try {
    raw = await runLast30days(topic, 'json')
  } catch (e: any) {
    throw createError({ statusCode: 502, statusMessage: `last30days 运行失败：${String(e?.stderr || e?.message || e).slice(0, 300)}` })
  }
  let data: any
  try {
    data = JSON.parse(raw.slice(raw.indexOf('{')))
  } catch {
    throw createError({ statusCode: 502, statusMessage: 'last30days 输出不是合法 JSON' })
  }
  // 顺手落库：首页「深研简报」读的就是这份（后台深研 = 刷新首页简报）
  const digest = shapeDigest(topic, data)
  const db = useDb()
  saveDigest(db, digest)
  // 深研条目也进雷达列表（source 标成 L30），让首页能看到跨平台结果
  const l30: Trend[] = digest.clusters.map((c) => ({
    kind: 'digest',
    source: 'L30',
    title: c.title,
    summary: c.summary,
    url: c.url,
    score: c.score,
    comments: c.comments,
    published_at: digest.generated_at,
  }))
  if (l30.length) saveTrends(db, l30)

  const items = (data.results ?? []).slice(0, 12).map((r: any) => ({
    source: r.source ?? '',
    title: r.title ?? '',
    summary: r.summary ?? '',
    url: r.url ?? '',
    score: r.engagement?.points ?? r.engagement?.likes ?? 0,
    comments: r.engagement?.comments ?? 0,
  }))
  return { installed: true, topic, items, digest, status: data.source_status ?? {}, generated_at: data.generated_at }
})
