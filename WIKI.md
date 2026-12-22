# 知识库与后台：Markdown 文件 → SQLite → 沉浸式阅读

## 结构

```
data/seed/books.json       目录：专题 slug / 标题 / 副标题 / 章节文件名列表
data/seed/<slug>/*.md      正文：一章一个 md 文件，第一个 # 标题 = 章节标题
        │  首次启动 / 换版时导入
        ▼
.data/wiki.db              SQLite，唯一数据源（.gitignore 忽略）
        │
        ├── server/api/wiki/*        前台只读
        └── server/api/admin/*       后台读写（Cookie 鉴权）
```

页面不 import 任何 JSON。书架先取 `/api/wiki/tree`（专题 + 章节标题 + 阅读时长），阅读页按当前章拉一次正文；首屏不背大 JSON。

> **旧书库已废弃**：原来的 11 本飞书导出（235 章）全部清掉，换成 6 个手写专题 + 11 个知光共创专题（飞书原文 / PDF 按原文标题层级重新编排，见下文「章节编排」）。
> 换版由 `server/utils/db.ts` 的 `SEED_VERSION` 控制：改这个字符串 → 下次启动按种子重建章节（只动 `data/seed/books.json` 里列出的专题，不碰名片和首页入口，也不碰后台手改过的专题）。

## 启动

```bash
npm run dev                                 # http://localhost:3187
ADMIN_TOKEN=换成你的口令 npm run build
PORT=3187 npm start
```

- 后台：`/admin`
- 口令取环境变量 **`ADMIN_TOKEN`**，未设置默认 `dev-token`，**上线前务必改掉**。
- 端口固定在 `nuxt.config.ts` 的 `devServer.port = 3187`（3000 被其它项目占用）。
- 首次启动自动建表并从 `data/books.json` 导入；导入后可弃用该文件。

## 种子格式

```jsonc
// data/seed/books.json
{
  "books": [
    { "slug": "cross-border", "title": "跨境从 0 到 1",
      "subtitle": "……", "chapters": ["01-platforms.md", "02-selection.md"] }
  ]
}
```

新增一个专题 = 建一个目录 + 往 `books.json` 里加一条。章节标题从 md 第一个 `# ` 行取，`SEED_VERSION` 改一下重启即可生效。

当前 17 本：

| slug | 标题 | 章数 | 来源 |
|---|---|---|---|
| `start-here` | 开始之前 | 4 | 手写 |
| `cross-border` | 跨境从 0 到 1 | 4 | 手写 |
| `content-engine` | 内容引擎 | 4 | 手写 |
| `traffic` | 流量获取 | 4 | 手写 |
| `ai-workflow` | AI 工作流 | 3 | 手写 |
| `build` | 产品化 | 3 | 手写 |
| `sop-199` | 知光AI：共创199销转SOP | 8 | 飞书 |
| `operator-plan` | 知光AI：共创操盘手落地执行计划书 | 11 | 飞书 |
| `redbook-traffic` | 知光共创六：红书暴力引流大法 | 4 | PDF |
| `private-domain-camp` | 知光共创六：最强私域爆粉巅峰训练营 | 2 | 飞书 |
| `private-domain-manual` | 知光共创四：私域打粉实战手册 | 7 | 飞书 |
| `redbook-series` | 知光共创三：小红书系列课程 | 2 | 飞书 |
| `push-logic` | 各平台的底层推流逻辑 | 6 | 飞书（纯文本） |
| `traffic-basics` | 知光共创二：引流认知搭建及前期准备 | 5 | 飞书 |
| `entry-primer` | 知光互动与流量圈入门一本通 | 5 | 飞书 |
| `ai-bushaoxin-guide` | AI不烧心指南（新手） | 26 | caidog 专栏 |
| `fde-case100` | Datawhale FDE案例100 | 24 | PDF 访谈 |

### 章节编排（`scraper/rebuild-seed.mjs`）

