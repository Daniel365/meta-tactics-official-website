# 内容架构章程 v3：合集 / 章节 / 小节 / 分类 / 付费 / 课程 / 一键发布

> 目标：把「知识库 / 技术分享 / 知识付费」从三个孤岛，收成**一套内容模型 + 三个入口视图**。
> 结论先说：**放一起，做专题划分**。不做三套 CRUD，做一套 `posts`；分类和合集是两个独立维度，都做标准 CRUD；付费是内容的访问属性（合集级 / 单篇级开关），不是一套独立实体；媒体类型（文章 / 视频 / 音频）与付费正交；**课程 = 付费合集**，**一键发布 = 挂在 `posts` 上的分发回执**，两者都不新增内容实体。
>
> v3 相对 v2 的增补：① 把**课程**正式收口为 `collections.kind='course'`（不再另建 `courses` 表）；② 补上**一键发布**的边界与模型（适配器化、**不锁死平台名单**，首批 6 个：公众号 / 知乎 / 小红书 / 掘金 / 头条 / CSDN；分发状态记 `publications`，只发 `type='article'`）。
> v2 相对 v1 的三处修订：① 对齐参考站的四层信息架构（合集 → 章 → 小节）；② 「技术分享」按你的口径定性为**划分出来的一个专题**，不再强制"不挂合集"；③ 补上视频 / 音频的字段与付费试看口径。
> 参考样板：<https://zero-to-sglang.datawhale.cc/ch/part1/%E7%AC%AC1%E7%AB%A0_LLM%E5%85%A5%E9%97%A8.html>

---

## 0. 参考站拆解：他是怎么分的，合不合理

抓了 zero-to-sglang 目录页和「第 1 章 LLM 入门」正文，它的结构是清晰的四层：

| 层 | 参考站实例 | 作用 | 本站对应 |
|---|---|---|---|
| 合集 / 卷 Part | `Part 0 — Before you learn`、`Part I — Foundations`、`Part II — Build Your Own Mini SGL` … | 顶栏切换 + 侧栏分组，决定"从哪卷开始" | `collections` |
| 章 Chapter | `第 1 章 LLM 入门`、`第 2 章 推理入门` …；部分章有「概念 / 代码走读」双版本 | 侧栏一条 = 一篇可翻页的内容，带 Pager 上一页/下一页 | `posts`（一个章 = 一条 post） |
| 小节 Section | `1 本章学习目标` / `3.1 对话与问答` / `4.2.1 单头注意力的做法与局限` | 章内「本页目录」，右侧 TOC 点击跳转 | Markdown 的 `##` / `###` 标题，**不建表** |
| 入口 / 门面 | 首页、Part 导航、Search、社区贡献、黑客松 | 不同读者心智的入口 | `/wiki`、`/tech`、`/paid` |

**合不合理**：合理，而且跟我们现有实现只差一层"合集"。三个判断：

1. **小节不要建表、不要做 CRUD**。参考站的小节只是章内标题，跟着正文走；我们 `WIKI.md` 里 `mdOutline` 抽 h1–h3 生成右侧「本文大纲」已经做到了。硬拆成 `sections` 表会让每改一次标题都要同步一张表，收益为零。将来真要按小节单独售卖/打点时，再从 md 标题自动生成锚点索引即可。
2. **合集必须有顺序，且能跨"书"**。参考站一个 Part 下挂多章；我们现在 17 本 `books` 平铺在书架上，读者看不到"知光共创是一套"。把后半段 11 本收进 3 个合集后，就变成 Part → Chapter → Section 的同构体验。
3. **章不一定都是图文**。参考站有「概念 / 代码走读」两种形态；我们知识付费还要有文章 / 视频 / 音频，所以 `posts.type` 必须是一等公民，不能假设每篇都是 md。

---

## 1. 现状盘点（以库为准，不是 seed 为准）

