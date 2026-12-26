import type { DatabaseSync } from 'node:sqlite'
import { useDb } from './db'
import { seedTechPosts } from './tech-seed'

/**
 * 内容架构 v5：collections → series → posts 三级收总知识库 / 技术分享 / 知识付费 / 课程。
 *
 * 口径（见 CHARTER.md / CHARTER-v4.md / 章程 v5）：
 *   - collections = 合集（kind='collection'）或课程（kind='course'，付费合集 + 有序课时）
 *   - series      = 合集内的系列（本 / 专题），只做目录分组，不参与付费判断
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
export const SERIES_STATUSES = ['draft', 'published', 'hidden'] as const
export type SeriesStatus = (typeof SERIES_STATUSES)[number]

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

CREATE TABLE IF NOT EXISTS series (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  collection_id INTEGER NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  subtitle TEXT NOT NULL DEFAULT '',
  cover TEXT NOT NULL DEFAULT '',
  sort INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'published',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_series_collection ON series(collection_id, sort);

CREATE TABLE IF NOT EXISTS posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT UNIQUE NOT NULL,
  title TEXT NOT NULL,
  summary TEXT DEFAULT '',
  board TEXT NOT NULL DEFAULT 'wiki',
  category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  collection_id INTEGER REFERENCES collections(id) ON DELETE SET NULL,
  series_id INTEGER REFERENCES series(id) ON DELETE SET NULL,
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
  // v5 增量：老库 posts 没有 series_id，先补列再建索引（新库建表时已带列，这里跳过）
  const postCols = db.prepare('PRAGMA table_info(posts)').all() as { name: string }[]
  if (!postCols.some((c) => c.name === 'series_id')) {
    db.exec('ALTER TABLE posts ADD COLUMN series_id INTEGER REFERENCES series(id) ON DELETE SET NULL')
  }
  db.exec('CREATE INDEX IF NOT EXISTS idx_posts_series ON posts(series_id, sort)')
  // O2 SEO 增量列（幂等）
  for (const table of ['posts', 'collections']) {
    const cols = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]
    const add = (col: string, ddl: string) => { if (!cols.some((c) => c.name === col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${ddl}`) }
    add('seo_title', "seo_title TEXT NOT NULL DEFAULT ''")
    add('seo_description', "seo_description TEXT NOT NULL DEFAULT ''")
    add('social_image', "social_image TEXT NOT NULL DEFAULT ''")
    add('canonical_path', "canonical_path TEXT NOT NULL DEFAULT ''")
    add('author_id', 'author_id INTEGER')
    add('published_at', 'published_at TEXT')
    add('indexable', 'indexable INTEGER NOT NULL DEFAULT 1')
  }
  const collCols = db.prepare('PRAGMA table_info(collections)').all() as { name: string }[]
  if (!collCols.some((c) => c.name === 'summary')) db.exec("ALTER TABLE collections ADD COLUMN summary TEXT NOT NULL DEFAULT ''")
  backfillSeries(db)
  seedTechPosts(db)
}

/**
 * 章程 v5 P4 回填：11 本旧专题 → 11 个系列（知光共创 7 / 流量操盘 2 / AI 干货 2），
 * 按 slug 前缀（并以 legacy_book_id 对应 books.slug 兜底）挂章，系列内 chapter_no 从 1 重编号。
 * 只跑一次：settings.series_backfill_v1 落标记后不再执行，后台删系列不会被启动回填复活；
 * 目标合集尚无文章时不落标记，等数据灌入后的下次启动再补。前 6 本体系专题不建 series。
 */
