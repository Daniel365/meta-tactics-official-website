import { requireAdmin } from '../../../../utils/auth'
import { runWebmasterJob } from '../../../../utils/webmaster'
export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const b = await readBody(event).catch(() => ({}))
  return runWebmasterJob(String(b?.job_type ?? ''), 'manual')
})
