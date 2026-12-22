/**
 * 首页雷达：只读缓存，不现抓。
 * 现抓会卡首屏（HN/GitHub 各 9 秒超时），采集交给后台「立即抓取」和启动任务。
 * 首页真正展示的是 /api/aihot 的中文内容，这里只留 last30days 的深研简报。
 */
export default defineEventHandler(() => {
  const db = useDb()
  const meta = (db.prepare("SELECT value FROM settings WHERE key = 'trends_meta'").get() as { value: string } | undefined)?.value
  return { items: [], meta: meta ? JSON.parse(meta) : null, digest: getDigest(db) }
})
