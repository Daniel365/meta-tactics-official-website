import { contractChannels } from '../../utils/payment-checkout'
import { cashierEnabled, paymentEnabled, paymentIsProduction, paymentMockEnabled } from '../../utils/payment'
import { CONTRACT_VERSION } from '../../../packages/shared/payment-client/index.ts'

/** 收银台渠道可用性（契约形状）：未开通禁用明示，不假下单；生产不下发模拟。 */
export default defineEventHandler(() => ({
  contract_version: CONTRACT_VERSION,
  app_code: 'official',
  cashier_enabled: cashierEnabled(),
  payment_enabled: paymentEnabled(),
  payment_mock_enabled: paymentMockEnabled(),
  is_production: paymentIsProduction(),
  channels: contractChannels(),
}))
