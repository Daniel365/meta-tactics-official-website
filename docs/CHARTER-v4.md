# 内容架构章程 v4 增补：三级结构（合集 → 系列 → 章）

> **本文是 `CHARTER.md`（v3）的增量补充，不是替代。**
> v3 已定的不动：一套 `collections + posts`、`board` 视图、`category` 与 `collection` 双维度、`type`/`access` 正交、课程 = `kind='course'` 的合集、一键发布走 `publications`。
> v4 只补 v3 没预料到的一层，并回答三个新问题。

---

## 0. 为什么需要 v4：实测撞出来的问题

v3 假设「合集」是单层：`collections` 下直接挂 `posts`。P3 前端做完、数据灌进去之后，实测暴露：

```
知光共创（collection_id=1，39 章）
├─ 01  开篇                      ← sop-199-1
├─ 02  开篇                      ← operator-plan-1   ❌ 同名
├─ 03  第一步：用灰豚数据筛出素人达人的邮箱
├─ 04  积累私域曝光的渠道
├─ 05  开篇                      ← private-domain-manual-1  ❌ 同名
├─ 06  自热打法
├─ 07  引流底层逻辑
└─ ...
```

7 个「开篇」堆在目录最前。根因不是样式，是**数据被拍平**：

| 原始专题（books 老表里的 17 本之一） | 章数 | 被塞进的合集 |
|---|---|---|
| 知光AI：共创199销转SOP | 8 | 知光共创 |
| 知光AI：共创操盘手落地执行计划书 | 11 | 知光共创 |
| 知光共创六：红书暴力引流大法 | 4 | 知光共创 |
| 知光共创六：最强私域爆粉巅峰训练营 | 2 | 知光共创 |
| 知光共创四：私域打粉实战手册 | 7 | 知光共创 |
| 知光共创三：小红书系列课程 | 2 | 知光共创 |
| 知光共创二：引流认知搭建及前期准备 | 5 | 知光共创 |

每本都有自己的 `chapter_no` 从 1 开始、`sort` 从 0 开始。合并时没有重编号，于是：

- 7 个 `chapter_no=1` 并列，目录顺序按 `sort, id` 排出来就是 7 个「开篇」挨着；
- 读者看到的是一坨 39 章的平铺列表，看不出「这是 7 本不同的书」。

**结论：`collections` 需要中间一层。** 你提的「从 7 之后有几个可以成为一个合集」是对的——但更准确的说法是：**现在这个「合集」太粗，应该叫系列；系列之上还需要一个真正的合集（卷）来装。**

---

## 1. 三级结构定版

### 1.1 层级

```
合集 collection（卷 / Part）          例：知光共创、流量操盘、AI 干货
  └─ 系列 series（本 / 专题 / 专题）   例：共创199销转SOP、操盘手计划书、红书暴力引流
      └─ 章 post（篇 / 课时）          例：开篇、第一步、SOP核心定位
          └─ 小节 section（md 标题）   不建表，mdOutline 抽 ## / ###
```

**只加一层 `series`，不引入第四层实体。**

- `collection` = 卖给谁的卷，一个付费单位（`entitlements.collection_id`）。
- `series` = 卷里的一本书 / 一个专题，**有独立编号、独立简介、独立封面**，是目录里的分组标题。
- `post` = 系列里的一章，`chapter_no` 只在**自己系列内**有意义。

### 1.2 为什么不是"合集套合集"

考虑过 `collections.parent_id` 自引用做无限嵌套。否决，理由：

1. **付费语义会打架**。`entitlements` 只有 `collection_id`；父子合集意味着"买父解锁子"，`effectiveAccess` 要递归，锁判断复杂度爆炸。
2. **目录渲染要递归**，P3 的 sticky TOC 和 SSR 得重写。
3. **业务上不需要三层以上**。你的实际形态最深就是「卷 → 书 → 章」，够了。

`series` 是**结构**，不参与付费，天然正交——付费仍是 `collection` 级 + `post` 级两档，和 v3 完全一致，`entitlements` 表**一个字都不用改**。