| # | 专题 slug | 标题 | 章数 | 归属判断 |
|---|---|---|---|---|
| 1 | start-here | 开始之前 | 4 | 知识库 · 体系专题（手写） |
| 2 | cross-border | 跨境从 0 到 1 | 4 | 知识库 · 体系专题（手写） |
| 3 | content-engine | 内容引擎 | 4 | 知识库 · 体系专题（手写） |
| 4 | traffic | 流量获取 | 4 | 知识库 · 体系专题（手写） |
| 5 | ai-workflow | AI 工作流 | 3 | 知识库 · 体系专题（手写） |
| 6 | build | 产品化 | 3 | 知识库 · 体系专题（手写） |
| 7 | sop-199 | 知光AI：共创199销转SOP | 8 | **合集：知光共创** |
| 8 | operator-plan | 知光AI：共创操盘手落地执行计划书 | 11 | **合集：知光共创**（分类可标「流量操盘」） |
| 9 | redbook-traffic | 知光共创六：红书暴力引流大法 | 4 | **合集：知光共创** |
| 10 | private-domain-camp | 知光共创六：最强私域爆粉巅峰训练营 | 2 | **合集：知光共创** |
| 11 | private-domain-manual | 知光共创四：私域打粉实战手册 | 7 | **合集：知光共创** |
| 12 | redbook-series | 知光共创三：小红书系列课程 | 2 | **合集：知光共创** |
| 13 | push-logic | 各平台的底层推流逻辑 | 6 | **合集：流量操盘** |
| 14 | traffic-basics | 知光共创二：引流认知搭建及前期准备 | 5 | **合集：知光共创** |
| 15 | entry-primer | 知光互动与流量圈入门一本通 | 5 | **合集：流量操盘** |
| 16 | ai-bushaoxin-guide | AI不烧心指南（新手） | 26 | **合集：AI 干货** |
| 17 | fde-case100 | Datawhale FDE案例100 | 24 | **合集：AI 干货** |

合计 17 本 / 122 章。第 1–6 本是「自己写的体系」，第 7–17 本是「收进来的素材」——两批读者心智不同，现在平铺在一个书架里，是说不清「知识库 / 技术分享 / 知识付费」差在哪的根因。

**聚合口径（按你说的"从 7 之后"）**：

| 合集 | 收录（原 books） | 本数 | 章数 | 默认归属 |
|---|---|---|---|---|
| 知光共创 | sop-199、operator-plan、redbook-traffic、private-domain-camp、private-domain-manual、redbook-series、traffic-basics | 7 | 39 | 知识库 · 可整体设为付费 |
| 流量操盘 | push-logic、entry-primer | 2 | 11 | 知识库 · 可整体设为付费 |
| AI 干货 | ai-bushaoxin-guide、fde-case100 | 2 | 50 | 知识库 · 免费引流 |

> v1 里 `operator-plan` 标了「知光共创 / 流量操盘」双重归属。**收口规则：一篇内容只属于一个主合集**（避免排序、进度、解锁归属歧义）。它主归「知光共创」，"流量操盘"这个语义用 `category` 标签表达。
> 前 6 本保持独立体系专题，不硬塞进上述三个合集；首页分「体系专题」+「合集」两栏，迁移零风险。

三个问题各自独立，别混在一起解：

1. **分类与合集**：同一批内容需要「这是什么」和「这一组为什么放一起」两个维度，各做一套 CRUD。
2. **入口**：知识库 / 技术分享 / 知识付费都是文章，只是读者预期和访问条件不同。
3. **付费**：知识付费要真能锁住内容（文章锁正文、视频音频锁播放源），不是只挂个「筹备中」。

---

## 2. 模型设计（核心决策）

### 2.1 一套内容，三个入口

不做 `articles` / `posts` / `courses` 三张表。**知识库、技术分享、知识付费、文章、视频、音频、课程全部归总到 `collections + posts` 两张主表**：`posts` 是最小内容单元（章 / 课时 / 一篇），`collections` 是有序的内容组（合集 / 课程），`board` 决定入口视图，`category` / `collection` 是两个分类维度：

