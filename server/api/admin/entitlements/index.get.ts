import { listEntitlements } from '../../../utils/content'

export default defineEventHandler((event) => {
  requireAdmin(event)
  const q = getQuery(event)
  return listEntitlements((q.userKey as string) || undefined)
})