知光那几本不是手写的，切章规则统一放在 `scraper/rebuild-seed.mjs`，按原文层级重建，**不要手改 seed**：

- **章 = 原文的 h1**；h2 / h3 留在正文里当小节（右侧「本文大纲」会显示 h1–h3）；h4 及以下降成正文加粗行，不再单独成章。
- 没有 h1 的文档（`private-domain-manual` 的 h1 只是页脚水印）退到 h2；一个标题都没有的（`push-logic` 是纯文本）退到「1.1 / 1.2」这种编号行。
- 每页重复的飞书页脚水印（知光共创-相伴十年 / 更多玩法添加 / 微信号 / 做AI赛道的领军者）丢掉；只有标题、没有正文的节不生成章节；文档开头、首个标题之前的正文单独成「开篇」（不到 150 字就并进下一章）。
- callout / quote_container 与紧随的 text 是同一段文本，只留一份；飞书表格用 `table_cell`（行优先）还原成 Markdown 表格。
- `redbook-traffic` 来自 PDF 逐页转写，页与页是滑动窗口（有重叠、也有交错），先按最长公共子串把各页钉回一条连续全文，再按课件的 4 个环节切章。
- 手写的 6 本在脚本的 `HANDWRITTEN` 里，重建时原样跳过。

改完跑 `node scraper/rebuild-seed.mjs --check` 看新旧结构对比，确认后去掉 `--check` 落盘，再把 `SEED_VERSION` 加一版重启。

## 正文统一用 Markdown

一章 = 一条 Markdown 文本（`chapters.md`）。旧的飞书 block 在迁移时一次性拍平成 Markdown（`server/utils/markdown.ts` 的 `blocksToMd`），之后只认 md：

- 编辑器写 Markdown，实时预览；
- 前台由 `marked` 渲染成 HTML，并给 h1–h3 挂 id；
- 右侧「本文大纲」从 md 的 h1–h3 自动抽取（`mdOutline`），点一条跳一段。

### 前台两页（沉浸式）

| 路由 | 页面 | 要点 |
|---|---|---|
| `/wiki` | 书架 | 大号衬线标题 + 专题列表（编号描边数字 / 副标题 / 章节目录 / 阅读时长）；⌘K 搜索章节；localStorage 记录「继续读」 |
| `/books/:slug/:chapterId` | 阅读页 | 一次只显示一章：左专题目录 / 中正文（衬线、36em 行宽、1.95 行高）/ 右本文大纲 / 顶部进度条 |

阅读页快捷键：`←` `→` 翻章，`F` 专注模式（收起两侧），`/` 打开目录抽屉，`Esc` 退出。

这两页与首页一样**不挂站点导航和页脚**（`app/app.vue` 的 `immersive` 判断），读的时候屏幕上只有内容。

## 首页

`app/pages/index.vue` 只渲染三块：

1. 身份（头像带旋转虚线环 + 中文名 + 城市 / 英文名 / 编号胶囊身份标签 / 主张 / 打字机轮播）；
2. 名片（BUSINESS CARD 顶标 + 编号 / **标语轮播**（每 4.2 秒竖向翻页 + 进度点）/ 微信、小红书、抖音可一键复制 / 二维码带朱红对焦角 + 扫光动效）；
3. 底部入口卡片，状态由后台控制：上线 / 筹备中 / 隐藏。**筹备中的入口点击不跳转，弹 toast 提示。**

### 标语（名片轮播）备选

已上线的 4 句（后台「身份 → 标语轮播」可增删）：

1. 有趣的人，有料的交流
2. 靠谱的合作，长期的生意
3. 先做人，再做事，最后做品牌
4. 把过程公开，结果自然会来

还可以用：

