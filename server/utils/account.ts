import type { H3Event } from 'h3'
import { useDb } from './db'
import { currentGuest, currentUser, ensureIdentitySchema, requireUser } from './identity'

/** 用户中心与访客收藏/进度（字段全下划线）。 */
export function accountLibrary(event: H3Event) {
  ensureIdentitySchema()
  const user = requireUser(event)
  const db = useDb()
  const entitlements = db.prepare(
    `SELECT e.id, e.post_id, e.collection_id, e.granted_at, e.expires_at, e.grant_source,
       p.title AS post_title, p.slug AS post_slug, c.title AS collection_title, c.slug AS collection_slug
     FROM entitlements e
     LEFT JOIN posts p ON p.id = e.post_id
     LEFT JOIN collections c ON c.id = e.collection_id
     WHERE e.user_id = ? ORDER BY e.granted_at DESC`,
  ).all(user.id)
  return { user_id: user.id, entitlements }
}

export function accountOrders(event: H3Event) {
  ensureIdentitySchema()
  const user = requireUser(event)
  const exists = useDb().prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='pay_orders'").get()
  if (!exists) return { orders: [] }
  const orders = (useDb().prepare(
    `SELECT biz_order_no, payment_no, channel, status, subject, amount_fen, paid_amount_fen,
       collection_id, post_id, intent_type, entry_source, acquisition_source,
       checkout_kind_snapshot AS checkout_kind, presentation, fulfillment_status,
       created_at, paid_at, expires_at
     FROM pay_orders WHERE user_id = ? ORDER BY created_at DESC LIMIT 100`,
  ).all(user.id) as any[]).map((o) => ({
    ...o,
    status: o.status === 'failed' ? 'closed' : o.status,
    checkout_kind: o.channel === 'mock' ? 'mock'
      : o.checkout_kind === 'native_qr' ? 'wechat_native'
        : o.checkout_kind === 'official_payment' ? 'alipay_page'
          : o.checkout_kind === 'face_to_face' ? 'alipay_face_to_face' : o.checkout_kind,
    presentation: o.presentation === 'qr' ? 'qr_code' : o.presentation,
    is_mock: o.channel === 'mock',
    currency: 'CNY',
  }))
  return { orders }
}

function subjectIds(event: H3Event) {
  ensureIdentitySchema()
  const user = currentUser(event)
  if (user) return { user_id: user.id, guest_id: null as number | null }
  const guest = currentGuest(event, true)
  return { user_id: null as number | null, guest_id: guest?.id ?? null }
}

export function listBookmarks(event: H3Event) {
  const { user_id, guest_id } = subjectIds(event)
  const rows = useDb().prepare(
    `SELECT f.post_id, f.created_at, p.title, p.slug, p.board, p.summary
     FROM favorites f LEFT JOIN posts p ON p.id = f.post_id
     WHERE (? IS NOT NULL AND f.user_id = ?) OR (? IS NOT NULL AND f.guest_id = ?)
     ORDER BY f.updated_at DESC`,
  ).all(user_id, user_id, guest_id, guest_id)
  return { bookmarks: rows }
}

export function putBookmark(event: H3Event, body: any) {
  const { user_id, guest_id } = subjectIds(event)
  const post_id = Number(body?.post_id)
  if (!Number.isInteger(post_id) || post_id <= 0) throw createError({ statusCode: 400, message: 'post_id 无效' })
  const db = useDb()
  if (body?.bookmarked === false) {
    db.prepare('DELETE FROM favorites WHERE post_id = ? AND ((? IS NOT NULL AND user_id = ?) OR (? IS NOT NULL AND guest_id = ?))')
      .run(post_id, user_id, user_id, guest_id, guest_id)
    return { ok: true, bookmarked: false, post_id }
  }
  if (user_id) {
    db.prepare(
      `INSERT INTO favorites(user_id, guest_id, post_id) VALUES(?, NULL, ?)
       ON CONFLICT(user_id, post_id) WHERE user_id IS NOT NULL DO UPDATE SET updated_at = datetime('now')`,
    ).run(user_id, post_id)
  } else {
    db.prepare(
      `INSERT INTO favorites(user_id, guest_id, post_id) VALUES(NULL, ?, ?)
       ON CONFLICT(guest_id, post_id) WHERE guest_id IS NOT NULL DO UPDATE SET updated_at = datetime('now')`,
    ).run(guest_id, post_id)
  }
  return { ok: true, bookmarked: true, post_id }
}

export function listReadingProgress(event: H3Event) {
  const { user_id, guest_id } = subjectIds(event)
  const rows = useDb().prepare(
    `SELECT r.post_id, r.progress, r.updated_at, p.title, p.slug, p.board
     FROM reading_progress r LEFT JOIN posts p ON p.id = r.post_id
     WHERE (? IS NOT NULL AND r.user_id = ?) OR (? IS NOT NULL AND r.guest_id = ?)
     ORDER BY r.updated_at DESC LIMIT 100`,
  ).all(user_id, user_id, guest_id, guest_id)
  return { reading_progress: rows }
}

export function putReadingProgress(event: H3Event, body: any) {
  const { user_id, guest_id } = subjectIds(event)
  const post_id = Number(body?.post_id)
  const progress = Math.min(1, Math.max(0, Number(body?.progress) || 0))
  if (!Number.isInteger(post_id) || post_id <= 0) throw createError({ statusCode: 400, message: 'post_id 无效' })
  const db = useDb()
  if (user_id) {
    db.prepare(
      `INSERT INTO reading_progress(user_id, guest_id, post_id, progress) VALUES(?, NULL, ?, ?)
       ON CONFLICT(user_id, post_id) WHERE user_id IS NOT NULL
       DO UPDATE SET progress = excluded.progress, updated_at = datetime('now')`,
    ).run(user_id, post_id, progress)
  } else {
    db.prepare(
      `INSERT INTO reading_progress(user_id, guest_id, post_id, progress) VALUES(NULL, ?, ?, ?)
       ON CONFLICT(guest_id, post_id) WHERE guest_id IS NOT NULL
       DO UPDATE SET progress = excluded.progress, updated_at = datetime('now')`,
    ).run(guest_id, post_id, progress)
  }
  return { ok: true, post_id, progress }
}

export function accountSessions(event: H3Event) {
  const user = requireUser(event)
  const sessions = useDb().prepare(
    `SELECT id, device_label, created_at, last_seen_at, expires_at, revoked_at
     FROM user_sessions WHERE user_id = ? ORDER BY last_seen_at DESC LIMIT 50`,
  ).all(user.id)
  return { sessions }
}
export function revokeAllSessions(event: H3Event) {
  const user = requireUser(event)
  useDb().prepare("UPDATE user_sessions SET revoked_at = datetime('now') WHERE user_id = ? AND revoked_at IS NULL").run(user.id)
  return { ok: true }
}
