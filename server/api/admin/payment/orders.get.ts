import { listOrders, paymentChannels } from '../../../utils/payment'

export default defineEventHandler((event) => {
  requireAdmin(event)
  return { channels: paymentChannels(), orders: listOrders() }
})