| 方向 | 句子 |
|---|---|
| 信任 | 说得少，做得实；交了货才算数 |
| 同行 | 同路人，才走得远 |
| 内容 | 讲人话，讲真话，讲能落地的话 |
| 生意 | 不赚快钱，赚能重复的钱 |
| 身份 | 一个把技术、流量、生意连起来的人 |
| 邀请 | 有事找我，没事也来坐坐 |

### 亮色 / 暗色两套主题

首页支持两套主题，**由访客自己在首页顶栏切换**（`.card-top__theme`，紧挨「后台」pill 左边）。前台读 `<html data-theme>` 和 `<main data-theme>`：

| 主题 | 背景 | 实现 |
|---|---|---|
| `dark` 墨黑 | `#090B0E` | `GalaxyField.vue`：three.js 星河，GPU 单 draw call 画一万多颗星沙 |
| `light` 纸白 | `#F4F1EA` | `SunField.vue`：CSS 日食辉环（呼吸 + 旋转细弧）+ canvas 暖色微尘视差 |

**驱动方式**：`site_theme` cookie（`useCookie`，一年，`sameSite=lax`），SSR 首屏就按 cookie 直出，不闪。
cookie 不存在时默认取 `profile.theme`（后台「访客默认主题」），只作首次访问的初始值——之后每个人各记各的，互不影响。
后台**不再管首页主题**：`app/layouts/admin.vue` 里只剩后台自己的 `adm_theme` 分段控件（Moon/Sun），那是后台皮肤，与首页无关。
`profile.theme` 字段和 `PUT /api/admin/theme` 接口保留，只用来改默认值。

所有颜色只走 `--card-*` 变量（见 `app/assets/css/home.css` 顶部），切主题 = 换一组变量，结构完全不动。

内容全来自 `settings.profile`，`/admin/profile` 维护。数字块留空则整块不显示。

### profile 字段

| 字段 | 说明 |
|---|---|
| `logo` / `label` | 顶栏 Logo 和标签 |
| `nameEn` / `nameCjk` | 英文名（大字）/ 中文名 |
| `location` | 城市，显示在头像旁 |
| `avatar` | 头像图片地址（站内路径或 https 外链） |
| `roles` | 身份标签 `[{key, label}]`，首页用 × 串联 |
| `typing` | 打字机轮播词 |
| `tagline` | 一句话主张，换行 = 两行 |
| `slogans` | 名片上的标语轮播（数组，建议 3–6 句） |
| `theme` | `dark` / `light`，首页主题 |
| `stats` | 可选数字块，留空 = 首页不显示 |
| `contact.wechat` / `wechatNote` | 微信号 + 旁边提示 |
| `contact.qr` | 微信二维码图片地址（首页名片底部 108px 方块） |
| `contact.email` | 邮箱 |
| `contact.socials` | 社交账号 `[{key, label, value}]`，首页显示为可复制行 |
| `contact.extra` | 其他链接（纯文本行） |

图片文件放 `public/img/`，填 `/img/avatar.jpg` 这种站内路径即可。

### 粒子特效

`app/components/GalaxyField.vue`（three.js）——星河粒子 + 针芒亮星 + 核心辉光，开场从核心绽开，鼠标轻微视差，`prefers-reduced-motion` 下只渲染静态帧。`?stars=still` 直接出成品帧（截图/OG 用）。

`app/components/SignalOrbit.vue`（three.js，WebGL）——热点榜下方的「信号星轨」：每条热点是一颗沿轨道绕信号核公转的星球，大小 / 转速按 `signal_count` 加权。悬停左侧榜单会点亮对应星球 + 脉冲环；悬停星球会反向高亮榜单行；点星球等同于点榜单，打开同一个详情弹窗。主题色实时读 `--card-accent / --card-ink`（墨黑 additive、纸白 normal），`prefers-reduced-motion` 只渲染静态帧，离开视口 / 标签页隐藏时暂停，WebGL 不可用退回 CSS 轨道。

## 后台（shadcn-vue 重做）

