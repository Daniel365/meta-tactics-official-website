import { requireAdmin, sessionUsername } from '../../../utils/auth'
import { useDb } from '../../../utils/db'
import { ensureAnalyticsSchema } from '../../../utils/analytics'
export default defineEventHandler(async (event) => {
  requireAdmin(event); ensureAnalyticsSchema()
  const b = await readBody(event)
  const question = String(b?.question ?? '').trim().slice(0, 300)
  if (!question) throw createError({ statusCode: 400, message: '问题不能为空' })
  const r = useDb().prepare(
    'INSERT INTO geo_checks(question, ai_platform, cited, cited_url, competitor_sources, gap_note, created_by) VALUES(?, ?, ?, ?, ?, ?, ?)',
  ).run(question, String(b?.ai_platform ?? '').slice(0, 60), b?.cited ? 1 : 0,
    String(b?.cited_url ?? '').slice(0, 500), String(b?.competitor_sources ?? '').slice(0, 500),
    String(b?.gap_note ?? '').slice(0, 500), sessionUsername(event) || 'admin')
  return { ok: true, id: Number(r.lastInsertRowid) }
})
