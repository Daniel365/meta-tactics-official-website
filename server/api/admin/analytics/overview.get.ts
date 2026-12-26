import { requireAdmin } from '../../../utils/auth'
import { analyticsOverview } from '../../../utils/analytics'
export default defineEventHandler((event) => { requireAdmin(event); return analyticsOverview(Number(getQuery(event).days) || 7) })