后台用 shadcn-vue（reka-ui）重建，暗色「Control Room」为主，**可切纸白亮色**，品牌朱红 `#FF4D2E`：

**后台两套主题**：`[data-admin]` 是墨黑默认值，`[data-admin][data-adm-theme='light']` 覆盖成纸白。
所有颜色走 `--adm-*` 令牌（`--adm-ink / --adm-ink-dim3 / --adm-surface / --adm-line5 / --adm-accent / --adm-topbar-bg …`），同时覆盖 shadcn 语义色（`--background / --card / --primary / --border …`）。
**新写后台样式不要再写死 hex**，写 `var(--adm-x, <暗色回退值>)`。
主题选择存 `adm_theme` cookie（SSR 直接出对的主题，不闪），顶栏 Moon/Sun 分段切换；与首页主题（`profile.theme`）互相独立。

| 页面 | 说明 |
|---|---|
| `/admin` | 登录（居中卡片 + 网格背景 + 品牌 mark） |
| `/admin/profile` | 三 Tab：身份 / 名片 / 数字 + 右侧实时预览卡 |
| `/admin/modules` | 表格 + 行内开关（上线/筹备/隐藏）+ 上移下移 + 编辑弹窗 + 删除确认 |
| `/admin/wiki` | 统计条 + 专题表格 + 发布开关 + 新建/编辑弹窗 |
| `/admin/wiki/[id]` | 左侧章节列表 + 右侧 Markdown 编辑器（写/分屏/预览）+ ⌘S 保存 |

**关键组件约定：**

- 组件统一在 `app/components/ui/<name>/`，自动导入为 `<UIButton>` 等。
- 各目录 `index.ts` 是 barrel 导出，页面用显式导入：`import { Button } from '@/components/ui/button'`。
- `app/layouts/admin.vue` 是后台布局：固定侧栏 + 顶栏 + Toaster。
- 后台 reset 写在 `tailwind.css` 的 `[data-admin]` 作用域里，不污染前台。
- shadcn 组件里 `defineProps<ImportedType>()` 会让 Vite 类型解析报 `No fs option provided`，已全部改成运行时声明。
- 这个 registry 版本的组件依赖自定义变体（`data-horizontal:`、`group-data-[variant=…]`、`data-checked:`），在当前 Tailwind 配置下没注册 → 已给 tabs / switch / dialog 补了 `data-state` 作用域 CSS，别再改回纯工具类。
- `vue-sonner` 的样式表必须显式注册（`nuxt.config.ts` 里 `modules: ['vue-sonner/nuxt']`），否则 toast 只有裸文本。
- `app/app.vue` 里 `<NuxtPage>` 必须包在 `<NuxtLayout>` 里，页面 `definePageMeta({ layout })` 才生效。
- 未开放的首页入口渲染成 `<button>` 而不是 `NuxtLink`：路由跳转不认 `preventDefault`。

## 首页「最近在发生什么」（AIHOT + 深研）

**首页只放中文内容。** HN / GitHub / Reddit 的英文条目不渲染（一堆英文对访客没意义），只留在后台当深研素材。

主角是 **AIHOT**（https://aihot.news，中文 AI 资讯，匿名只读）：

- 接口：`/api/v1/items?window=7d&mode=selected`（JSON）+ `/api/v1/hot-topics`（多源热点榜）。
- **必须带 `Accept-Encoding`**，否则 406 `compression_required`；Node 的 `fetch` 默认带 gzip，`curl` 要加 `--compressed`。
- User-Agent 用 `aihot-api/2.0.0`；429 按 `Retry-After` 退避（代码里最多重试 2 次）。
- 配额：同一 IP 每分钟约 60 次、**每小时 150 次**。所以只做「启动补一次（4 小时 TTL）+ 后台手动刷新」，**不在首屏现抓**。
- 授权：个人非商业免费；对外商业产品 / 批量再分发要书面授权（见 aihot.news/terms）。

版面：

