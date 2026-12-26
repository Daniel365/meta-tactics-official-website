import { requireAdmin } from '../../../utils/auth'
import { useDb } from '../../../utils/db'
import { ensureIdentitySchema } from '../../../utils/identity'

/** 注册用户详情：账号、权益、订单、会话与身份审计；不下发任何凭据/会话哈希。 */
export default defineEventHandler((event) => {
  requireAdmin(event)
  ensureIdentitySchema()
  const user_id = Number(getRouterParam(event, 'id'))
  if (!Number.isInteger(user_id) || user_id <= 0) {
    throw createError({ statusCode: 400, message: '用户编号无效' })
  }
  const db = useDb()
  const user = db.prepare(
    `SELECT id AS user_id, email, display_name, avatar_url, email_verified_at, status,
       created_at, updated_at, last_login_at
     FROM users WHERE id = ?`,
  ).get(user_id)
  if (!user) throw createError({ statusCode: 404, message: '用户不存在' })

  const tableExists = (name: string) =>
    Boolean(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(name))

  const entitlements = tableExists('entitlements')
    ? db.prepare(
        `SELECT e.id, e.post_id, e.collection_id, e.granted_at, e.expires_at,
           e.grant_source, e.source_order_no, e.grant_reason, e.granted_by,
           p.title AS post_title, p.slug AS post_slug,
           c.title AS collection_title, c.slug AS collection_slug
         FROM entitlements e
         LEFT JOIN posts p ON p.id = e.post_id
         LEFT JOIN collections c ON c.id = e.collection_id
         WHERE e.user_id = ? ORDER BY e.granted_at DESC LIMIT 100`,
      ).all(user_id)
    : []

  const orders = tableExists('pay_orders')
    ? db.prepare(
        `SELECT biz_order_no, channel, status, subject, amount_fen, collection_id, post_id,
           intent_type, entry_source, checkout_kind_snapshot, presentation,
           created_at, paid_at, expires_at
         FROM pay_orders WHERE user_id = ? ORDER BY created_at DESC LIMIT 100`,
      ).all(user_id)
    : []

  const sessions = db.prepare(
    `SELECT id AS session_id, device_label, created_at, last_seen_at, expires_at, revoked_at
     FROM user_sessions WHERE user_id = ? ORDER BY last_seen_at DESC LIMIT 50`,
  ).all(user_id)

  const audit_logs = db.prepare(
    `SELECT id, actor_type, actor_id, action, detail, created_at
     FROM identity_audit
     WHERE (actor_type = 'user' AND actor_id = ?) OR detail LIKE ?
     ORDER BY id DESC LIMIT 50`,
  ).all(String(user_id), `%user_id=${user_id}%`)

  const favorites = db.prepare(
    `SELECT f.post_id, f.created_at, p.title, p.slug, p.board
     FROM favorites f LEFT JOIN posts p ON p.id = f.post_id
     WHERE f.user_id = ? ORDER BY f.updated_at DESC LIMIT 50`,
  ).all(user_id)

  return { user, entitlements, orders, sessions, favorites, audit_logs }
})
