import { requireAdmin } from '../../../utils/auth'
import { exportPaymentConfigJson } from '../../../utils/payment-config-json'

export default defineEventHandler((event) => {
  requireAdmin(event)
  return { ok: true, data: exportPaymentConfigJson() }
})