```
collections                       ← 合集（Part / 卷）
  id / slug / title / subtitle / cover / sort / access / price / status
  kind           collection | course  ← kind='course' 即「课程」，不是另一张表

categories                        ← 分类（这是什么）
  id / slug / name / color / sort

posts                             ← 章 / 课时（统一内容实体）
  id / slug / title / summary
  board          wiki | tech | paid   ← 入口视图（决定首页落在哪个门面）
  category_id    → categories.id      ← 分类（一个 post 一个分类）
  collection_id  → collections.id     ← 主合集（可选；一个合集 = 有序的一组 post）
  type           article | video | audio
  access         free | paid          ← 单篇访问级别
  price          分，0 = 不单卖
  preview        md / 试看文案；video 试看秒数；audio 试看秒数
  body           md 正文（article）
  media_url      视频 / 音频源地址（仅鉴权通过后由 /api/paid 签发）
  duration       秒（video / audio）
  status         draft | published | hidden
  sort / chapter_no / published_at / updated_at

entitlements                      ← 解锁凭证
  id / user_key / post_id / collection_id / granted_at / expires_at

publications                      ← 一键发布回执（分发状态，不污染内容表）
  id / post_id / channel / status / remote_url / error / published_at

-- 小节（Section）= posts.body 内的 ## / ### 标题，由 mdOutline 自动抽 TOC，不建表
```

**为什么不用三张表**：知识库的一章、技术分享的一篇、知识付费的一节课、课程里的一课时，本质都是「元数据 + 正文或媒体 + 访问条件」。三张表 = 三套 CRUD + 三套列表 + 三套权限，维护成本翻三倍，同一篇内容想同时出现在知识库和付费课里只能复制两份。`board` 是**视图字段**，改一个值就能把一篇内容挪到另一个门面，不用搬家。

**课程怎么归总**：`SITE-PLAN.md` 里的「课程 → 章节 → 课时（图文 / 视频 / 音频）」直接映射为 `collections(kind='course') → posts(type=article|video|audio)`。课程的价格、封面、简介、试看（取课时 `preview` / `preview_seconds`）、解锁（`entitlements.collection_id`）全部复用合集已有机制；`/courses` 只是 `/paid` 里 `kind='course'` 的过滤视图，不新建表、不新建 CRUD。单课 = 一个 `kind='course'` 的合集，专栏 = 多个课程合集再挂一个付费合集（或后续加 `bundle` 字段），会员 = 一张覆盖全部 `kind='course'` 的 `entitlements`。

**为什么 `category` 和 `collection` 分开**：

| | 分类 category | 合集 collection |
|---|---|---|
| 回答的问题 | 这是什么 | 这一组为什么放一起 |
| 粒度 | 宽（技术分享 / AI / 流量 / 跨境 / 方法论） | 窄（知光共创 / 流量操盘 / AI 干货） |
| 关系 | 一个 post 属于**一个**分类 | 一个 post 属于**0 或 1 个**主合集 |
| 顺序 | 固定枚举，可后台增改 | 有 `sort`，读者从头读到尾（参考站 Part→章） |
| 例子 | `operator-plan` 分类 = 流量操盘 | `operator-plan` 主合集 = 知光共创 |
| CRUD | 要 | 要 |

### 2.2 三个入口怎么分（按你的口径修订）

| 入口 | 路由 | 内容 | 付费 | 读者预期 |
|---|---|---|---|---|
| **知识库** | `/wiki` | 体系专题（前 6）+ 合集墙（后 3）；合集详情是 Part→章→小节 | 免费为主，可有付费合集 | 「我想系统学一门」 |
| **技术分享** | `/tech` | **划分出来的一个专题**（`category='技术分享'` / `board='tech'`） | 免费 | 「他最近在搞什么」 |
| **知识付费** | `/paid` | 所有 `access='paid'` 的合集与单篇，含文章 / 视频 / 音频 | 必须付费才能看完整内容 | 「我要买一套 / 一节课」 |

**和 v1 的关键差别**：v1 说"技术分享是流水、不做专题、不挂合集"。按你这次的口径改成——技术分享就是**一个明确划分出来的专题**，内容仍存 `posts`；它默认 `board='tech'`、`category='技术分享'`，可以独立成篇，也允许将来把某几篇技术文章收进一个技术合集（比如「AI 工程实战」）。不再禁止挂合集，只是初期不挂。

