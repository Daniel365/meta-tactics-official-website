import { requireAdmin } from '../../../utils/auth'
import { analyticsContent } from '../../../utils/analytics'
export default defineEventHandler((event) => { requireAdmin(event); return analyticsContent(Number(getQuery(event).days) || 30) })
