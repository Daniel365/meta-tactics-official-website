# 内容架构重构计划：分类 / 合集 / 付费内容

> 目标：把「知识库 / 技术分享 / 知识付费」从三个孤岛，收成**一套内容模型 + 三个入口视图**。
> 结论先说：**不要做三套 CRUD**，做一套 `posts`，用 `board` 字段分入口；分类和合集是两个独立的分类维度，都做标准 CRUD；付费是**合集 / 单篇两级开关**，正文永不进公开 API。

---

## 1. 现状盘点（以库为准，不是 seed 为准）

| 专题 slug | 标题 | 章数 | 现在的归属直觉 |
|---|---|---|---|
| start-here | 开始之前 | 4 | 知识库 · 方法论 |
| cross-border | 跨境从 0 到 1 | 4 | 知识库 · 跨境 |
| content-engine | 内容引擎 | 4 | 知识库 · 自媒体 |
| traffic | 流量获取 | 4 | 知识库 · 流量 |
| ai-workflow | AI 工作流 | 3 | 知识库 · AI |
| build | 产品化 | 3 | 知识库 · 方法论 |
| sop-199 | 知光AI：共创199销转SOP | 8 | **合集：知光共创** |
| operator-plan | 知光AI：共创操盘手落地执行计划书 | 11 | **合集：知光共创 / 流量操盘** |
| redbook-traffic | 知光共创六：红书暴力引流大法 | 4 | **合集：知光共创** |
| private-domain-camp | 知光共创六：最强私域爆粉巅峰训练营 | 2 | **合集：知光共创** |
| private-domain-manual | 知光共创四：私域打粉实战手册 | 7 | **合集：知光共创** |
| redbook-series | 知光共创三：小红书系列课程 | 2 | **合集：知光共创** |
| push-logic | 各平台的底层推流逻辑 | 6 | **合集：流量操盘** |
| traffic-basics | 知光共创二：引流认知搭建及前期准备 | 5 | **合集：知光共创** |
| entry-primer | 知光互动与流量圈入门一本通 | 5 | **合集：流量操盘** |
| ai-bushaoxin-guide | AI不烧心指南（新手） | 26 | **合集：AI 干货** |
| fde-case100 | Datawhale FDE案例100 | 24 | **合集：AI 干货** |

合计 17 本 / 122 章。前 6 本是「自己写的体系」，后 11 本是「收进来的素材」——这两批的**读者心智完全不同**，现在混在同一个书架里，是首页入口说不清「技术分享」和「知识库」差在哪的根因。

三个问题各自独立，别混在一起解：

1. **同一批文章需要「分类」**：知光共创 7 本应该是一个合集，不是一个一个的专题。
2. **入口要分清**：知识库 / 技术分享 / 知识付费都是「文章」，但读者预期不同。
3. **付费**：知识付费要能锁住内容，不是只挂个「筹备中」。

---

## 2. 模型设计（核心决策）

### 2.1 一套内容，三个入口

不做 `articles` / `posts` / `courses` 三张表。做**一张 `posts` + `board` 字段**：

```
posts
  id / slug / title / summary
  board        wiki | tech | paid      ← 入口（决定它出现在哪个门面）
  category_id  → categories.id         ← 分类（一个文章只属于一个分类）
  collection_id → collections.id        ← 合集（可选；一个合集 = 一个系列，多篇）
  type         article | video | audio | book
  access       free | paid             ← 单篇付费（合集付费时它跟随合集）
  price        分，0 = 不单卖
  status       draft | published | hidden
  sort / published_at / updated_at
```

**为什么不用三张表**：知识库的「开始之前」和技术分享的一篇笔记，本质都是 `markdown + 元数据`。三张表 = 三套 CRUD + 三套列表 + 三套权限，维护成本翻三倍，还容易把同一篇文章复制两份。`board` 是**视图字段**，不是实体字段——改一个值就能把一篇文章从「技术分享」挪到「知识库」，不用搬家。

