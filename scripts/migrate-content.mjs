#!/usr/bin/env node
/**
 * P0 迁移：books / chapters → collections / posts（copy，不 move）。
 *
 * 口径（CHARTER.md §1、§3）：
 *   - 后 11 本收进 3 个合集：知光共创(7) / 流量操盘(2) / AI 干货(2)
 *   - 前 6 本保持独立体系专题，collection_id = NULL
 *   - 章 = 一个 post（type=article），body = md，sort = position，chapter_no = position+1
 *   - 旧表保留只读，legacy_book_id / legacy_chapter_id 回填供 301
 *
 * 幂等：已存在同 legacy_chapter_id 的 post 会跳过，可重复执行。
 *
 * 用法：node scripts/migrate-content.mjs
 */
import { DatabaseSync } from 'node:sqlite'
import { resolve } from 'node:path'

const DB = process.env.WIKI_DB || resolve(process.cwd(), '.data/wiki.db')

/** slug → 主合集 slug；不在表里的 = 独立体系专题 */
const COLLECTION_MAP = {
  // 知光共创（7 本 / 39 章）
  'sop-199': 'zhiguang',
  'operator-plan': 'zhiguang',
  'redbook-traffic': 'zhiguang',
  'private-domain-camp': 'zhiguang',
  'private-domain-manual': 'zhiguang',
  'redbook-series': 'zhiguang',
  'traffic-basics': 'zhiguang',
  // 流量操盘（2 本 / 11 章）
  'push-logic': 'traffic-ops',
  'entry-primer': 'traffic-ops',
  // AI 干货（2 本 / 50 章）
  'ai-bushaoxin-guide': 'ai-goods',
  'fde-case100': 'ai-goods',
}

const COLLECTIONS = [
  {
    slug: 'zhiguang',
    title: '知光共创',
    subtitle: '从 0 到 1 跑通一条可复制的销转与私域增长链路',
    kind: 'collection',
    board: 'wiki',
    access: 'paid',
    price: 19900,
    sort: 1,
  },
  {
    slug: 'traffic-ops',
    title: '流量操盘',
    subtitle: '推流逻辑、引流认知与前期准备，先把底层看明白',
    kind: 'collection',
    board: 'wiki',
    access: 'paid',
    price: 9900,
    sort: 2,
  },
  {
    slug: 'ai-goods',
    title: 'AI 干货',
    subtitle: 'AI 工具与方法论的免费精选，新手可直接上手',
    kind: 'collection',
    board: 'wiki',
    access: 'free',
    price: 0,
    sort: 3,
  },
]

const CATEGORIES = [
  { slug: 'tech-share', name: '技术分享', color: '#2563eb', sort: 1 },
  { slug: 'ai', name: 'AI', color: '#7c3aed', sort: 2 },
  { slug: 'traffic', name: '流量', color: '#ea580c', sort: 3 },
  { slug: 'cross-border', name: '跨境', color: '#0891b2', sort: 4 },
  { slug: 'methodology', name: '方法论', color: '#475569', sort: 5 },
  { slug: 'media', name: '自媒体', color: '#db2777', sort: 6 },
]

/** book slug → 分类 slug */
const CATEGORY_MAP = {
  'start-here': 'methodology',
  'cross-border': 'cross-border',
  'content-engine': 'media',
  traffic: 'traffic',
  'ai-workflow': 'ai',
  build: 'methodology',
  'sop-199': 'traffic',
  'operator-plan': 'traffic',
  'redbook-traffic': 'traffic',
  'private-domain-camp': 'traffic',
  'private-domain-manual': 'traffic',
  'redbook-series': 'media',
  'push-logic': 'traffic',
  'traffic-basics': 'traffic',
  'entry-primer': 'traffic',
  'ai-bushaoxin-guide': 'ai',
  'fde-case100': 'ai',
}

const db = new DatabaseSync(DB)
db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;')

// ── 表结构（与 server/utils/content.ts 保持一致，脚本可独立跑） ──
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
`)

const insColl = db.prepare(
  `INSERT INTO collections(slug, title, subtitle, kind, board, access, price, sort)
   VALUES(?, ?, ?, ?, ?, ?, ?, ?)
   ON CONFLICT(slug) DO NOTHING`,
)
const insCat = db.prepare(
  `INSERT INTO categories(slug, name, color, sort) VALUES(?, ?, ?, ?)
   ON CONFLICT(slug) DO NOTHING`,
)

let newColl = 0
let newCat = 0
let newPost = 0
let skipped = 0

db.exec('BEGIN')
try {
  for (const c of COLLECTIONS) {
    const r = insColl.run(c.slug, c.title, c.subtitle, c.kind, c.board, c.access, c.price, c.sort)
    newColl += r.changes
  }
  for (const c of CATEGORIES) {
    const r = insCat.run(c.slug, c.name, c.color, c.sort)
    newCat += r.changes
  }

  const collId = Object.fromEntries(
    (db.prepare('SELECT slug, id FROM collections').all()).map((r) => [r.slug, r.id]),
  )
  const catId = Object.fromEntries((db.prepare('SELECT slug, id FROM categories').all()).map((r) => [r.slug, r.id]))

  const books = db.prepare('SELECT id, slug, title FROM books ORDER BY sort, id').all()
  const insPost = db.prepare(
    `INSERT INTO posts(slug, title, board, category_id, collection_id, type, access, body,
                       status, sort, chapter_no, legacy_book_id, legacy_chapter_id)
     VALUES(?, ?, 'wiki', ?, ?, 'article', 'free', ?, 'published', ?, ?, ?, ?)`,
  )
  const exists = db.prepare('SELECT id FROM posts WHERE legacy_chapter_id = ? AND legacy_book_id = ?')

  for (const b of books) {
    const chapters = db
      .prepare('SELECT id, position, title, md FROM chapters WHERE book_id = ? ORDER BY position, id')
      .all(b.id)
    const cid = collId[COLLECTION_MAP[b.slug]] ?? null
    const cat = catId[CATEGORY_MAP[b.slug]] ?? null
    for (const ch of chapters) {
      if (exists.get(ch.id, b.id)) {
        skipped++
        continue
      }
      // 章 slug：book-slug + 序号，保证全局唯一且可读
      const slug = `${b.slug}-${ch.position + 1}`
      insPost.run(slug, ch.title, cat, cid, ch.md || '', ch.position, ch.position + 1, b.id, ch.id)
      newPost++
    }
  }
  db.exec('COMMIT')
} catch (e) {
  db.exec('ROLLBACK')
  console.error('迁移失败，已回滚：', e)
  process.exit(1)
}

const totals = {
  collections: db.prepare('SELECT COUNT(*) AS n FROM collections').get().n,
  categories: db.prepare('SELECT COUNT(*) AS n FROM categories').get().n,
  posts: db.prepare('SELECT COUNT(*) AS n FROM posts').get().n,
}
const perColl = db
  .prepare(
    `SELECT COALESCE(c.title, '(独立专题)') AS title, COUNT(*) AS n
     FROM posts p LEFT JOIN collections c ON c.id = p.collection_id
     GROUP BY p.collection_id ORDER BY c.sort, c.id`,
  )
  .all()

console.log('本次新增：', { collections: newColl, categories: newCat, posts: newPost, skipped })
console.log('库内合计：', totals)
console.table(perColl)