**知识付费不是第三套内容，是一个过滤视图**：只要 `access='paid'`（自身付费，或所属合集付费），它就出现在 `/paid`；同时如果它属于某个知识合集，也可以在 `/wiki/:collection` 的目录里出现并带「付费」锁标。换句话说：**`/paid` = 全站付费内容的聚合门面**，不需要把文章复制一份到"课程表"。

入口对照（含课程）：

| 说法 | 落在哪 | 说明 |
|---|---|---|
| 知识库 | `/wiki` | 免费 / 付费合集与体系专题 |
| 技术分享 | `/tech` | 划分出的专题，可独立成篇或挂合集 |
| 知识付费 | `/paid` | 所有 `effective_access='paid'` 的聚合 |
| 文章 / 视频 / 音频 | `posts.type` | 与 `board`、`access` 正交 |
| 课程 | `collections.kind='course'` + `/courses` | 付费合集 + 有序课时，复用付费锁 |

### 2.3 媒体类型与付费正交

`type` 与 `access` 是两个独立维度，自由组合：

| 组合 | 免费部分给什么 | 付费解锁给什么 |
|---|---|---|
| 免费文章 | 全文 md | — |
| 付费文章 | `preview`（前 3 段 / 800 字）+ 解锁卡 | 完整 md |
| 免费视频 / 音频 | 直接播放 | — |
| 付费视频 / 音频 | 试看（前 N 秒）或仅封面 + 目录 | 签名播放地址 / 鉴权代理流 |

**关键实现点**：视频 / 音频不能只靠前端隐藏 `<video>`，否则源地址会直接暴露在页面或公开 API 里。`media_url` 不进任何公开接口；未解锁时只返回 `cover / duration / previewSeconds`，解锁后由 `GET /api/paid/:slug` 返回**短时效签名 URL**（或走带 entitlement 校验的鉴权代理）。音频同理。

**访问级别归一口径（effective_access）**：

```
effective_access(post) = paid
  if post.access == 'paid' OR post.price > 0
  OR post.collection.access == 'paid'
  else free
```

买合集 = 解锁该合集下所有付费 post；买单篇 = 只解锁该 post。**元数据（标题、摘要、章节目录）永远公开**，方便 SEO 和转化；只有 `body` 和 `media_url` 受锁。

### 2.4 付费怎么锁（关键）

**原则：付费正文与媒体源永不进公开 API。**

```
GET /api/posts            → 只返回 status=published 的元数据；paid 的 body 为空，只给 preview
GET /api/posts/:slug      → 免费：全文/媒体；付费：preview + paywall 字段（不返回 body / media_url）
GET /api/paid/:slug       → 校验 entitlement + 签名 cookie，返回全文 / 签名媒体地址
```

- 付费单位：**合集级**（买一个合集解锁里面所有付费章）或**单篇**（`price>0`）。两级都支持，前台显示「本合集 39 章，¥199 解锁」。
- 鉴权：沿用现有管理员 cookie 机制，扩展 `buyer` 角色 + `entitlements(user_key, collection_id | post_id, expires_at)`。
- 支付：先接**微信 / 支付宝个人码 + 人工发货**（后台手工开通 `entitlements`），跑通后再接支付回调。**本轮不接支付 SDK**。
- 防抓：preview 在服务端截断，不在前端 `v-if` 藏正文；`/api/paid` 校验通过才下发。

### 2.5 一键发布（分发范围与边界）

**不锁死平台数量**：一键发布做成统一的 `ChannelAdapter` 插件接口，首发覆盖 **公众号 / 知乎 / 小红书 / 掘金 / 头条 / CSDN** 六个平台；后续要加 B 站 / 视频号 / 微博 / 公众号子号等，只需新增一个适配器 + 排版模板，不改 `posts` 与 `publications` 结构。按接入成本分两批上线：

- **P5a（先跑通）**：公众号（官方 API）、知乎、掘金（技术内容主战场，与 `board='tech'` 对齐）；
- **P5b（随后补齐）**：小红书、头条、CSDN（平台规则与改写模板差异较大，模板化配置后接入）。