---

## 2. 数据库变更（v4 增量）

### 2.1 新表 `series`

```sql
CREATE TABLE IF NOT EXISTS series (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  slug          TEXT NOT NULL UNIQUE,
  collection_id INTEGER NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
  title         TEXT NOT NULL,              -- 「共创199销转SOP」
  subtitle      TEXT NOT NULL DEFAULT '',   -- 「从加微信到付款的六式连招」
  cover         TEXT NOT NULL DEFAULT '',
  sort          INTEGER NOT NULL DEFAULT 0, -- 系列在合集内的顺序
  status        TEXT NOT NULL DEFAULT 'published',  -- draft|published|hidden
  created_at    TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at    TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_series_collection ON series(collection_id, sort);
```

### 2.2 `posts` 加一列

```sql
ALTER TABLE posts ADD COLUMN series_id INTEGER REFERENCES series(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_posts_series ON posts(series_id, sort);
```

**兼容规则**：`series_id IS NULL` 的 post 直接挂在合集根下（v3 行为不变）。所以这条迁移是**纯增量、不破坏**，现有 122 篇一条不动也能跑。

### 2.3 数据回填（把 7 个「开篇」拆回去）

按 slug 前缀拆回 7 个系列，并重编号 `chapter_no`：

```sql
-- ① 建系列
INSERT INTO series (slug, collection_id, title, sort) VALUES
  ('sop-199',            1, '共创199销转SOP',            1),
  ('operator-plan',      1, '共创操盘手落地执行计划书',   2),
  ('traffic-basics',     1, '引流认知搭建及前期准备',     3),
  ('redbook-series',     1, '小红书系列课程',            4),
  ('private-domain-manual', 1, '私域打粉实战手册',       5),
  ('private-domain-camp',   1, '私域爆粉巅峰训练营',     6),
  ('redbook-traffic',    1, '红书暴力引流大法',          7);

-- ② 挂章节：按 slug 前缀匹配系列
UPDATE posts SET series_id = (SELECT id FROM series WHERE series.slug = 'sop-199')
  WHERE collection_id = 1 AND slug LIKE 'sop-199-%';
-- ... 其余 6 条同理

-- ③ 重编号：每个系列内 chapter_no 从 1 连续
WITH r AS (
  SELECT id, ROW_NUMBER() OVER (PARTITION BY series_id ORDER BY sort, id) AS n
  FROM posts WHERE series_id IS NOT NULL
)
UPDATE posts SET chapter_no = (SELECT n FROM r WHERE r.id = posts.id)
  WHERE id IN (SELECT id FROM r);
```

执行后目录变成：

```
知光共创 ¥199
├─ 01 共创199销转SOP           8 章
│    └─ 开篇 / SOP核心定位 / 第一式：破冰…
├─ 02 共创操盘手落地执行计划书   11 章
│    └─ 开篇 / 一：打稳地基…
└─ 03 引流认知搭建及前期准备    5 章
```

7 个「开篇」各自归位，不再打架。

---

## 3. 分类（category）怎么用，和系列什么关系

v3 已有 `categories`（6 个）和 `posts.category_id`。三者是**三个正交维度**，不是互相替代：

| 维度 | 表 | 回答 | 数量 | 谁看 |
|---|---|---|---|---|
| **入口** | `posts.board` | 从哪个门面进 | 3（wiki / tech / paid） | 导航 |
| **分类** | `categories` | 讲的是什么 | 6（AI / 流量 / 跨境 / 方法论 / 自媒体 / 技术分享） | 筛选、SEO、标签 |
| **结构** | `collections` + `series` | 内容怎么组织 | 3 卷 / 7 系列 | 目录、阅读顺序 |

举例，同一篇 post：

```yaml
title: 开篇
board: wiki              # 从知识库进
category_id: 3           # 流量
collection_id: 1         # 知光共创
series_id: 1             # 共创199销转SOP
chapter_no: 1            # 本系列第 1 章
access: paid             # 靠合集付费
```

