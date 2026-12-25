import { DatabaseSync } from 'node:sqlite'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { blocksToMd, chapterTitleFromMd, type Block } from './markdown'
import { ensureContentSchema } from './content'

/**
 * 知识库数据层：SQLite（Node 内置 node:sqlite，零额外依赖）。
 * 首次启动自动建表，并从 data/books.json 把现有静态书库导进来。
 */
const DB_PATH = process.env.WIKI_DB || resolve(process.cwd(), '.data/wiki.db')
const SEED_FILE = resolve(process.cwd(), 'data/seed/books.json')
const SEED_DIR = resolve(process.cwd(), 'data/seed')

const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS books (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  subtitle TEXT DEFAULT '',
  source_url TEXT DEFAULT '',
  sort INTEGER DEFAULT 0,
  published INTEGER DEFAULT 1,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS chapters (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  book_id INTEGER NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  position INTEGER NOT NULL DEFAULT 0,
  title TEXT NOT NULL,
  md TEXT NOT NULL DEFAULT '',
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_chapters_book ON chapters(book_id, position);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- 管理员账号：首次在本机 /admin/setup 初始化创建，密码只存 scrypt 哈希。
-- 表为空 = 未初始化；一旦有行，setup 接口永久锁定（见 server/utils/auth.ts）。
CREATE TABLE IF NOT EXISTS admin_users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS modules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  subtitle TEXT NOT NULL DEFAULT '',
  href TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'soon' CHECK (status IN ('live', 'soon', 'hidden')),
  sort INTEGER NOT NULL DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

-- 首页「雷达」：近 30 天值得看的信号（HN / GitHub / Reddit，可选 last30days 深研）
CREATE TABLE IF NOT EXISTS trends (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL DEFAULT 'link',
  source TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  url TEXT NOT NULL DEFAULT '',
  score INTEGER NOT NULL DEFAULT 0,
  comments INTEGER NOT NULL DEFAULT 0,
  published_at TEXT NOT NULL DEFAULT '',
  collected_at TEXT NOT NULL DEFAULT (datetime('now')),
  hidden INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_trends_url ON trends(url, source);
`

function seedSettings(db: DatabaseSync) {
  const has = db.prepare('SELECT COUNT(*) AS n FROM settings').get() as { n: number }
  if (has.n > 0) return
  const profile = {
    logo: 'MY',
    label: 'META TACTICS / 元弈',
    brandCjk: '元弈',
    brandEn: 'META TACTICS',
    nameEn: 'DANIEL',
    nameCjk: '',
    roles: [
      { key: 'ENGINEER', label: '全栈工程师' },
      { key: 'FOUNDER', label: '跨境创业者' },
      { key: 'CREATOR', label: '自媒体玩家' },
      { key: 'GROWTH', label: '流量操盘手' },
    ],
    typing: ['全栈工程师', '跨境创业者', '自媒体玩家', '流量操盘手'],
    tagline: '把技术、流量与商业闭环跑通，\n再把过程公开给你看。',
    slogans: ['有趣的人，有料的交流', '靠谱的合作，长期的生意', '先做人，再做事，最后做品牌', '把过程公开，结果自然会来'],
    theme: 'dark' as const,
    stats: [] as { value: string; caption: string }[],
    location: '广东 深圳',
    avatar: '/img/avatar.jpg',
    contact: {
      wechat: 'zq872464',
      wechatNote: '加我微信',
      qr: '/img/wechat-qr.jpg',
      email: '',
      socials: [
        { key: 'wechat', label: '微信', value: 'zq872464' },
        { key: 'xiaohongshu', label: '小红书', value: 'aigc1680' },
        { key: 'douyin', label: '抖音', value: 'aigc1680' },
      ],
      extra: [] as string[],
    },
  }
  db.prepare('INSERT INTO settings(key, value) VALUES(?, ?)').run('profile', JSON.stringify(profile))
}

function seedModules(db: DatabaseSync) {
  const has = db.prepare('SELECT COUNT(*) AS n FROM modules').get() as { n: number }
  if (has.n > 0) return
  const rows = [
    ['wiki', '知识库', '体系化专题，按书分卷，持续更新。', '/wiki', 'live', 1],
    ['blog', '技术分享', '实战复盘与技术笔记。', '/tech', 'live', 2],
    ['products', '产品孵化', '在营 / 内测 / 预告，状态透明。', '/products', 'soon', 3],
    ['courses', '知识付费', '付费专题可试看，解锁后读全文。', '/paid', 'live', 4],
  ]
  const stmt = db.prepare('INSERT INTO modules(key, title, subtitle, href, status, sort) VALUES(?, ?, ?, ?, ?, ?)')
  for (const r of rows) stmt.run(...r)
}

/**
 * 老库一次性修正：技术分享 / 知识付费早已上线（/tech、/paid），
 * 首页入口却还停在旧种子 /blog、/courses + soon，点进去只弹「筹备中」。
 * 只跑一次并落标记，之后后台把入口改回 soon/hidden 不会被启动迁移顶掉。
 */
function fixModulesOnce(db: DatabaseSync) {
  const done = db.prepare("SELECT value FROM settings WHERE key = 'modules_live_v1'").get()
  if (done) return
  db.exec('BEGIN')
  try {
    db.prepare(
      "UPDATE modules SET href = '/tech', status = 'live', updated_at = datetime('now') WHERE key = 'blog' AND (href = '/blog' OR status = 'soon')",
    ).run()
    db.prepare(
      `UPDATE modules SET href = '/paid', status = 'live',
         subtitle = CASE WHEN subtitle = '跨境 / 自媒体 / 流量三套实战课。'
           THEN '知光共创 / 流量操盘，付费专题可试看。' ELSE subtitle END,
         updated_at = datetime('now')
       WHERE key = 'courses' AND (href = '/courses' OR status = 'soon')`,
    ).run()
    db.prepare("INSERT INTO settings(key, value) VALUES('modules_live_v1', datetime('now'))").run()
    db.exec('COMMIT')
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
}

/** 旧库升级：把 chapters.blocks 拍成 md，modules.summary 改名 subtitle。可重复执行。 */
function migrate(db: DatabaseSync) {
  const chCols = db.prepare('PRAGMA table_info(chapters)').all() as { name: string }[]
  // 老库的 chapters 只有 blocks 列，先补 md 列，再回填。
  if (!chCols.some((c) => c.name === 'md')) {
    db.exec("ALTER TABLE chapters ADD COLUMN md TEXT NOT NULL DEFAULT ''")
  }
  const hasBlocks = chCols.some((c) => c.name === 'blocks')
  if (hasBlocks) {
    const rows = db.prepare('SELECT id, blocks FROM chapters').all() as { id: number; blocks: string }[]
    const upd = db.prepare("UPDATE chapters SET md = ?, updated_at = datetime('now') WHERE id = ?")
    db.exec('BEGIN')
    try {
      for (const r of rows) {
        let blocks: Block[] = []
        try {
          blocks = JSON.parse(r.blocks || '[]')
        } catch {}
        upd.run(blocksToMd(blocks), r.id)
      }
      db.exec('COMMIT')
    } catch (e) {
      db.exec('ROLLBACK')
      throw e
    }
    // 回填完成后删掉旧列，避免后续写入两个来源。
    db.exec('ALTER TABLE chapters DROP COLUMN blocks')
  }
  const modCols = db.prepare('PRAGMA table_info(modules)').all() as { name: string }[]
  const hasSummary = modCols.some((c) => c.name === 'summary')
  if (hasSummary && !modCols.some((c) => c.name === 'subtitle')) {
    db.exec('ALTER TABLE modules RENAME COLUMN summary TO subtitle')
  }
  const modCols2 = db.prepare('PRAGMA table_info(modules)').all() as { name: string }[]
  if (!modCols2.some((c) => c.name === 'created_at')) {
    // SQLite 不允许 ADD COLUMN 用非常量默认值，先加空列再回填。
    db.exec('ALTER TABLE modules ADD COLUMN created_at TEXT')
    db.exec("UPDATE modules SET created_at = datetime('now') WHERE created_at IS NULL")
  }
  if (!modCols2.some((c) => c.name === 'updated_at')) {
    db.exec('ALTER TABLE modules ADD COLUMN updated_at TEXT')
    db.exec("UPDATE modules SET updated_at = datetime('now') WHERE updated_at IS NULL")
  }
  const modCols3 = db.prepare('PRAGMA table_info(modules)').all() as { name: string }[]
  if (modCols3.some((c) => c.name === 'summary')) {
    db.exec("UPDATE modules SET subtitle = summary WHERE (subtitle IS NULL OR subtitle = '') AND summary IS NOT NULL")
    db.exec('ALTER TABLE modules DROP COLUMN summary')
  }
}

export function importBooks(
  db: DatabaseSync,
  opts: { onlyMissing?: boolean; replaceChapters?: boolean } = {},
): { books: number; chapters: number } {
  if (!existsSync(SEED_FILE)) return { books: 0, chapters: 0 }
  const raw = JSON.parse(readFileSync(SEED_FILE, 'utf8')) as { books: any[] }
  const insBook = db.prepare('INSERT INTO books(slug, title, subtitle, source_url, sort) VALUES(?, ?, ?, ?, ?)')
  const insCh = db.prepare('INSERT INTO chapters(book_id, position, title, md) VALUES(?, ?, ?, ?)')
  const exists = db.prepare('SELECT id FROM books WHERE slug = ?')
  const delCh = db.prepare('DELETE FROM chapters WHERE book_id = ?')
  const updBook = db.prepare("UPDATE books SET title = ?, subtitle = ?, updated_at = datetime('now') WHERE id = ?")
  let chapters = 0
  let books = 0
  db.exec('BEGIN')
  try {
    raw.books.forEach((b, i) => {
      const found = exists.get(b.slug) as { id: number } | undefined
      if (found && opts.onlyMissing) return
      // replaceChapters：专题已在库里时保留 books 行（id / 发布状态 / 排序），只按种子重建章节。
      // 用于数据编排修正这类「正文结构变了」的换版；后台手改过的章节会被种子覆盖。
      if (found && opts.replaceChapters) {
        // 后台手改过的专题整本保留（updated_at 被后台写入刷新）
        const edited = db
          .prepare("SELECT COUNT(*) AS n FROM chapters WHERE book_id = ? AND updated_at > created_at")
          .get(found.id) as { n: number }
        if (edited.n > 0) return
        const bookId = found.id
        delCh.run(bookId)
        updBook.run(b.title, b.subtitle ?? '', bookId)
        writeChapters(insCh, bookId, b, () => chapters++)
        return
      }
      const r = insBook.run(b.slug, b.title, b.subtitle ?? '', b.sourceUrl ?? '', i)
      const bookId = Number(r.lastInsertRowid)
      books++
      writeChapters(insCh, bookId, b, () => chapters++)
    })
    db.exec('COMMIT')
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
  return { books, chapters }
}

/** 种子是「目录 + 一组 md 文件」：每个章节正文就是 data/seed/<slug>/<file>.md，标题取 md 里第一个 # 标题。 */
function writeChapters(insCh: ReturnType<DatabaseSync['prepare']>, bookId: number, b: any, tick: () => void) {
  ;(b.chapters ?? []).forEach((c: any, pos: number) => {
    let title = `第 ${pos + 1} 章`
    let md = ''
    if (typeof c === 'string') {
      const file = resolve(SEED_DIR, b.slug, c)
      if (existsSync(file)) {
        md = readFileSync(file, 'utf8')
        title = chapterTitleFromMd(md, c.replace(/\.md$/, ''))
      }
    } else {
      // 兼容老格式：books.json 里直接内联 blocks
      const blocks = (c?.blocks ?? []).filter((x: Block) => x && (x.text || (x.imgs && x.imgs.length)))
      md = blocksToMd(blocks)
      title = c?.title ?? title
    }
    insCh.run(bookId, pos, title, md)
    tick()
  })
}

/**
 * 知识库换版：SEED_VERSION 变了，就按 data/seed 重新编排各专题的章节。
 *
 * 规则（v5 起）：
 *   - 只动 data/seed/books.json 里列出的专题；别的专题（含后台新建的）不碰；
 *   - 专题里有章节在后台被改过（updated_at > created_at）→ 整本跳过，保留人工编辑；
 *   - 其余专题按种子重建章节：修章节编排这类「结构整体不对」的问题必须能覆盖旧章节，
 *     所以这里会删旧章节行再写入。books 行本身（id / 发布状态）保留。
 */
const SEED_VERSION = '2026-12-v8'

function reseedIfOutdated(db: DatabaseSync) {
  const row = db.prepare("SELECT value FROM settings WHERE key = 'seed_version'").get() as { value: string } | undefined
  // 老版本这里存的是 JSON 字符串（带引号），一并认掉
  if (row?.value === SEED_VERSION || row?.value === JSON.stringify(SEED_VERSION)) {
    if (row.value !== SEED_VERSION) db.prepare("UPDATE settings SET value = ? WHERE key = 'seed_version'").run(SEED_VERSION)
    return
  }
  const added = importBooks(db, { replaceChapters: true })
  db.prepare("INSERT INTO settings(key, value) VALUES('seed_version', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(SEED_VERSION)
  return added
}

function openDb(): DatabaseSync {
  mkdirSync(dirname(DB_PATH), { recursive: true })
  const db = new DatabaseSync(DB_PATH)
  db.exec(SCHEMA)
  migrate(db)
  seedSettings(db)
  seedModules(db)
  fixModulesOnce(db)
  // 知识付费模块副标题去知光字样（只改旧文案，后台改过的保留）
  db.prepare(
    "UPDATE modules SET subtitle = '付费专题可试看，解锁后读全文。', updated_at = datetime('now') WHERE key = 'courses' AND subtitle LIKE '%知光%'",
  ).run()
  const n = db.prepare('SELECT COUNT(*) AS n FROM books').get() as { n: number }
  if (n.n === 0) importBooks(db)
  reseedIfOutdated(db)
  ensureContentSchema(db)
  return db
}

export function useDb(): DatabaseSync {
  const g = globalThis as unknown as { __wikiDb?: DatabaseSync }
  if (!g.__wikiDb) g.__wikiDb = openDb()
  return g.__wikiDb
}

export type Social = { key: string; label: string; value: string }
export type Profile = {
  logo: string
  label: string
  nameEn: string
  nameCjk: string
  /** 所在城市，显示在名字下方（参考微信名片） */
  location: string
  /** 头像图片地址，站内路径或外链 */
  avatar: string
  roles: { key: string; label: string }[]
  typing: string[]
  tagline: string
  /** 标语轮播：名片上每几秒换一句 */
  slogans: string[]
  /** 首页主题：dark 墨黑星河 / light 纸白日食 */
  theme: 'dark' | 'light'
  stats: { value: string; caption: string }[]
  contact: {
    wechat: string
    wechatNote: string
    /** 微信二维码图片地址 */
    qr: string
    email: string
    /** 微信 / 小红书 / 抖音等社交账号 */
    socials: Social[]
    extra: string[]
  }
}

const DEFAULT_SOCIALS: Social[] = [
  { key: 'wechat', label: '微信', value: 'zq872464' },
  { key: 'xiaohongshu', label: '小红书', value: 'aigc1680' },
  { key: 'douyin', label: '抖音', value: 'aigc1680' },
]

/** 老 profile 补齐新字段（location / avatar / qr / socials），幂等：缺什么补什么并写回一次 */
function normalizeProfile(p: Profile): Profile {
  if (!p || !('logo' in p)) return p
  let dirty = false
  // 品牌名：老库里没有这两个字段，补默认值（元弈 / META TACTICS）
  if (typeof p.brandCjk !== 'string') { p.brandCjk = '元弈'; dirty = true }
  if (typeof p.brandEn !== 'string') { p.brandEn = 'META TACTICS'; dirty = true }
  // logo 还是老值 PJ. 时顺手换掉，其余保持用户改过的
  if (p.logo === 'PJ.') { p.logo = 'MY'; dirty = true }
  if (typeof p.location !== 'string') { p.location = '广东 深圳'; dirty = true }
  if (typeof p.avatar !== 'string') { p.avatar = '/img/avatar.jpg'; dirty = true }
  if (!Array.isArray(p.slogans)) {
    p.slogans = ['有趣的人，有料的交流', '靠谱的合作，长期的生意', '先做人，再做事，最后做品牌', '把过程公开，结果自然会来']
    dirty = true
  }
  if (p.theme !== 'dark' && p.theme !== 'light') { p.theme = 'dark'; dirty = true }
  if (!p.contact || typeof p.contact !== 'object') { p.contact = {} as Profile['contact']; dirty = true }
  if (typeof p.contact.qr !== 'string') { p.contact.qr = '/img/wechat-qr.jpg'; dirty = true }
  if (!Array.isArray(p.contact.socials)) {
    p.contact.socials = DEFAULT_SOCIALS.map((s) => ({ ...s, value: s.key === 'wechat' ? p.contact.wechat || s.value : s.value }))
    dirty = true
  }
  if (!Array.isArray(p.contact.extra)) { p.contact.extra = []; dirty = true }
  if (dirty) setSetting('profile', p)
  return p
}

export function getProfile(db = useDb()): Profile {
  const row = db.prepare("SELECT value FROM settings WHERE key = 'profile'").get() as { value: string } | undefined
  return row ? normalizeProfile(JSON.parse(row.value) as Profile) : ({} as Profile)
}

export function setSetting(key: string, value: unknown) {
  useDb()
    .prepare('INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run(key, JSON.stringify(value))
}

export function listBooks(db = useDb()) {
  return db
    .prepare(
      `SELECT b.id, b.slug, b.title, b.subtitle, b.source_url AS sourceUrl, b.published, b.sort,
              (SELECT COUNT(*) FROM chapters c WHERE c.book_id = b.id) AS chapterCount
       FROM books b ORDER BY b.sort, b.id`,
    )
    .all()
}

export function getBookBySlug(slug: string, db = useDb()) {
  return db
    .prepare(
      `SELECT b.id, b.slug, b.title, b.subtitle, b.source_url AS sourceUrl, b.published
       FROM books b WHERE b.slug = ?`,
    )
    .get(slug) as { id: number; slug: string; title: string; subtitle: string; sourceUrl: string; published: number } | undefined
}

export function listChapters(bookId: number, db = useDb()) {
  return db
    .prepare('SELECT id, position, title, length(md) AS chars FROM chapters WHERE book_id = ? ORDER BY position, id')
    .all(bookId)
}

export function getChapter(bookId: number, chapterId: number, db = useDb()) {
  const row = db
    .prepare('SELECT id, position, title, md FROM chapters WHERE book_id = ? AND id = ?')
    .get(bookId, chapterId) as { id: number; position: number; title: string; md: string } | undefined
  return row
}

/**
 * 知识库不展示知光共创相关专题（2026-12-25 定版）：只隐藏书架/搜索展示，
 * 不删 books/chapters 数据，后台仍可管理；知识付费侧合集不受影响。
 */
const WIKI_HIDDEN_SLUGS = new Set([
  'zhiguang', 'sop-199', 'operator-plan', 'traffic-basics', 'redbook-series',
  'private-domain-manual', 'private-domain-camp', 'redbook-traffic',
])
function isWikiHidden(b: any) {
  return WIKI_HIDDEN_SLUGS.has(b.slug) || /知光|共创199|共创操盘/.test(`${b.title ?? ''} ${b.subtitle ?? ''}`)
}
/** 章节标题带知光字样的也不进书架/搜索（如流量操盘下的知光入门章），数据保留、付费侧不受影响 */
function isWikiHiddenChapter(c: any) {
  return /知光/.test(String(c.title ?? ''))
}

/** 知识库总览：专题 + 章节标题 + 阅读时长估算（500 字 / 分钟），给前台书架和搜索用 */
export function wikiIndex(db = useDb()) {
  const books = listBooks(db).filter((b: any) => b.published === 1 && !isWikiHidden(b)) as any[]
  const stmt = db.prepare('SELECT id, position, title, length(md) AS chars FROM chapters WHERE book_id = ? ORDER BY position, id')
  return books.map((b) => {
    const chapters = (stmt.all(b.id) as any[]).filter((c) => !isWikiHiddenChapter(c)).map((c) => ({
      id: c.id,
      position: c.position,
      title: c.title,
      chars: c.chars,
      minutes: Math.max(1, Math.round(c.chars / 500)),
    }))
    return {
      ...b,
      chapters,
      chapterCount: chapters.length,
      minutes: chapters.reduce((n, c) => n + c.minutes, 0),
    }
  })
}