| 平台 | 接入方式 | 内容形态与排版口径 |
|---|---|---|
| 公众号 | 官方 API：`stable_token` 缓存 → `media/uploadimg` 图片转微信域 → `draft/add` → `freepublish/submit` → `publish/get` 轮询 | 信息完整长文，正文内联样式（`juice`）；封面素材化 |
| 知乎 | Playwright 持久化登录态，创作者后台自动化 | 问题式 / 专业展开标题，编辑器粘贴清洗；登录态失效后台告警、人工扫码续期 |
| 小红书 | Playwright 持久化登录态，图文笔记发布 | 标题 ≤20 字、口语 + emoji、正文短句 + 话题标签；封面 3:4，长文拆成图文卡片 / 多图 |
| 掘金 | Playwright 持久化登录态，创作者后台自动化（或开放 API 可用时切 API） | 技术向标题 + 分类 / 标签 + 目录与代码块保留；适配专栏 |
| 头条 | Playwright 持久化登录态，图文发布 | 信息流标题、首图 + 分段短 Paragraph、面向泛受众的导语 |
| CSDN | Playwright 持久化登录态，博客发布 | 技术长文 + 标签 + 专栏选择，代码块与目录兼容 |

**内容源与硬约束**：

1. **发布源 = `posts`**，且本期只发 `type='article'`；视频 / 音频不参与一键分发（平台格式、封面、时长规则各异，另议）。
2. **付费内容默认禁止一键分发**。`effective_access='paid'` 的 post 只允许分发服务端截断后的 `preview` 作为引流内容，绝不把付费正文或媒体源推到公域；后台勾选时显式提示并二次确认。
3. **平台改写**：同一篇 `posts.body` 按平台走转换模板（公众号长文、知乎展开、掘金/CSDN 技术排版、头条信息流、小红书拆卡片 + 钩子），不写多份稿；小红书禁外链与导流信息，只做认知引流，不带购买链接和微信号。
4. **状态与幂等**：`publications(post_id, channel, status, remote_url, error, published_at)` 记回执，后台「一键发布」面板显示每个平台 `draft | publishing | published | failed`，失败可重试，同一 post + channel 已 published 不重复推。发前支持预览各平台排版，支持定时发布。
5. **凭据只存服务端**：公众号 `appid/secret` 与各 Playwright 平台的登录态加密落库，绝不进前端与公开 API。

---

## 3. 现有 `books/chapters` 怎么迁移（不丢数据）

**Step 1（copy，不改旧表）** — `scripts/migrate-collections.ts`：

- `INSERT INTO collections`：先建三个合集（知光共创 / 流量操盘 / AI 干货），`board='wiki'`，`sort` 固定；
- `INSERT INTO categories`：建「技术分享 / AI / 流量 / 跨境 / 方法论 / 自媒体」等基础分类；
- `INSERT INTO posts` 从 `chapters` 复制：
  - `board='wiki'`、`type='article'`、`body=md`、`status='published'`；
  - `collection_id` 按上面 §1 的映射表回填（前 6 本为 `NULL`，保持独立体系专题）；
  - `category_id` 按主题回填；
  - `sort = chapters.position`，`chapter_no` 保留原章序；
  - 写 `legacy_book_id / legacy_chapter_id` 到 `posts`，旧路由 `/books/:slug/:chapterId` 可 301 到 `/wiki/:collection/:post`。
- **迁移是 copy 不是 move**：旧 `books` / `chapters` 表保留只读 30 天，随时可回滚（`.data/wiki.db.bak-before-recharter` 已备份）。

**Step 2（后台切换）**：后台「知识库」页改读 `posts`；旧 `/api/wiki/*` 保留一个版本周期，内部转调新表。

**Seed 同步**：`data/seed/books.json` + `scraper/rebuild-seed.mjs` 增加 `collection` 字段，`SEED_VERSION` 加一版；切章规则不变（章 = 原文 h1，h2/h3 留正文当小节，见 `WIKI.md`）。

---

## 4. 数据库变更（DDL 草案）

