import { listRefunds } from '../../../utils/payment'

export default defineEventHandler((event) => {
  requireAdmin(event)
  return listRefunds()
})
