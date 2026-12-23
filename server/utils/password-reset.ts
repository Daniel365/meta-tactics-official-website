/**
 * 密码重置令牌：只存哈希、一次有效、短过期。
 *
 * 为什么不直接发「改密码链接带用户名」：链接一旦泄露就等于把账号交出去。
 * 这里的 token 是 32 字节随机、库里只存 sha256，用掉即删。
 *
 * 另外刻意做成「不管邮箱存不存在都返回成功」：否则这个接口就是个
 * 枚举管理员的探针。
 */
import { createHash, randomBytes } from 'node:crypto'
import { cfgNumber } from './config'
import { useDb } from './db'

function ensureResetTable() {
  useDb().exec(`CREATE TABLE IF NOT EXISTS admin_resets (
    token_hash TEXT PRIMARY KEY,
    username TEXT NOT NULL,
    expires_at INTEGER NOT NULL,
    created_at INTEGER NOT NULL
  )`)
}

const hashToken = (t: string) => createHash('sha256').update(t).digest('hex')

/** 发链接前调用：作废该账号所有旧令牌，避免多份链接同时有效 */
export function issueResetToken(username: string): { token: string; ttlMinutes: number } {
  ensureResetTable()
  const db = useDb()
  db.prepare('DELETE FROM admin_resets WHERE username = ?').run(username)
  const token = randomBytes(32).toString('base64url')
  const ttlMinutes = cfgNumber('mail.reset_ttl_minutes')
  db.prepare('INSERT INTO admin_resets(token_hash, username, expires_at, created_at) VALUES(?, ?, ?, ?)').run(
    hashToken(token),
    username,
    Date.now() + ttlMinutes * 60_000,
    Date.now(),
  )
  return { token, ttlMinutes }
}

/** 校验令牌并返回用户名；过期/不存在都返回 null（不区分，少给一个探针） */
export function resolveResetToken(token: string): string | null {
  ensureResetTable()
  const row = useDb()
    .prepare('SELECT username, expires_at FROM admin_resets WHERE token_hash = ?')
    .get(hashToken(token)) as { username: string; expires_at: number } | undefined
  if (!row) return null
  if (row.expires_at < Date.now()) {
    useDb().prepare('DELETE FROM admin_resets WHERE token_hash = ?').run(hashToken(token))
    return null
  }
  return row.username
}

/** 改完密码后消费令牌：一次性，用掉就删 */
export function consumeResetToken(token: string) {
  ensureResetTable()
  useDb().prepare('DELETE FROM admin_resets WHERE token_hash = ?').run(hashToken(token))
}

/** 清理过期令牌（启动时跑一次即可） */
export function pruneResetTokens() {
  ensureResetTable()
  useDb().prepare('DELETE FROM admin_resets WHERE expires_at < ?').run(Date.now())
}
