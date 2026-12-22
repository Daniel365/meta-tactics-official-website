/**
 * 后台「深研」：调用本机的 last30days-skill 引擎，返回结构化 JSON 的摘要字段。
 * 没装 skill 时明确告诉前端（installed:false），不假装成功。
 * 落库逻辑和定时任务 digest 是同一份（syncDigest）。
 */
export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const body = await readBody<{ topic?: string }>(event).catch(() => ({} as { topic?: string }))
  const topic = (body?.topic ?? '').trim()
  if (!topic) throw createError({ statusCode: 400, message: '先填一个主题' })
  if (!last30daysInstalled()) return { installed: false, topic, items: [], status: {} }

  let out: Awaited<ReturnType<typeof syncDigest>>
  try {
    out = await syncDigest(useDb(), topic)
  } catch (e: any) {
    // execFile 的参数顺序是 (err, stdout, stderr)，err 对象上挂着 stderr 字段
    const msg = String(e?.stderr || e?.message || e).slice(0, 300)
    throw createError({ statusCode: 502, message: `last30days 运行失败：${msg}` })
  }
  const { digest, data } = out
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
