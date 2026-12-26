import { requireAdmin } from '../../../../utils/auth'
import { createGeoQuestion } from '../../../../utils/webmaster'
export default defineEventHandler(async (event) => {
  requireAdmin(event)
  return createGeoQuestion(await readBody(event).catch(() => ({})))
})
