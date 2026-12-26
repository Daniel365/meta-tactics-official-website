import { requireAdmin, sessionUsername } from '../../../utils/auth'
import { useDb } from '../../../utils/db'
import { auditIdentity, ensureIdentitySchema } from '../../../utils/identity'

/**
 * 注册用户管理动作。只做可审计的账号运营动作：
 * 改昵称、停用/恢复、强制下线、人工标记邮箱已验证。
 * 不删用户（订单/权益需保留），不代改密码、不冒充登录。
 */
export default defineEventHandler(async (event) => {
  requireAdmin(event)
  ensureIdentitySchema()
  const user_id = Number(getRouterParam(event, 'id'))
  if (!Number.isInteger(user_id) || user_id <= 0) {
    throw createError({ statusCode: 400, message: '用户编号无效' })
  }
  const db = useDb()
  const user = db.prepare('SELECT id, email, display_name, status, email_verified_at FROM users WHERE id = ?')
    .get(user_id) as { id: number; email: string; display_name: string; status: string; email_verified_at: string | null } | undefined
  if (!user) throw createError({ statusCode: 404, message: '用户不存在' })

  const body = await readBody(event).catch(() => ({}))
  const action = String(body?.action || '')
  const admin = sessionUsername(event) || 'admin'
  const reason = String(body?.reason || '').trim().slice(0, 200)

  if (action === 'update_profile') {
    const display_name = String(body?.display_name ?? '').trim().slice(0, 80)
    db.prepare("UPDATE users SET display_name = ?, updated_at = datetime('now') WHERE id = ?")
      .run(display_name, user_id)
    auditIdentity('admin', admin, 'user_profile_updated', `user_id=${user_id}`)
    return { ok: true, user_id, display_name }
  }

  if (action === 'set_status') {
    const status = String(body?.status || '')
    if (!['active', 'disabled'].includes(status)) {
      throw createError({ statusCode: 400, message: '用户状态无效' })
    }
    if (status === 'disabled' && !reason) {
      throw createError({ statusCode: 400, message: '停用用户必须填写原因' })
    }
    db.prepare("UPDATE users SET status = ?, updated_at = datetime('now') WHERE id = ?")
      .run(status, user_id)
    let revoked_sessions = 0
    if (status === 'disabled') {
      const result = db.prepare(
        "UPDATE user_sessions SET revoked_at = datetime('now') WHERE user_id = ? AND revoked_at IS NULL",
      ).run(user_id)
      revoked_sessions = Number(result.changes || 0)
    }
    auditIdentity(
      'admin', admin,
      status === 'disabled' ? 'user_disabled' : 'user_enabled',
      `user_id=${user_id}${reason ? ` reason=${reason}` : ''}`,
    )
    return { ok: true, user_id, status, revoked_sessions }
  }

  if (action === 'revoke_sessions') {
    const result = db.prepare(
      "UPDATE user_sessions SET revoked_at = datetime('now') WHERE user_id = ? AND revoked_at IS NULL",
    ).run(user_id)
    auditIdentity('admin', admin, 'user_sessions_revoked', `user_id=${user_id} count=${Number(result.changes || 0)}`)
    return { ok: true, user_id, revoked_sessions: Number(result.changes || 0) }
  }

  if (action === 'mark_email_verified') {
    if (!user.email_verified_at) {
      db.prepare("UPDATE users SET email_verified_at = datetime('now'), updated_at = datetime('now') WHERE id = ?")
        .run(user_id)
      auditIdentity('admin', admin, 'user_email_verified_by_admin', `user_id=${user_id}${reason ? ` reason=${reason}` : ''}`)
    }
    return { ok: true, user_id, email_verified: true }
  }

  throw createError({ statusCode: 400, message: '不支持的用户管理动作' })
})