```sql
CREATE TABLE categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  color TEXT DEFAULT '',
  sort INTEGER DEFAULT 0
);

CREATE TABLE collections (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT UNIQUE NOT NULL,
  title TEXT NOT NULL,
  subtitle TEXT DEFAULT '',
  cover TEXT DEFAULT '',
  kind TEXT NOT NULL DEFAULT 'collection', -- collection | course（课程即付费合集）
  board TEXT NOT NULL DEFAULT 'wiki',    -- wiki | paid（默认落点）
  access TEXT NOT NULL DEFAULT 'free',   -- free | paid
  price INTEGER DEFAULT 0,               -- 分；0 = 不单卖
  sort INTEGER DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'published'
);

CREATE TABLE posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT UNIQUE NOT NULL,
  title TEXT NOT NULL,
  summary TEXT DEFAULT '',
  board TEXT NOT NULL DEFAULT 'wiki',      -- wiki | tech | paid
  category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  collection_id INTEGER REFERENCES collections(id) ON DELETE SET NULL,
  type TEXT NOT NULL DEFAULT 'article' CHECK (type IN ('article','video','audio')),
  access TEXT NOT NULL DEFAULT 'free',     -- free | paid
  price INTEGER DEFAULT 0,
  preview TEXT DEFAULT '',                 -- 试看文案（md）
  body TEXT DEFAULT '',                    -- article 正文
  media_url TEXT DEFAULT '',               -- video/audio 源，仅 /api/paid 下发
  cover TEXT DEFAULT '',                   -- video/audio 封面
  duration INTEGER DEFAULT 0,              -- 秒
  preview_seconds INTEGER DEFAULT 0,       -- 试看秒数
  status TEXT NOT NULL DEFAULT 'draft',
  sort INTEGER DEFAULT 0,
  chapter_no INTEGER DEFAULT 0,            -- 参考站「第 N 章」
  legacy_book_id INTEGER,
  legacy_chapter_id INTEGER,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE entitlements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_key TEXT NOT NULL,       -- 购买者标识（微信 openid / 手工开通邮箱）
  post_id INTEGER,
  collection_id INTEGER,
  granted_at TEXT DEFAULT (datetime('now')),
  expires_at TEXT
);

CREATE TABLE publications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  channel TEXT NOT NULL,        -- wechat | zhihu | xiaohongshu | juejin | toutiao | csdn | ...（开放，按适配器扩展）
  status TEXT NOT NULL DEFAULT 'draft', -- draft | publishing | published | failed
  remote_url TEXT DEFAULT '',
  error TEXT DEFAULT '',
  published_at TEXT,
  UNIQUE(post_id, channel)
);
```

索引：`posts(board, status, sort)`、`posts(collection_id, sort)`、`posts(category_id)`、`posts(type)`、`collections(kind, board)`、`entitlements(user_key)`、`publications(post_id, channel)`。

---

## 5. 后台 CRUD（沿用 `--adm-*` 令牌与 shadcn-vue）

| 页面 | 操作 | 说明 |
|---|---|---|
| `/admin/categories` | **分类 CRUD** | 名称 / slug / 颜色 / 排序；删除时把文章 `category_id` 置空并提示 |
| `/admin/collections` | **合集 CRUD** | 标题 / slug / 封面 / 入口 / 免费或付费 / 价格 / 排序 / 状态；详情页可排章序 |
| `/admin/posts` | 文章 CRUD | 列表按 board / collection / category / type / status 过滤 + 新建 |
| `/admin/posts/:id` | 编辑 | 左：字段（含类型、分类、主合集、access、价格、试看）；右：article 写 Markdown（复用 wiki 编辑器）或 video/audio 填媒体 URL、时长、试看秒数；⌘S 保存 |
| `/admin/entitlements` | 手工开通 | `user_key` + 选合集/单篇 + 到期日；列表 + 撤销 |
| `/admin/posts/:id` → 一键发布面板 | 分发 | 勾选已启用的渠道（公众号 / 知乎 / 小红书 / 掘金 / 头条 / CSDN，可扩展）→ 预览各平台排版 → 发布 / 定时发布 → 回执与重试（读 `publications`） |

