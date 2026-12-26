import { requireAdmin } from '../../../../utils/auth'
import { actOnIssue } from '../../../../utils/webmaster'
export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const b = await readBody(event).catch(() => ({}))
  return actOnIssue(intParam(event, 'id'), String(b?.action ?? ''))
})
