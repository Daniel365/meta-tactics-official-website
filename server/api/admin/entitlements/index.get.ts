import { listEntitlements } from '../../../utils/content'

export default defineEventHandler((event) => {
  requireAdmin(event)
  const q = getQuery(event)
  return listEntitlements((q.user_key as string) || undefined)
})
