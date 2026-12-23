import { clearBuyerCookie } from '../../utils/buyer'

export default defineEventHandler((event) => {
  clearBuyerCookie(event)
  return { ok: true }
})