**分类不需要 CRUD 增强，v3 已定。** 唯一要做的是把 `category_id` 补上——现在 122 篇里 117 篇有值、5 篇空，且 `tech-share`（id=1）**一篇都没挂**。技术分享入口要真有内容，得先给 `board='tech'` 的篇目打上 `category_id=1`。

**系列要 CRUD**：后台加一个「系列管理」页（增删改排序 + 拖拽排序），挂在合集详情里。

---

## 4. 三个入口的最终形态

v3 的结论不变，v4 只是把「合集详情」页面从两层变三层：

| 入口 | 路由 | 列表形态 | 详情形态 |
|---|---|---|---|
| **知识库** | `/wiki` | 合集墙（3 张卡） | 合集 → **系列分组** → 章 |
| **技术分享** | `/tech` | 按 `category='技术分享'` 的篇目流 | 单篇（可挂合集，也可独立） |
| **知识付费** | `/paid` | 付费合集 + 付费单篇聚合 | 合集（三层）或单篇 |

**`/tech` 现在是空的**——`tech-share` 分类 0 篇。要么给它喂内容，要么暂时把导航隐藏，别让用户点进去看到空白页。

---

## 5. 付费口径（不变，只补一句）

v3 的 `effective_access` 完全适用，v4 只是明确**系列不参与付费判断**：

```
effective_access(post) = paid
  if post.access == 'paid' OR post.price > 0
  OR post.collection.access == 'paid'      ← 只看合集，不看系列
  else free
```

- 买「知光共创」= 解锁 3 个卷里所有付费内容，跨系列一起解。
- 想单卖一个系列（比如只卖「共创199销转SOP」）→ 把那 8 篇单独设 `access='paid'` 且**不设 `collection_id`**，或后续加 `series.price`（本期不做，YAGNI）。

**当前付费仍是手工开通**：管理员后台发 `user_key` → 买家在 `/paid/mine` 输码换签名 cookie。**没有在线支付**。要接微信/支付宝是另一期的事，不在 v4。

---

## 6. 实施顺序

| 阶段 | 内容 | 可上线？ | 状态 |
|---|---|---|---|
| **P1** ✅ | 建 `collections` + `posts`，灌 3 合集 100 篇 | 是 | 已完成 |
| **P2** ✅ | `/api/paid/*` 三接口 + 付费锁（试看截断、正文不外泄） | 是 | 已完成 |
| **P3** ✅ | `/paid/[slug]` 阅读页 + `/paid/mine` + `/courses/*` 别名 | 是 | 已完成 |
| **P4** ⬜ | 建 `series` 表 + 回填 7 系列 + 重编号 | 是（纯增量） | **待做** |
| **P5** ⬜ | 阅读页目录改三级分组（系列折叠） | 是 | 待做 |
| **P6** ⬜ | 后台「系列管理」CRUD | 是 | 待做 |
| **P7** ⬜ | `/tech` 补内容 + 导航显隐 | 是 | 待做 |

**P4 是零风险增量**：`series_id` 默认 NULL，不填就是旧行为。可以先上表结构、回填一个系列验证，再批量。

---

## 7. 一句话回答你这次的问题

1. **要不要给合集加 CRUD、给分类加 CRUD？**
   要，v3 已经定了（`collections` / `categories` 双 CRUD）。v4 再加一个 **`series` CRUD**——因为「合集」这个粒度太粗，7 个专题塞一个合集才导致 7 个「开篇」。

2. **知识库 / 技术分享 / 知识付费放一起还是分开？**
   放一起，一套 `posts`，用 `board` 分入口。技术分享 = `board='tech'` 的一个专题，不是第三套内容。付费 = `access` 属性，不是独立实体。

3. **那到底要不要三级？**
   要。**合集（卷）→ 系列（书）→ 章（篇）**。`series` 不参与付费，所以付费机制不用改一个字，只改目录怎么渲染。