1. **热点榜**（左）——玻璃榜单：热度条（按 `signal_count / 最大值` 算宽度）+ 大排名（前三朱红实心，其余描边）+ 「几个来源 / 几条信号」；下方接 `SignalOrbit` 信号星轨。
2. **精选**（右）——Bento 玻璃卡：第 1 张「首推」大卡拉通两列，其余双列（总数为偶数时最后一张自动拉通）；鼠标跟随高光 + 3D 倾角（触屏 / reduced-motion 关闭）。
3. **跨平台深研**（下方）——last30days-skill 的焦点，**只显示标题含中文的**（`digestZh`），全英文就整块不出现。

数据流：

```
AIHOT /api/v1/items + /api/v1/hot-topics ─→ fetchAihot() → settings.aihot_snapshot ─→ GET /api/aihot ─→ 首页
last30days-skill (Python) ────────────────→ shapeDigest() → settings.trends_digest  ─→ GET /api/trends ─→ 首页（仅中文）
```

- AIHOT 代码：`server/utils/aihot.ts`；启动任务 `server/plugins/aihot-sync.ts`（6 秒后跑，4 小时内不重复）。
- last30days 引擎在 `.tools/last30days-skill/skills/last30days/scripts/last30days.py`（`LAST30DAYS_SKILL` 可覆盖）；本机必须 `SSL_CERT_FILE=/etc/ssl/cert.pem`，桥接里已默认注入。
- 无 API key 时 last30days 只有 HN 可用，所以它的产出常是英文 —— 这正是首页只留中文的原因。
- `GET /api/trends` 已改成**纯读缓存**，不再现抓（原来会卡首屏 9–18 秒）。

## 玻璃令牌

首页所有玻璃面（名片 / 入口条 / 角色胶囊 / 深研卡）共用 `home.css` 顶部四个变量，两套主题各一份：

| 变量 | 暗色 | 亮色 | 用途 |
|---|---|---|---|
| `--glass-fill` | `rgba(22,27,35,.42)` | `rgba(255,255,255,.46)` | 常规玻璃底 |
| `--glass-fill-strong` | `rgba(18,23,31,.62)` | `rgba(255,253,249,.62)` | 内容卡（深研焦点） |
| `--glass-edge` | `rgba(255,255,255,.10)` | `rgba(255,255,255,.72)` | 1px 高光描边 |
| `--glass-hi` | `rgba(255,255,255,.22)` | `rgba(255,255,255,.95)` | 顶部内高光 |
| `--glass-bloom` | `rgba(255,77,46,.10)` | `rgba(255,150,100,.16)` | 玻璃背后的暖色雾 |

玻璃要有东西可折射才像玻璃：`.card-stage__glass-orb--a/--b` 和 `.brief__list::before` 负责在卡片背后铺很淡的暖色渐变。

## API

公开：

```
GET  /api/profile
GET  /api/modules
GET  /api/wiki/tree                          书架数据：专题 + 章节标题 + 阅读时长
GET  /api/wiki/books
GET  /api/wiki/books/:slug                   目录（不含正文）
GET  /api/wiki/books/:slug/:chapterId        单章：md / html / outline + 上/下一章
GET  /api/trends                             深研简报（只读缓存，不再现抓）
GET  /api/aihot                              首页内容源：hot（热点榜）+ items（精选）+ fetched_at + errors
```

后台（`wiki_admin` Cookie 鉴权，`POST /api/admin/login {token}` 换取）：

