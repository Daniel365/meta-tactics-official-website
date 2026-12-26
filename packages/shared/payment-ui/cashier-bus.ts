/**
 * CashierHost 全局单例总线：同一时刻只开一个收银台，重复 open 聚焦已有弹窗
 * （防重复三层之二，契约 §6.2）。业务页只调 openCashier(intent)，不感知弹窗内部。
 */
import type { CashierIntent, CashierResult } from '../payment-client/index.ts'

type Handler = (intent: CashierIntent) => Promise<CashierResult>
let handler: Handler | null = null
let pending: Promise<CashierResult> | null = null

export function registerCashierHost(fn: Handler): () => void {
  handler = fn
  return () => { if (handler === fn) handler = null }
}

export function openCashier(intent: CashierIntent): Promise<CashierResult> {
  if (!handler) {
    return Promise.resolve({
      status: 'failed', biz_order_no: null, payment_no: null,
      intent_type: intent.intent_type, entry_source: null,
      acquisition_source: null, channel: null, amount_fen: null,
    })
  }
  if (pending) return pending
  pending = handler(intent).finally(() => { pending = null })
  return pending
}
