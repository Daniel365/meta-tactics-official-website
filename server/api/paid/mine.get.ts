import { listEntitlements } from '../../utils/content'
import { requireBuyer } from '../../utils/buyer'

/** 我的已购：买家凭证下的全部解锁记录 */
export default defineEventHandler((event) => {
  const key = requireBuyer(event)
  return { userKey: key, items: listEntitlements(key) }
})
