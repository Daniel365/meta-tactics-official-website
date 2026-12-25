import { requireAdmin } from '../../../../utils/auth'
import { previewPaymentConfigJson } from '../../../../utils/payment-config-json'

export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const body = await readBody<{ data?: unknown }>(event)
  return previewPaymentConfigJson(body?.data)
})