**为什么 `category` 和 `collection` 分开**：

| | 分类 category | 合集 collection |
|---|---|---|
| 粒度 | 宽（AI / 流量 / 跨境 / 方法论） | 窄（知光共创 / 流量操盘 / AI 干货） |
| 关系 | 一个文章属于**一个**分类 | 一个文章属于**0 或 1 个**合集 |
| 用途 | 侧栏筛选、首页入口标签 | 读者按系列连续读、付费打包 |
| 顺序 | 固定枚举 | 有 `sort`，读者可从头读到尾 |
| 例子 | AI 干货下的 26 章是「AI」分类 | 这 26 章同时是「AI 干货」合集 |

> 一句话：**分类回答「这是什么」，合集回答「这一组为什么放一起」**。知光共创的 7 本，分类都是「流量」，合集都是「知光共创」——所以两个维度都要。

### 2.2 现有 `books/chapters` 怎么迁移

不丢数据，分两步：

**Step 1（不改表，先兼容）**
- `books` 视为「合集」的雏形：每个 book 变成一个 `collection`，`chapters` 变成 `posts`（`board='wiki'`）。
- 迁移脚本 `scripts/migrate-collections.ts`：
  - `INSERT INTO collections (slug, title, subtitle, cover, sort, access)` 从 `books` 复制；
  - `INSERT INTO posts (slug, title, summary, board='wiki', collection_id, type='book'|'article', status, sort)` 从 `chapters` 复制，`body = md`；
  - 写映射表 `legacy_book_id / legacy_chapter_id` 到 `posts`，路由 `/books/:slug/:chapterId` 继续能解析（301 到新地址）。
- **迁移是 copy，不是 move**：旧表保留只读 30 天，随时可回滚（`.data/wiki.db.bak-before-recharter` 已经在）。

**Step 2（后台切换）**
- 后台「知识库」页改读 `posts`；旧 `books` 表只留迁移期读。
- 首页入口 `/wiki` 改为「合集墙」：每个合集一张卡（封面 + 标题 + N 篇 + 免费/付费角标）。

### 2.3 付费怎么锁（关键）

**原则：付费正文永不进公开 API。**

```
GET /api/posts            → 只返回 status=published 的元数据；access=paid 的 body 为空，只给 preview（前 3 段 / 800 字）
GET /api/posts/:slug      → 免费：全文；付费：preview + paywall 字段（不返回 body）
GET /api/paid/:slug       → 需签名 cookie（付费后签发），返回全文
```

- 付费单位：**合集级**（买一个合集解锁里面所有 `access='paid'` 的文章）或**单篇**（`price>0`）。两级都支持，前台显示「本合集 12 篇，¥99 解锁」。
- 鉴权：沿用现有 `ADMIN_TOKEN` 的 cookie 机制，扩展成 `buyer` 角色 + 一张 `entitlements(user_id, collection_id | post_id, expires_at)`。
- 支付：先接**微信 / 支付宝个人码 + 人工发货**（`entitlements` 手工开通），跑通再加支付回调。**不在本轮接支付 SDK**。
- 防抓：preview 用服务端截断，不在前端 `v-if` 藏正文；`/api/paid` 校验 `entitlement` 再返回。

---

## 3. 三个入口怎么分（最终版）

| 入口 | 路由 | 内容 | 付费 | 读者预期 |
|---|---|---|---|---|
| **知识库** | `/wiki` | 合集墙 + 免费/付费合集 | 部分合集付费 | 「我想系统学一门」 |
| **技术分享** | `/tech` | 单篇技术文章（`board='tech'`，不挂合集） | 免费 | 「他最近在搞什么」 |
| **知识付费** | `/paid` | 付费合集（课程/训练营）+ 单篇付费 | 必须付费 | 「我要买一套」 |

