import { requireAdmin, sessionUsername } from '../../../utils/auth'
import { recordGeoCheck } from '../../../utils/webmaster'
export default defineEventHandler(async (event) => {
  requireAdmin(event)
  return recordGeoCheck(await readBody(event).catch(() => ({})), sessionUsername(event) || 'admin')
})
