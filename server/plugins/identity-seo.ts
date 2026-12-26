import { ensureIdentitySchema } from '../utils/identity'
import { ensureAnalyticsSchema } from '../utils/analytics'
import { ensureSeoSchema } from '../utils/seo'
import { ensureWebmasterSchema } from '../utils/webmaster'

/** 启动：身份/分析/SEO/站长监控表幂等建齐；日聚合与监控由定时任务调度，不再单独 setInterval。 */
export default defineNitroPlugin(() => {
  try {
    ensureIdentitySchema()
    ensureAnalyticsSchema()
    ensureSeoSchema()
    ensureWebmasterSchema()
  } catch (e) {
    console.error('[identity-seo] schema init failed', e)
  }
})