**为什么技术分享不单独做专题**：技术分享是**流水**，知识库是**存货**。一篇技术文章看完就完，不需要章节顺序、不需要合集；把它塞进专题，会让「开始之前」这种体系课和「今天踩的坑」混在一起。技术分享用 `category` 过滤就够（AI / 后端 / 前端 / 运维 / 踩坑）。

**知识付费为什么要单独入口**：付费内容的首要任务是「说清买什么」，需要价格、目录、试看、FAQ；和免费知识库的「慢慢读」是两种页面，不能混排。

---

## 4. 数据库变更（DDL 草案）

```sql
-- 分类：固定枚举 + 可后台加
CREATE TABLE categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  sort INTEGER DEFAULT 0,
  color TEXT DEFAULT ''            -- 前端标签色
);

-- 合集
CREATE TABLE collections (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT UNIQUE NOT NULL,
  title TEXT NOT NULL,
  subtitle TEXT DEFAULT '',
  cover TEXT DEFAULT '',
  board TEXT NOT NULL DEFAULT 'wiki',   -- wiki | paid
  access TEXT NOT NULL DEFAULT 'free',  -- free | paid
  price INTEGER DEFAULT 0,              -- 分；0 = 不单卖
  sort INTEGER DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'published'
);

-- 文章（统一实体）
CREATE TABLE posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT UNIQUE NOT NULL,
  title TEXT NOT NULL,
  summary TEXT DEFAULT '',
  board TEXT NOT NULL DEFAULT 'wiki',      -- wiki | tech | paid
  category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  collection_id INTEGER REFERENCES collections(id) ON DELETE SET NULL,
  type TEXT NOT NULL DEFAULT 'article',    -- article | video | audio | book
  access TEXT NOT NULL DEFAULT 'free',     -- free | paid
  price INTEGER DEFAULT 0,
  preview TEXT DEFAULT '',                 -- 付费文章的试看正文（md）
  body TEXT DEFAULT '',                    -- 正文（付费也存，但只在 /api/paid 出）
  status TEXT NOT NULL DEFAULT 'draft',
  sort INTEGER DEFAULT 0,
  legacy_book_id INTEGER,
  legacy_chapter_id INTEGER,
  created_at / updated_at
);

CREATE TABLE entitlements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_key TEXT NOT NULL,        -- 购买者标识（微信 openid / 手工开通的邮箱）
  post_id INTEGER,
  collection_id INTEGER,
  granted_at TEXT DEFAULT (datetime('now')),
  expires_at TEXT
);
```

索引：`posts(board, status, sort)`、`posts(collection_id, sort)`、`posts(category_id)`、`entitlements(user_key)`。

---

## 5. 后台 CRUD（shadcn-vue，全部 `--adm-*` 令牌）

| 页面 | 操作 | 说明 |
|---|---|---|
| `/admin/collections` | 合集 CRUD | 标题 / slug / 封面 / 入口 / 免费或付费 / 价格 / 排序 / 状态 |
| `/admin/categories` | 分类 CRUD | 名称 / slug / 颜色 / 排序；删除时把文章 `category_id` 置空并提示 |
| `/admin/posts` | 文章 CRUD | 列表（按 board / collection / category / status 过滤）+ 编辑（Markdown 编辑器复用现有 wiki 编辑器） |
| `/admin/posts/:id` | 编辑 | 左：字段；右：Markdown 写/分屏/预览 + ⌘S；付费文章有「试看内容」独立编辑区 |
| `/admin/entitlements` | 手工开通 | 输入 `user_key` + 选合集/单篇 + 到期日；列表 + 撤销 |

交互细节：
- 列表用 `<Table>` + 顶部 `Select` 过滤（board / collection / category / status），不做多级 Tab。
- 拖拽排序用现有 `move` 接口的上下按钮（和 modules 一致），不引拖拽库。
- 文章编辑器的「合集」是搜索选择器（`Command` 组件），不是下拉——合集会有几十个。

---

## 6. 前台页面

