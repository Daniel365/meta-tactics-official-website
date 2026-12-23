import type { DatabaseSync } from 'node:sqlite'
import { useDb } from './db'

/**
 * 内容架构 v3：collections + posts 两张主表收总知识库 / 技术分享 / 知识付费 / 课程。
 *
 * 口径（见 CHARTER.md）：
 *   - collections = 合集（kind='collection'）或课程（kind='course'，付费合集 + 有序课时）
 *   - categories  = 分类（"这是什么"，一个 post 一个分类）
 *   - posts       = 最小内容单元：article / video / audio，board 决定入口视图
 *   - 小节（Section）= posts.body 里的 ## / ### 标题，不建表，由 mdOutline 抽 TOC
 *   - access = free | paid 是访问属性，与 type 正交；effective_access 由 post + 所属 collection 共同决定
 */

export const BOARDS = ['wiki', 'tech', 'paid'] as const
export type Board = (typeof BOARDS)[number]
export const POST_TYPES = ['article', 'video', 'audio'] as const
export type PostType = (typeof POST_TYPES)[number]
export const ACCESSES = ['free', 'paid'] as const
export type Access = (typeof ACCESSES)[number]
export const POST_STATUSES = ['draft', 'published', 'hidden'] as const
export type PostStatus = (typeof POST_STATUSES)[number]
export const COLLECTION_KINDS = ['collection', 'course'] as const
export type CollectionKind = (typeof COLLECTION_KINDS)[number]

export function ensureContentSchema(db: DatabaseSync = useDb()) {
  db.exec(`
CREATE TABLE IF NOT EXISTS categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  color TEXT DEFAULT '',
  sort INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS collections (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT UNIQUE NOT NULL,
  title TEXT NOT NULL,
  subtitle TEXT DEFAULT '',
  cover TEXT DEFAULT '',
  kind TEXT NOT NULL DEFAULT 'collection',
  board TEXT NOT NULL DEFAULT 'wiki',
  access TEXT NOT NULL DEFAULT 'free',
  price INTEGER DEFAULT 0,
  sort INTEGER DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'published',
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT UNIQUE NOT NULL,
  title TEXT NOT NULL,
  summary TEXT DEFAULT '',
  board TEXT NOT NULL DEFAULT 'wiki',
  category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  collection_id INTEGER REFERENCES collections(id) ON DELETE SET NULL,
  type TEXT NOT NULL DEFAULT 'article',
  access TEXT NOT NULL DEFAULT 'free',
  price INTEGER DEFAULT 0,
  preview TEXT DEFAULT '',
  body TEXT DEFAULT '',
  media_url TEXT DEFAULT '',
  cover TEXT DEFAULT '',
  duration INTEGER DEFAULT 0,
  preview_seconds INTEGER DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'draft',
  sort INTEGER DEFAULT 0,
  chapter_no INTEGER DEFAULT 0,
  legacy_book_id INTEGER,
  legacy_chapter_id INTEGER,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_posts_board ON posts(board, status, sort);
CREATE INDEX IF NOT EXISTS idx_posts_collection ON posts(collection_id, sort);
CREATE INDEX IF NOT EXISTS idx_posts_category ON posts(category_id);
CREATE INDEX IF NOT EXISTS idx_posts_type ON posts(type);

CREATE TABLE IF NOT EXISTS entitlements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_key TEXT NOT NULL,
  post_id INTEGER REFERENCES posts(id) ON DELETE CASCADE,
  collection_id INTEGER REFERENCES collections(id) ON DELETE CASCADE,
  granted_at TEXT DEFAULT (datetime('now')),
  expires_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_entitlements_user ON entitlements(user_key);
CREATE INDEX IF NOT EXISTS idx_entitlements_post ON entitlements(post_id);
CREATE INDEX IF NOT EXISTS idx_entitlements_collection ON entitlements(collection_id);

CREATE TABLE IF NOT EXISTS publications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  channel TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  remote_url TEXT DEFAULT '',
  error TEXT DEFAULT '',
  published_at TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now')),
  UNIQUE(post_id, channel)
);
CREATE INDEX IF NOT EXISTS idx_publications_post ON publications(post_id);
`)
}

// ─── 分类 ────────────────────────────────────────────────────────────

export function listCategories(db: DatabaseSync = useDb()) {
  return db.prepare('SELECT id, slug, name, color, sort FROM categories ORDER BY sort, id').all()
}

export function getCategoryBySlug(slug: string, db: DatabaseSync = useDb()) {
  return db.prepare('SELECT id, slug, name, color, sort FROM categories WHERE slug = ?').get(slug)
}

