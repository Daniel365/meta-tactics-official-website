/**
 * 支付通用配置首次回填：启动时按现有渠道状态回填 payment_enabled（保行为，只跑一次，
 * 见 ensurePaymentEnabledBackfill）。失败不阻断启动，下一次支付接口访问会再试。
 */
import { ensurePaymentEnabledBackfill } from '../utils/payment'

export default defineNitroPlugin(() => {
  try {
    ensurePaymentEnabledBackfill()
  } catch (e: any) {
    console.error('[payment-general] payment_enabled 首次回填失败，下次支付访问重试：', String(e?.message ?? e))
  }
})