| 路由 | 内容 |
|---|---|
| `/wiki` | 合集墙（卡片：封面、标题、N 篇、免费/付费角标、进度） |
| `/wiki/:collection` | 合集详情：目录 + 简介 + 「开始读 / 继续读」；付费合集显示价格和解锁按钮 |
| `/wiki/:collection/:post` | 阅读页（现有三栏 + 快捷键保留）；付费文章未解锁 → 显示 preview + 解锁卡 |
| `/tech` | 技术分享列表：分类筛选 + 卡片流（无合集） |
| `/tech/:slug` | 单篇阅读 |
| `/paid` | 付费合集/单篇列表：价格、包含内容、试看 |
| `/paid/:slug` | 购买页 + 目录 + FAQ |

旧路由 `/books/:slug/:chapterId` 保留 301 到 `/wiki/:collection/:post`，收藏不失效。

---

## 7. API 变更

```
# 公开
GET  /api/collections?board=wiki|paid
GET  /api/collections/:slug              目录 + 每篇 access
GET  /api/posts?board=tech&category=ai   列表（不含付费正文）
GET  /api/posts/:slug                    免费全文 / 付费 preview
GET  /api/categories

# 付费
POST /api/paid/unlock                     { postId | collectionId, payToken } → 写 entitlement + cookie
GET  /api/paid/:slug                      校验 entitlement 后返回全文

# 后台（沿用 wiki_admin cookie）
CRUD /api/admin/collections
CRUD /api/admin/categories
CRUD /api/admin/posts
GET/POST/DELETE /api/admin/entitlements
```

**兼容**：`/api/wiki/tree`、`/api/wiki/books*` 保留一个版本周期，内部转调新表。

---

## 8. 实施顺序（每步都可上线）

| 阶段 | 内容 | 验收 |
|---|---|---|
| **P0** | 迁移脚本：books→collections、chapters→posts；旧表只读保留 | `posts` 行数 = 122；`/wiki/:collection/:post` 打开正文与旧页一致 |
| **P1** | 分类 + 合集后台 CRUD（shadcn）；首页合集墙 | 后台能建「知光共创 / 流量操盘 / AI 干货」三个合集，前台可见 |
| **P2** | 技术分享入口 `/tech` + 分类过滤 | 后台 `board=tech` 的文章只在 `/tech` 出现 |
| **P3** | 付费：`access/price/preview` + preview 截断 + `/paid` 页 + 手工开通 | 付费文章在 `/api/posts/:slug` 只出 preview；开通后 `/api/paid/:slug` 出全文 |
| **P4** | 旧路由 301 + 文档 + 搜索（`⌘K` 跨 board） | 旧书签可用；搜索能搜到付费文章标题但正文不可读 |

---

## 9. 已定的取舍（写下来防止反复）

- ❌ 不做三套 CRUD（articles / posts / courses）——一套 `posts` + `board`。
- ❌ 不做多级分类（分类 → 子分类）——分类一层 + 合集一层，已经够。
- ✅ 合集必须有 `sort`，因为读者要「从头读到尾」。
- ✅ 付费只锁 `body`，不锁元数据；SEO 能收录标题和摘要，这是转化入口。
- ✅ 迁移 copy 不 move，旧表保留 30 天。
- ⏳ 支付 SDK 本轮不接；先用个人收款码 + 后台手工开通 `entitlements`。

---

## 10. 一句话回答你的三个问题

1. **要加合集 CRUD 吗？** 要，但不是新做一套——把 `books` 升级成 `collections`，文章从 `chapters` 升成 `posts`。知光共创 7 本、流量操盘 2 本、AI 干货 2 本，正好是三个合集。
2. **知识库 / 技术分享 / 知识付费要不要分开？** 数据不分（一张 `posts`），页面分（`/wiki` `/tech` `/paid` 三个入口）。技术分享不做专题，做分类。
3. **付费怎么做？** 合集级 + 单篇级两个开关；付费正文不进公开 API，只给 preview；解锁靠 `entitlements`，先手工开通，跑通再上支付。