// ─── 合集 / 课程 ─────────────────────────────────────────────────────

export type CollectionRow = {
  id: number
  slug: string
  title: string
  subtitle: string
  cover: string
  kind: CollectionKind
  board: Board
  access: Access
  price: number
  sort: number
  status: string
}

const COLLECTION_SELECT = `c.id, c.slug, c.title, c.subtitle, c.cover, c.kind, c.board, c.access, c.price, c.sort, c.status`

export function listCollections(board?: Board, db: DatabaseSync = useDb()) {
  const sql = board
    ? `SELECT ${COLLECTION_SELECT},
              (SELECT COUNT(*) FROM posts p WHERE p.collection_id = c.id AND p.status = 'published') AS postCount
       FROM collections c WHERE c.board = ? AND c.status = 'published' ORDER BY c.sort, c.id`
    : `SELECT ${COLLECTION_SELECT},
              (SELECT COUNT(*) FROM posts p WHERE p.collection_id = c.id) AS postCount
       FROM collections c ORDER BY c.sort, c.id`
  return board ? db.prepare(sql).all(board) : db.prepare(sql).all()
}

export function listAllCollections(db: DatabaseSync = useDb()) {
  return db
    .prepare(
      `SELECT ${COLLECTION_SELECT},
              (SELECT COUNT(*) FROM posts p WHERE p.collection_id = c.id) AS postCount
       FROM collections c ORDER BY c.sort, c.id`,
    )
    .all()
}

export function getCollectionBySlug(slug: string, db: DatabaseSync = useDb()): CollectionRow | undefined {
  return db.prepare(`SELECT ${COLLECTION_SELECT} FROM collections c WHERE c.slug = ?`).get(slug) as CollectionRow | undefined
}

export function getCollectionById(id: number, db: DatabaseSync = useDb()): CollectionRow | undefined {
  return db.prepare(`SELECT ${COLLECTION_SELECT} FROM collections c WHERE c.id = ?`).get(id) as CollectionRow | undefined
}

/** 合集详情：目录 + 每章 access / type / 时长 */
export function collectionToc(collectionId: number, db: DatabaseSync = useDb()) {
  return db
    .prepare(
      `SELECT p.id, p.slug, p.title, p.summary, p.type, p.access, p.price, p.chapter_no, p.duration,
              p.preview_seconds, p.sort, p.status,
              CASE WHEN p.type = 'article' THEN length(p.body) ELSE 0 END AS chars
       FROM posts p
       WHERE p.collection_id = ? AND p.status = 'published'
       ORDER BY p.sort, p.id`,
    )
    .all(collectionId)
}

// ─── 文章 / 课时 ─────────────────────────────────────────────────────

export type PostRow = {
  id: number
  slug: string
  title: string
  summary: string
  board: Board
  category_id: number | null
  collection_id: number | null
  type: PostType
  access: Access
  price: number
  preview: string
  body: string
  media_url: string
  cover: string
  duration: number
  preview_seconds: number
  status: PostStatus
  sort: number
  chapter_no: number
  created_at: string
  updated_at: string
}

const POST_COLS = `p.id, p.slug, p.title, p.summary, p.board, p.category_id, p.collection_id,
  p.type, p.access, p.price, p.preview, p.cover, p.duration, p.preview_seconds,
  p.status, p.sort, p.chapter_no, p.created_at, p.updated_at`

const POST_COLS_FULL = `${POST_COLS}, p.body, p.media_url`

/** 列表：元数据 + 摘要，不带正文（列表页不需要） */
export function listPosts(
  opts: { board?: Board; collection?: string; category?: string; type?: PostType; status?: string } = {},
  db: DatabaseSync = useDb(),
) {
  const where: string[] = []
  const args: unknown[] = []
  if (opts.board) {
    where.push('p.board = ?')
    args.push(opts.board)
  }
  if (opts.collection) {
    where.push('p.collection_id = (SELECT id FROM collections WHERE slug = ?)')
    args.push(opts.collection)
  }
  if (opts.category) {
    where.push('p.category_id = (SELECT id FROM categories WHERE slug = ?)')
    args.push(opts.category)
  }
  if (opts.type) {
    where.push('p.type = ?')
    args.push(opts.type)
  }
  if (opts.status) {
    where.push('p.status = ?')
    args.push(opts.status)
  }
  const sql = `SELECT ${POST_COLS},
      CASE WHEN p.type = 'article' THEN length(p.body) ELSE 0 END AS chars,
      (SELECT title FROM collections c WHERE c.id = p.collection_id) AS collectionTitle,
      (SELECT title FROM collections c WHERE c.id = p.collection_id) AS collectionSlug,
      (SELECT name FROM categories ct WHERE ct.id = p.category_id) AS categoryName
    FROM posts p ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
    ORDER BY p.sort, p.id`
  return db.prepare(sql).all(...args)
}

