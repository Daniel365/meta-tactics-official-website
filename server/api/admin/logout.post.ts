/**
 * 登出：清 cookie + 撤销该管理员全部实时连接（其他标签页/设备推 auth:session:revoked
 * 并被服务端主动断开，跳回登录页）。会话是 HMAC stateless，cookie 本身无法服务端作废，
 * 实时层撤销是登出在其他端即时生效的抓手。
 */
import { clearAdminCookie, sessionUsername } from '../../utils/auth'
import { revokeAdminSessions } from '../../utils/realtime'

export default defineEventHandler((event) => {
  const username = sessionUsername(event)
  clearAdminCookie(event)
  if (username) revokeAdminSessions(username, 'logout')
  return { ok: true }
})
