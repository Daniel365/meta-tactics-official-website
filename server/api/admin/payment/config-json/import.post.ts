import { requireAdmin, sessionUsername } from '../../../../utils/auth'
import { importPaymentConfigJson } from '../../../../utils/payment-config-json'

export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const body = await readBody<{ data?: unknown; reason?: unknown }>(event)
  return importPaymentConfigJson(body?.data, body?.reason, sessionUsername(event) ?? 'admin')
})
