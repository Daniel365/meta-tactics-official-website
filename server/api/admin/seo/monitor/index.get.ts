import { requireAdmin } from '../../../../utils/auth'
import { webmasterOverview } from '../../../../utils/webmaster'
import { getSchedulerSnapshot } from '../../../../utils/scheduler'
export default defineEventHandler((event) => {
  requireAdmin(event)
  const tasks = getSchedulerSnapshot().tasks.filter((t) =>
    ['webmaster_health_check','seo_push_dispatch','seo_reconcile','crawler_rollup','content_health_check','geo_check_reminder'].includes(t.id))
  return { ...webmasterOverview(), tasks }
})