交互细节：
- 列表用 `<Table>` + 顶部 `Select` 过滤（board / collection / category / type / status），不做多级 Tab。
- 排序用现有 `move` 接口的上下按钮（与 modules 一致），不引拖拽库。
- 文章编辑器的「合集」「分类」用搜索选择器（`Command`），不用长下拉。

---

## 6. 前台页面（对齐参考站 Part → 章 → 小节）

| 路由 | 内容 |
|---|---|
| `/wiki` | 两栏：体系专题（前 6）+ **合集墙**（知光共创 / 流量操盘 / AI 干货；卡片显示封面、标题、N 章、免费/付费角标、阅读进度） |
| `/wiki/:collection` | 合集详情（参考站 Part 页）：简介 + 有序章节目录（每章显示 access、类型、时长）+「开始读 / 继续读」；付费合集显示价格与解锁按钮 |
| `/wiki/:collection/:post` | 阅读页（现有三栏 + 快捷键保留）：左合集目录 / 中正文（article）或播放器（video/audio）/ **右「本页目录」= 小节（mdOutline 抽 h1–h3）** / 顶部进度条 + 上一章/下一章 Pager；未解锁显示 preview + 解锁卡 |
| `/tech` | 技术分享专题：分类筛选 + 卡片流（可挂合集，也可独立成篇） |
| `/tech/:slug` | 技术文章阅读（同阅读页组件） |
| `/paid` | 全站付费内容门面：付费合集 + 付费单篇，按文章/视频/音频分组或筛选；价格、目录、试看、FAQ |
| `/paid/:slug` | 购买页 + 试看 + 解锁状态 |
| `/courses` | `/paid` 的 `kind='course'` 视图：课程列表 → 课程详情复用 `/wiki/:collection`（大纲 + 试看 + 付费墙），不建独立页面组件 |

旧路由 `/books/:slug/:chapterId` 保留 301 到新地址，收藏不失效。

---

## 7. API 变更

```
# 公开
GET  /api/collections?board=wiki|paid
GET  /api/collections/:slug               目录 + 每章 access/type
GET  /api/posts?board=tech&category=...&type=article|video|audio
GET  /api/posts/:slug                     免费全文/媒体；付费仅 preview（无 body、无 media_url）
GET  /api/categories

# 付费
POST /api/paid/unlock                     { postId | collectionId, payToken } → 写 entitlement + cookie
GET  /api/paid/:slug                      校验 entitlement 后返回全文 / 短时效签名媒体地址

# 后台（沿用 wiki_admin cookie）
CRUD /api/admin/categories
CRUD /api/admin/collections
CRUD /api/admin/posts
GET/POST/DELETE /api/admin/entitlements
POST /api/publish                         { postId, channels: ['wechat','zhihu','xiaohongshu','juejin','toutiao','csdn'], mode: 'preview'|'now'|'schedule' }
GET  /api/publish/status?postId=...       读 publications 回执
GET  /api/publish/channels                读已注册 ChannelAdapter 列表（动态，不写死）
```

**兼容**：`/api/wiki/tree`、`/api/wiki/books*` 保留一个版本周期，内部转调新表。

---

## 8. 实施顺序（每步都可上线）

| 阶段 | 内容 | 验收 |
|---|---|---|
| **P0** | 迁移脚本：books→collections（3 个）+ chapters→posts（122 章）；旧表只读保留 | `posts` 行数 = 122；39/11/50 章分别落到三个合集；旧页打开正文一致 |
| **P1** | **分类 + 合集 CRUD**（shadcn）；`/wiki` 合集墙 + `/wiki/:collection` 目录 | 后台能建/改/删「知光共创 / 流量操盘 / AI 干货」和分类，前台可见 |
| **P2** | 技术分享专题入口 `/tech` + 分类过滤 + 阅读页复用 | `board=tech` 的内容只在 `/tech` 出现；可挂分类/合集 |
| **P3** | 付费：`access/price/preview/preview_seconds` + 服务端截断 + `/paid` + 手工开通；video/audio 媒体源鉴权 | `/api/posts/:slug` 不含付费 body 与 media_url；开通后 `/api/paid/:slug` 出全文/签名地址 |
| **P4** | 旧路由 301 + 文档 + 搜索（⌘K 跨 board，搜标题摘要不泄付费正文） | 旧书签可用；搜索能命中付费标题但正文不可读 |
| **P5a** | 课程视图 `/courses`（`collections.kind='course'`）+ `ChannelAdapter` 框架 + `publications` 回执 + 公众号 API / 知乎 / 掘金 | 一篇免费文章勾选三平台后能发布并显示回执；付费文章只可发 preview 引流 |
| **P5b** | 补齐小红书 / 头条 / CSDN 适配器与改写模板；新增平台按同一接口插拔 | 六平台均可勾选发布、预览、重试，后台显示各平台回执 |

