/**
 * 实时层在线状态：谁连着、几条连接、什么时候连上的（单实例内存注册表，精确统计）。
 * 仅管理员可查；不回显 IP / UA / cookie。
 */
import { requireAdmin } from '../../utils/auth'
import { getRealtimePresence } from '../../utils/realtime'

export default defineEventHandler((event) => {
  requireAdmin(event)
  return getRealtimePresence()
})
