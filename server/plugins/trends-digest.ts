/**
 * 启动时补一次深研简报：简报缺失或超过 72 小时就后台跑一遍 last30days-skill，
 * 跑完落库；首页读缓存，不等它。没装 skill 时静默跳过。
 */
const TTL_MS = 72 * 3600_000

export default defineNitroPlugin(() => {
  setTimeout(async () => {
    try {
      if (!last30daysInstalled()) return
      const db = useDb()
      const cur = getDigest(db)
      if (cur && Date.now() - Date.parse(cur.generated_at) < TTL_MS && cur.clusters.length) return
      const topic = (db.prepare("SELECT value FROM settings WHERE key = 'trends_meta'").get() as { value: string } | undefined)?.value
      const q = topic ? (JSON.parse(topic).query ?? 'AI agent') : 'AI agent'
      const digest = await collectDigest(q)
      if (digest.clusters.length) saveDigest(db, digest)
      console.log(`[digest] refreshed "${q}" → ${digest.clusters.length} clusters`)
    } catch (e: any) {
      console.warn('[digest] skipped:', String(e?.message ?? e).slice(0, 200))
    }
  }, 4000)
})