export function getPostBySlug(slug: string, db: DatabaseSync = useDb()): PostRow | undefined {
  return db.prepare(`SELECT ${POST_COLS_FULL} FROM posts p WHERE p.slug = ?`).get(slug) as PostRow | undefined
}

export function getPostById(id: number, db: DatabaseSync = useDb()): PostRow | undefined {
  return db.prepare(`SELECT ${POST_COLS_FULL} FROM posts p WHERE p.id = ?`).get(id) as PostRow | undefined
}

// ─── 访问级别 ────────────────────────────────────────────────────────

export type EffectiveAccess = { paid: boolean; source: 'post' | 'collection' | null }

/** 付费判断：自身付费 / 单篇售价 > 0 / 所属合集付费，任一成立即 paid */
export function effectiveAccess(post: Pick<PostRow, 'access' | 'price' | 'collection_id'>, db: DatabaseSync = useDb()): EffectiveAccess {
  if (post.access === 'paid') return { paid: true, source: 'post' }
  if (post.price > 0) return { paid: true, source: 'post' }
  if (post.collection_id) {
    const c = getCollectionById(post.collection_id, db)
    if (c && c.access === 'paid') return { paid: true, source: 'collection' }
  }
  return { paid: false, source: null }
}

/** 服务端截断试看：前 3 段或 800 字，取小 */
export function buildPreview(body: string, limit = 800): string {
  if (!body) return ''
  const paragraphs = body.split(/\n{2,}/)
  let out = ''
  for (const para of paragraphs.slice(0, 3)) {
    if (out.length + para.length > limit) {
      out = (out + '\n\n' + para).slice(0, limit)
      break
    }
    out = out ? out + '\n\n' + para : para
  }
  if (!out) out = body.slice(0, limit)
  return out
}

// ─── 解锁凭证 ────────────────────────────────────────────────────────

export function hasEntitlement(
  userKey: string,
  post: Pick<PostRow, 'id' | 'collection_id'>,
  db: DatabaseSync = useDb(),
): boolean {
  const now = new Date().toISOString().slice(0, 10)
  const hit = db
    .prepare(
      `SELECT id FROM entitlements
       WHERE user_key = ?
         AND (expires_at IS NULL OR expires_at >= ?)
         AND (post_id = ? OR (? IS NOT NULL AND collection_id = ?))
       LIMIT 1`,
    )
    .get(userKey, now, post.id, post.collection_id, post.collection_id)
  return !!hit
}

export function listEntitlements(userKey?: string, db: DatabaseSync = useDb()) {
  const sql = `SELECT e.id, e.user_key AS userKey, e.post_id AS postId, e.collection_id AS collectionId,
      e.granted_at AS grantedAt, e.expires_at AS expiresAt,
      (SELECT title FROM posts p WHERE p.id = e.post_id) AS postTitle,
      (SELECT title FROM collections c WHERE c.id = e.collection_id) AS collectionTitle
    FROM entitlements e ${userKey ? 'WHERE e.user_key = ?' : ''} ORDER BY e.granted_at DESC`
  return userKey ? db.prepare(sql).all(userKey) : db.prepare(sql).all()
}

// ─── 分发回执 ────────────────────────────────────────────────────────

export function listPublications(postId: number, db: DatabaseSync = useDb()) {
  return db
    .prepare(
      `SELECT id, channel, status, remote_url AS remoteUrl, error, published_at AS publishedAt, updated_at AS updatedAt
       FROM publications WHERE post_id = ? ORDER BY channel`,
    )
    .all(postId)
}

export function upsertPublication(
  postId: number,
  channel: string,
  patch: { status: string; remoteUrl?: string; error?: string; publishedAt?: string },
  db: DatabaseSync = useDb(),
) {
  db.prepare(
    `INSERT INTO publications(post_id, channel, status, remote_url, error, published_at)
     VALUES(?, ?, ?, ?, ?, ?)
     ON CONFLICT(post_id, channel) DO UPDATE SET
       status = excluded.status,
       remote_url = excluded.remote_url,
       error = excluded.error,
       published_at = excluded.published_at,
       updated_at = datetime('now')`,
  ).run(postId, channel, patch.status, patch.remoteUrl ?? '', patch.error ?? '', patch.publishedAt ?? null)
}