const SERIES_BACKFILL: { collection: string; slug: string; title: string; subtitle: string; sort: number }[] = [
  { collection: 'zhiguang', slug: 'sop-199', title: '共创199销转SOP', subtitle: '从“你好”到“已付款”的六式连招', sort: 1 },
  { collection: 'zhiguang', slug: 'operator-plan', title: '共创操盘手落地执行计划书', subtitle: '产品矩阵、引流准备与账号包装的完整路径', sort: 2 },
  { collection: 'zhiguang', slug: 'traffic-basics', title: '引流认知搭建及前期准备', subtitle: '赛道定位、同行调研与账号设备网络环境', sort: 3 },
  { collection: 'zhiguang', slug: 'redbook-series', title: '小红书系列课程', subtitle: '养号、截流、爆款素材库与批量起号', sort: 4 },
  { collection: 'zhiguang', slug: 'private-domain-manual', title: '私域打粉实战手册', subtitle: '从基础概念到小红书自然流底层逻辑', sort: 5 },
  { collection: 'zhiguang', slug: 'private-domain-camp', title: '私域爆粉巅峰训练营', subtitle: '第一节课件：私域曝光的渠道与裂变玩法', sort: 6 },
  { collection: 'zhiguang', slug: 'redbook-traffic', title: '红书暴力引流大法', subtitle: '灰豚数据筛选与批量引流的 23 页交付文档', sort: 7 },
  { collection: 'traffic-ops', slug: 'push-logic', title: '各平台的底层推流逻辑', subtitle: '流量、匹配、检测、审核、权重与收录机制', sort: 1 },
  { collection: 'traffic-ops', slug: 'entry-primer', title: '知光互动与流量圈入门一本通', subtitle: '从流量圈基础认知到自热四要素', sort: 2 },
  { collection: 'ai-goods', slug: 'ai-bushaoxin-guide', title: 'AI不烧心指南（新手）', subtitle: '如果你打算丢给AI，不建议订阅 从零开始认识 AI，分享实用工具、入门教程和真实案例。 少走弯路，轻松上手，让 AI 真正帮你解决问题。', sort: 1 },
  { collection: 'ai-goods', slug: 'fde-case100', title: 'Datawhale FDE案例100', subtitle: '24 个真实 AI 落地案例 · 访谈实录', sort: 2 },
]