```
POST   /api/admin/login                { token }
POST   /api/admin/logout
GET    /api/admin/session
GET    /api/admin/profile
PUT    /api/admin/profile
PUT    /api/admin/theme                { theme: 'dark' | 'light' }

# 首页入口：标准 CRUD
GET    /api/admin/modules
POST   /api/admin/modules              { key?, title, subtitle?, href?, status? }
GET    /api/admin/modules/:id
PATCH  /api/admin/modules/:id          { key?, title?, subtitle?, href?, status? }
DELETE /api/admin/modules/:id
POST   /api/admin/modules/:id/move     { dir: 'up' | 'down' }
PUT    /api/admin/modules/reorder      { order: [id...] }

# 专题
GET    /api/admin/books
POST   /api/admin/books                { slug, title, subtitle?, firstChapter? }
GET    /api/admin/books/:id
PUT    /api/admin/books/:id            { slug?, title?, subtitle?, published? }
DELETE /api/admin/books/:id

# 章节（Markdown）
POST   /api/admin/books/:id/chapters   { title, md? }
GET    /api/admin/books/:id/chapters/:cid
PUT    /api/admin/books/:id/chapters/:cid   { title?, md? }
DELETE /api/admin/books/:id/chapters/:cid
PUT    /api/admin/books/:id/reorder    { order: [chapterId...] }

POST   /api/admin/import               书库为空时从 data/books.json 重新导入

# 首页雷达 / 深研
GET    /api/admin/trends                      全部条目（含 hidden）+ meta + installed（引擎是否装了）
POST   /api/admin/trends/refresh              { query } 直采 HN/GitHub/Reddit 写库
PATCH  /api/admin/trends/:id                  { hidden } 单条隐藏/放回
POST   /api/admin/trends/last30days           { topic } 跑 skill 引擎，写 digest + trends(L30)，返回 items/digest
GET    /api/admin/aihot                       当前 AIHOT 快照 + 是否装了 Skill
POST   /api/admin/aihot/refresh               { window: 24h|7d, mode: selected|all } 刷新首页内容源
```

## 已验证

- `nuxi build` 通过；
- 迁移：旧库 `chapters.blocks` → `md`，`modules.summary` → `subtitle`，可重复执行；
- 生产服务实测：
  - `/api/wiki/tree` 17 本 / 257 章（新 6 本 + 旧 11 本），`/api/modules` 4 条含 `subtitle`；
  - `/api/wiki/books/sop-199/2` 返回 `md` / `outline` / `html`，h1–h3 带 `id`；
  - 模块 CRUD：create → patch → move → reorder → delete 全通；
  - 专题 / 章节：建专题 → 建章 → PUT md → 前台读回（含 outline）→ 删除 全通；
- 浏览器实测：首页星河 / 纸白日食两套主题、书架页、阅读页三栏、后台顶栏主题切换、后台编辑器；
- 种子换版：`SEED_VERSION` 比对（老库里存的是 JSON 字符串也认），走 `importBooks({ replaceChapters: true })`：种子里的专题**保留 books 行、按种子重建章节**（章节编排整体不对时必须能覆盖旧章节，所以会删旧章节行）；后台手改过的专题（有章节 `updated_at > created_at`）整本跳过；种子之外的专题（含后台新建的）一律不碰。
- last30days 深研：`POST /api/admin/trends/last30days {topic:"AI agent"}` 实测返回 6 个 cluster，`source_status = {hackernews: ok, reddit: unreachable, grounding: unreachable, jobs: unreachable}`；首页 `/` SSR 输出含 `.brief__card` × 6。

## 已知限制

- 单口令鉴权（非多用户）。多人协作前换账号 + 角色。
- 图片目前填外链。飞书图片地址会过期，长期保存需下载到 `public/` 再填站内路径。
- `node:sqlite` 在 Node 24 下仍打印 ExperimentalWarning，不影响运行。
- 新模块 `key` 未填时按标题生成；中文标题会原样作为 key，建议后台填一个英文 key（用于路由 / 引用）。
- Reddit 直采与 last30days 的 reddit 源都是 403（网络层拦截），要恢复需代理或 cookie；目前状态如实显示为 `unreachable`。
- 标语轮播（名片顶部）在后台「身份」Tab 可编辑：逐句输入、上移/下移/删除、最多 12 句、10 句灵感预设。
