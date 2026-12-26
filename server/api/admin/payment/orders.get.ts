import { ledgerSummary, listOrders, paymentChannels } from '../../../utils/payment'

/** 后台订单：模拟订单明示 is_mock，收入汇总从流水派生且排除模拟。 */
export default defineEventHandler((event) => {
  requireAdmin(event)
  return { channels: paymentChannels(), orders: listOrders(), ledger_summary: ledgerSummary() }
})
