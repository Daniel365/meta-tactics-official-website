import { requireAdmin } from '../../../utils/auth'
import { analyticsSegments } from '../../../utils/analytics'
export default defineEventHandler((event) => { requireAdmin(event); return analyticsSegments() })