export function backfillSeries(db: DatabaseSync = useDb()): { series: number; posts: number } {
  db.exec("CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)")
  const done = db.prepare("SELECT value FROM settings WHERE key = 'series_backfill_v1'").get() as { value: string } | undefined
  if (done) return { series: 0, posts: 0 }
  const hasBooks = !!db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'books'").get()
  let seriesCount = 0
  let postCount = 0
  db.exec('BEGIN')
  try {
    for (const item of SERIES_BACKFILL) {
      const coll = db.prepare('SELECT id FROM collections WHERE slug = ?').get(item.collection) as { id: number } | undefined
      if (!coll) continue
      const ins = db
        .prepare(
          `INSERT OR IGNORE INTO series(slug, collection_id, title, subtitle, sort, status)
           VALUES(?, ?, ?, ?, ?, 'published')`,
        )
        .run(item.slug, coll.id, item.title, item.subtitle, item.sort)
      seriesCount += Number(ins.changes)
      const row = db.prepare('SELECT id FROM series WHERE slug = ?').get(item.slug) as { id: number }
      // 只挂本合集内、尚未归系列的章：slug 前缀命中，或 legacy_book_id 对应旧专题 slug 命中
      const legacyClause = hasBooks
        ? 'OR legacy_book_id IN (SELECT id FROM books WHERE slug = ?)'
        : ''
      const args: unknown[] = [row.id, coll.id, `${item.slug}-%`]
      if (hasBooks) args.push(item.slug)
      const upd = db
        .prepare(
          `UPDATE posts SET series_id = ?, updated_at = datetime('now')
           WHERE collection_id = ? AND series_id IS NULL AND (slug LIKE ? ${legacyClause})`,
        )
        .run(...(args as never[]))
      postCount += Number(upd.changes)
    }
    if (postCount === 0) {
      // 数据还没灌进来：不落标记，下次启动再试
      db.exec('ROLLBACK')
      return { series: 0, posts: 0 }
    }
    // 系列内 chapter_no 从 1 连续重编号（按 sort, id）
    db.exec(`
      WITH r AS (
        SELECT id, ROW_NUMBER() OVER (PARTITION BY series_id ORDER BY sort, id) AS n
        FROM posts WHERE series_id IS NOT NULL
      )
      UPDATE posts SET chapter_no = (SELECT n FROM r WHERE r.id = posts.id)
      WHERE id IN (SELECT id FROM r)
    `)
    db.prepare(
      "INSERT INTO settings(key, value) VALUES('series_backfill_v1', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    ).run(JSON.stringify({ at: new Date().toISOString(), series: seriesCount, posts: postCount }))
    db.exec('COMMIT')
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
  return { series: seriesCount, posts: postCount }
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
  summary: string
  seo_title: string
  seo_description: string
  social_image: string
  canonical_path: string
  indexable: number
}

const COLLECTION_SELECT = `c.id, c.slug, c.title, c.subtitle, c.cover, c.kind, c.board, c.access, c.price, c.sort, c.status,
  c.summary, c.seo_title, c.seo_description, c.social_image, c.canonical_path, c.indexable` 

export function listCollections(board?: Board, db: DatabaseSync = useDb()) {
  const sql = board
    ? `SELECT ${COLLECTION_SELECT},
              (SELECT COUNT(*) FROM posts p WHERE p.collection_id = c.id AND p.status = 'published') AS post_count
       FROM collections c WHERE c.board = ? AND c.status = 'published' ORDER BY c.sort, c.id`
    : `SELECT ${COLLECTION_SELECT},
              (SELECT COUNT(*) FROM posts p WHERE p.collection_id = c.id) AS post_count
       FROM collections c ORDER BY c.sort, c.id`
  return board ? db.prepare(sql).all(board) : db.prepare(sql).all()
}

export function listAllCollections(db: DatabaseSync = useDb()) {
  return db
    .prepare(
      `SELECT ${COLLECTION_SELECT},
              (SELECT COUNT(*) FROM posts p WHERE p.collection_id = c.id) AS post_count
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

/** 合集详情：目录 + 每章 access / type / 时长；按系列序、系列内章序排（无系列的章排最后、保持旧序） */
export function collectionToc(collectionId: number, db: DatabaseSync = useDb()) {
  return db
    .prepare(
      `SELECT p.id, p.slug, p.title, p.summary, p.type, p.access, p.price, p.chapter_no, p.duration,
              p.preview_seconds, p.sort, p.status, p.series_id,
              (SELECT slug FROM series s WHERE s.id = p.series_id) AS series_slug,
              CASE WHEN p.type = 'article' THEN length(p.body) ELSE 0 END AS chars
       FROM posts p
       LEFT JOIN series s ON s.id = p.series_id
       WHERE p.collection_id = ? AND p.status = 'published'
       ORDER BY (s.id IS NULL), s.sort, s.id, p.sort, p.id`,
    )
    .all(collectionId)
}

// ─── 系列 ────────────────────────────────────────────────────────────

export type SeriesRow = {
  id: number
  slug: string
  collection_id: number
  title: string
  subtitle: string
  cover: string
  sort: number
  status: SeriesStatus
}

const SERIES_SELECT = `s.id, s.slug, s.collection_id, s.title, s.subtitle, s.cover, s.sort, s.status`

/** 系列列表：可按合集 id / slug 过滤；publishedOnly 给公开接口用 */
export function listSeries(
  opts: { collectionId?: number; collection?: string; publishedOnly?: boolean } = {},
  db: DatabaseSync = useDb(),
) {
  const where: string[] = []
  const args: unknown[] = []
  if (opts.collectionId) {
    where.push('s.collection_id = ?')
    args.push(opts.collectionId)
  }
  if (opts.collection) {
    where.push('s.collection_id = (SELECT id FROM collections WHERE slug = ?)')
    args.push(opts.collection)
  }
  if (opts.publishedOnly) where.push("s.status = 'published'")
  const postFilter = opts.publishedOnly ? "AND p.status = 'published'" : ''
  return db
    .prepare(
      `SELECT ${SERIES_SELECT},
              (SELECT slug FROM collections c WHERE c.id = s.collection_id) AS collection_slug,
              (SELECT title FROM collections c WHERE c.id = s.collection_id) AS collection_title,
              (SELECT COUNT(*) FROM posts p WHERE p.series_id = s.id ${postFilter}) AS post_count
       FROM series s ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
       ORDER BY s.collection_id, s.sort, s.id`,
    )
    .all(...(args as never[]))
}

export function getSeriesById(id: number, db: DatabaseSync = useDb()): SeriesRow | undefined {
  return db.prepare(`SELECT ${SERIES_SELECT} FROM series s WHERE s.id = ?`).get(id) as SeriesRow | undefined
}

export function getSeriesBySlug(slug: string, db: DatabaseSync = useDb()): SeriesRow | undefined {
  return db.prepare(`SELECT ${SERIES_SELECT} FROM series s WHERE s.slug = ?`).get(slug) as SeriesRow | undefined
}

/**
 * 后台写文章时解析 series 归属：接受 seriesId / series_id，空 / 0 / null = 不归系列。
 * 系列必须存在；同时给了 collectionId 时两者必须一致（系列属于该合集），
 * 没给 collectionId 时以系列所属合集为准。返回归一化后的 { seriesId, collectionId }。
 */
export function resolvePostSeries(
  body: Record<string, unknown> | null | undefined,
  collectionId: number | null,
  db: DatabaseSync = useDb(),
  currentSeriesId: number | null = null,
): { seriesId: number | null; collectionId: number | null } {
  const raw = body && 'seriesId' in body ? body.seriesId : body?.series_id
  // 没传 seriesId（旧前端）= 保留现归属，不冲掉；显式 null / '' / 0 = 脱离系列
  if (raw === undefined) {
    if (!currentSeriesId) return { seriesId: null, collectionId }
    const current = getSeriesById(currentSeriesId, db)
    if (!current) return { seriesId: null, collectionId }
    if (collectionId && collectionId !== current.collection_id)
      throw createError({ statusCode: 400, message: '系列不属于所选合集，请同时调整系列' })
    return { seriesId: currentSeriesId, collectionId: collectionId ?? current.collection_id }
  }
  if (raw === null || raw === '' || Number(raw) === 0) {
    return { seriesId: null, collectionId }
  }
  const seriesId = Number(raw)
  if (!Number.isInteger(seriesId) || seriesId <= 0)
    throw createError({ statusCode: 400, message: 'seriesId 无效' })
  const series = getSeriesById(seriesId, db)
  if (!series) throw createError({ statusCode: 400, message: '系列不存在' })
  if (collectionId && collectionId !== series.collection_id)
    throw createError({ statusCode: 400, message: '系列不属于所选合集' })
  return { seriesId, collectionId: series.collection_id }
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
  series_id: number | null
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
  seo_title: string
  seo_description: string
  social_image: string
  canonical_path: string
  indexable: number
  published_at: string | null
}

const POST_COLS = `p.id, p.slug, p.title, p.summary, p.board, p.category_id, p.collection_id, p.series_id,
  p.type, p.access, p.price, p.preview, p.cover, p.duration, p.preview_seconds,
  p.status, p.sort, p.chapter_no, p.created_at, p.updated_at,
  p.seo_title, p.seo_description, p.social_image, p.canonical_path, p.indexable, p.published_at`

const POST_COLS_FULL = `${POST_COLS}, p.body, p.media_url`

/** 列表：元数据 + 摘要，不带正文（列表页不需要） */
export function listPosts(
  opts: {
    board?: Board
    collection?: string
    series?: string
    seriesId?: number
    category?: string
    type?: PostType
    status?: string
  } = {},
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
  if (opts.series) {
    where.push('p.series_id = (SELECT id FROM series WHERE slug = ?)')
    args.push(opts.series)
  }
  if (opts.seriesId) {
    where.push('p.series_id = ?')
    args.push(opts.seriesId)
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
      (SELECT title FROM collections c WHERE c.id = p.collection_id) AS collection_title,
      (SELECT slug FROM collections c WHERE c.id = p.collection_id) AS collection_slug,
      (SELECT title FROM series s WHERE s.id = p.series_id) AS series_title,
      (SELECT slug FROM series s WHERE s.id = p.series_id) AS series_slug,
      (SELECT name FROM categories ct WHERE ct.id = p.category_id) AS category_name
    FROM posts p ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
    ORDER BY ${opts.series || opts.seriesId ? 'p.chapter_no, p.sort, p.id' : 'p.sort, p.id'}`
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

/** 付费判断：自身付费 / 单篇售价 > 0 / 所属合集付费，任一成立即 paid（series 不参与，章程 v5 定版） */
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
  const sql = `SELECT e.id, e.user_key, e.post_id, e.collection_id,
      e.granted_at, e.expires_at,
      (SELECT title FROM posts p WHERE p.id = e.post_id) AS post_title,
      (SELECT title FROM collections c WHERE c.id = e.collection_id) AS collection_title
    FROM entitlements e ${userKey ? 'WHERE e.user_key = ?' : ''} ORDER BY e.granted_at DESC`
  return userKey ? db.prepare(sql).all(userKey) : db.prepare(sql).all()
}

// ─── 分发回执 ────────────────────────────────────────────────────────

export function listPublications(postId: number, db: DatabaseSync = useDb()) {
  return db
    .prepare(
      `SELECT id, channel, status, remote_url, error, published_at, updated_at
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
