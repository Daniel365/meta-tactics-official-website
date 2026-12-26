import { requireAdmin } from '../../../../utils/auth'
import { actOnGeoQuestion } from '../../../../utils/webmaster'
export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const b = await readBody(event).catch(() => ({}))
  return actOnGeoQuestion(intParam(event, 'id'), String(b?.action ?? ''))
})
