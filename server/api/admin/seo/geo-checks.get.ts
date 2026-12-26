import { requireAdmin } from '../../../utils/auth'
import { useDb } from '../../../utils/db'
import { ensureAnalyticsSchema } from '../../../utils/analytics'
export default defineEventHandler((event) => {
  requireAdmin(event); ensureAnalyticsSchema()
  const checks = useDb().prepare('SELECT id, question, ai_platform, cited, cited_url, competitor_sources, gap_note, checked_at FROM geo_checks ORDER BY id DESC LIMIT 100').all()
  return { checks }
})