---

## 9. 已定的取舍（写下来防止反复）

- ❌ 不做三套 CRUD（articles / posts / courses）——一套 `posts` + `board`。
- ❌ 不建 `courses` 表——课程 = `collections.kind='course'` + 有序 `posts` 课时。
- ✅ 一键发布做成 `ChannelAdapter` 插件化，不锁死平台名单；首批六平台分两批上线（P5a 公众号 / 知乎 / 掘金，P5b 小红书 / 头条 / CSDN）。❌ 不发视频 / 音频，不直发付费正文。
- ❌ **不做 `sections` 表**——小节跟着 Markdown 标题走，自动抽 TOC。
- ❌ 不做多级分类，不做多对多合集——分类一层 + 主合集一个，封面/分类/标签补足交叉表达。
- ✅ 技术分享是划分出的一个专题，内容仍进 `posts`，允许挂合集，不强制。
- ✅ 知识付费 = `access='paid'` 的聚合视图，与文章/视频/音频正交。
- ✅ 合集必须有 `sort`，因为读者要按 Part→章 从头读到尾。
- ✅ 付费只锁 `body` 与 `media_url`，不锁元数据；SEO 能收录标题和摘要，这是转化入口。
- ✅ 迁移 copy 不 move，旧表保留 30 天。
- ✅ 分发状态记 `publications`，不把渠道字段塞进 `posts`；同一 post + channel 幂等。
- ⏳ 支付 SDK 本轮不接；先用个人收款码 + 后台手工开通 `entitlements`。
- ⏳ 登录态自动化按批次推进：P5a 知乎 / 掘金，P5b 小红书 / 头条 / CSDN；公众号 API 先行。

---

## 10. 一句话回答你的问题

1. **要加合集 CRUD 吗？** 要，同时加**分类 CRUD**。把 `books` 升成 `collections`、把 `operator-plan` 等第 7–17 本按 §1 映射归进「知光共创 / 流量操盘 / AI 干货」三个合集；前 6 本保持独立体系专题。分类回答"这是什么"，合集回答"这组为什么放一起"。
2. **参考站的合集/章节/小节合不合理？** 合理。映射到 `collections → posts → Markdown 标题（自动 TOC）` 三层即可，小节不建表；我们只缺"合集"这一层，以及章的类型（文章/视频/音频）。
3. **知识库 / 技术分享 / 知识付费放一起还是分开？** **放一起**：一张 `posts`，技术分享是划分出来的专题，知识付费是 `access='paid'` 的过滤视图；页面分 `/wiki` `/tech` `/paid` 三个入口。视频/音频与文章同为 `posts.type`，付费统一锁正文或媒体源，只出试看。
4. **课程也归总了吗？** 归总了。课程不是新表，是 `collections.kind='course'`（付费合集）+ 有序 `posts` 课时（图文 / 视频 / 音频），`/courses` 是 `/paid` 的过滤视图；价格、封面、试看、解锁全部复用合集机制。
5. **一键发布也有吗？** 有，挂在同一套 `posts` 上，做成插件化 `ChannelAdapter`，**不锁死平台**；首批覆盖公众号 / 知乎 / 小红书 / 掘金 / 头条 / CSDN（P5a 先公众号+知乎+掘金，P5b 补小红书+头条+CSDN），后续加平台不改模型；本期只发 `type='article'`，付费文章只发 preview 引流，分发回执记 `publications`。
