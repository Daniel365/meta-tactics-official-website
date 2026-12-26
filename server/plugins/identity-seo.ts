import { ensureIdentitySchema } from '../utils/identity'
import { ensureAnalyticsSchema, runAnalyticsMaintenance } from '../utils/analytics'
import { ensureSeoSchema } from '../utils/seo'

/** O1/O2 启动：身份/分析/SEO 表幂等建齐；分析日聚合与明细清理每日跑一次。 */
export default defineNitroPlugin(() => {
  try {
    ensureIdentitySchema()
    ensureAnalyticsSchema()
    ensureSeoSchema()
    runAnalyticsMaintenance()
    const timer = setInterval(() => { try { runAnalyticsMaintenance() } catch {} }, 24 * 60 * 60 * 1000)
    ;(timer as any)?.unref?.()
  } catch (e) {
    console.error('[identity-seo] schema init failed', e)
  }
})
