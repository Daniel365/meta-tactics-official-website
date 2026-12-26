import { requireAdmin } from '../../../utils/auth'
import { seoHealth } from '../../../utils/seo'
export default defineEventHandler((event) => { requireAdmin(event); return seoHealth() })
