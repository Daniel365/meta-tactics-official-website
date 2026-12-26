import { requireAdmin } from '../../../utils/auth'
import { useDb } from '../../../utils/db'
import { ensureIdentitySchema } from '../../../utils/identity'

/** 注册用户管理列表：搜索、状态/邮箱验证筛选、分页；字段全下划线。 */
export default defineEventHandler((event) => {
  requireAdmin(event)
  ensureIdentitySchema()
  const db = useDb()
  const query = getQuery(event)
  const keyword = String(query.keyword || '').trim().slice(0, 100)
  const status = ['active', 'disabled'].includes(String(query.status)) ? String(query.status) : 'all'
  const verified = ['verified', 'unverified'].includes(String(query.verified)) ? String(query.verified) : 'all'
  const page = Math.max(1, Math.floor(Number(query.page) || 1))
  const page_size = Math.min(100, Math.max(10, Math.floor(Number(query.page_size) || 20)))

  const tableExists = (name: string) =>
    Boolean(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(name))
  const entitlement_count = tableExists('entitlements')
    ? '(SELECT COUNT(*) FROM entitlements e WHERE e.user_id = u.id)'
    : '0'
  const order_count = tableExists('pay_orders')
    ? '(SELECT COUNT(*) FROM pay_orders o WHERE o.user_id = u.id)'
    : '0'
  const paid_order_count = tableExists('pay_orders')
    ? "(SELECT COUNT(*) FROM pay_orders o WHERE o.user_id = u.id AND o.status = 'paid')"
    : '0'

  const where: string[] = []
  const params: Array<string | number> = []
  if (keyword) {
    where.push('(u.email LIKE ? OR u.display_name LIKE ? OR CAST(u.id AS TEXT) = ?)')
    params.push(`%${keyword}%`, `%${keyword}%`, keyword)
  }
  if (status !== 'all') {
    where.push('u.status = ?')
    params.push(status)
  }
  if (verified === 'verified') where.push('u.email_verified_at IS NOT NULL')
  if (verified === 'unverified') where.push('u.email_verified_at IS NULL')
  const where_sql = where.length ? `WHERE ${where.join(' AND ')}` : ''

  const total_row = db.prepare(`SELECT COUNT(*) AS total FROM users u ${where_sql}`).get(...params) as { total: number }
  const total = Number(total_row?.total || 0)
  const users = db.prepare(
    `SELECT u.id AS user_id, u.email, u.display_name, u.avatar_url, u.email_verified_at,
       u.status, u.created_at, u.updated_at, u.last_login_at,
       ${entitlement_count} AS entitlement_count,
       ${order_count} AS order_count,
       ${paid_order_count} AS paid_order_count,
       (SELECT COUNT(*) FROM user_sessions s
         WHERE s.user_id = u.id AND s.revoked_at IS NULL AND s.expires_at > datetime('now')) AS active_session_count,
       (SELECT COUNT(*) FROM favorites f WHERE f.user_id = u.id) AS favorite_count
     FROM users u ${where_sql}
     ORDER BY u.id DESC LIMIT ? OFFSET ?`,
  ).all(...params, page_size, (page - 1) * page_size)

  const summary = db.prepare(
    `SELECT COUNT(*) AS total_users,
       SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) AS active_users,
       SUM(CASE WHEN status = 'disabled' THEN 1 ELSE 0 END) AS disabled_users,
       SUM(CASE WHEN email_verified_at IS NOT NULL THEN 1 ELSE 0 END) AS verified_users,
       SUM(CASE WHEN created_at >= datetime('now', '-7 days') THEN 1 ELSE 0 END) AS new_7d_users
     FROM users`,
  ).get() as Record<string, number | null>

  return {
    users,
    total,
    page,
    page_size,
    summary: {
      total_users: Number(summary?.total_users || 0),
      active_users: Number(summary?.active_users || 0),
      disabled_users: Number(summary?.disabled_users || 0),
      verified_users: Number(summary?.verified_users || 0),
      new_7d_users: Number(summary?.new_7d_users || 0),
    },
  }
})
