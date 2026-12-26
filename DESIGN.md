# Daniel · 个人品牌站 + Wiki 知识库 · 设计与落地方案（v2）

> 2026-12-21 ｜ 承接 `SITE-PLAN.md`，本文件是**定稿版**：只保留结论，旧稿中与本文件冲突处以本文件为准。
> Figma 设计稿：https://www.figma.com/design/LZXSWfS8eKx1wQFjLcnC4Z
> 技术基线：现有 Nuxt 4 工程（`app/` + `server/`），不换框架。

---

## 0. TL;DR

| 问题 | 答案 |
|---|---|
| 首页怎么"酷炫又留人"？ | 一张 **Identity Atelier** 首屏（已出图）+ 7 屏滚动叙事，每屏一个记忆点 |
| 技术分享发哪？ | Markdown 写一次 → 后台勾选平台 → 公众号 API + 知乎/掘金 Playwright 自动分发 |
| 产品和知识付费放哪？ | `/products` 卡片墙（在营/内测/预告）+ `/courses` 三级付费墙（单课/专栏/会员） |
| 现在能直接用的是什么？ | Figma 里 **DARK / LIGHT 两版首屏 + 整页首页（9 个 Section）** 已可编辑，不是截图 |
| 还没做完的是什么？ | 内页（文章/后台/产品/课程/Wiki）设计稿——Figma MCP 在 Starter 套餐触发了调用上限，方案已写死在本文件第 6 节 |

---

## 1. 定位：不是博客，是「一个人的操作系统」

一句话：

> **我是 Daniel，一个把技术、流量、商业闭环跑通的人。这里记录我的实战、产品与江湖经验——看完能少走弯路，跟着做能拿到结果。**

参考站拆解（实测访问 2026-12-21）：

| 站点 | 它强在哪 | 它弱在哪（别学） | 本站怎么用 |
|---|---|---|---|
| mars-coder.cn（火星编程导航） | 「学技术 → 接订单 → 赚收益」一条明线，收益/案例做社会证明 | 信息密度高，主角是"资源" | 借用它的**路径叙事**：把首页第 3 屏做成"我在做的事"三栏，明确"看完能拿走什么" |
| ai.codefather.cn（鱼皮 AI 导航） | 栏目化 + 卡片墙 + 搜索，SEO 友好；导师人设（"站长：程序员鱼皮"）贯穿全站 | 主角是"工具/提示词"，人是配角 | 借用它的**栏目化沉淀**（Wiki 专题），但首页把"人"放到最大 |

结论：**借结构，不借灵魂。** 两站的主角都是内容，本站的主角必须是你。

---

## 2. 站点地图（最终版）

```
/                      首页：Identity Atelier 首屏 + 7 屏滚动叙事
/about                 关于我：照片、故事线、能力矩阵、时间线、社会证明
/blog                  技术分享：分类 / 标签 / 搜索 / 阅读时长
/blog/[slug]           文章详情：TOC + 阅读进度 + 多端发布状态 + 上一篇/下一篇
/wiki                  Wiki 知识库：专题树（承接现有 11 本 / 235 章 books.json）
/wiki/[topic]/[slug]   章节正文：左目录 + 右正文 + 收藏
/products              产品孵化：在营 / 内测 / 预告 三态卡片墙
/products/[slug]       产品详情：痛点 → 方案 → 截图 → 数据 → 评价 → 预约
/courses               知识付费：跨境电商 / 自媒体 / 流量 三大主题
/courses/[slug]        课程详情：大纲 + 试看 + 付费墙
/membership            会员权益：全站课程 + 社群 + 答疑
/admin                 后台（鉴权）：内容 / 多端发布 / 产品 / 课程 / 会员 / 数据看板
```

导航只放 5 个：**首页 · 技术分享 · 知识库 · 产品 · 课程**；"关于我 / 会员 / 联系"收进首页 CTA 和页脚。

---

## 3. 首页设计：Identity Atelier（已出图）

### 3.1 核心概念

把「我」做成一台**可被拆解的精密仪器**——你不是在看一篇自我介绍，而是在看一台被点亮的机器，每个部件都是一个身份：

| 仪器上的部件 | 对应身份 | 说明文案 |
|---|---|---|
| 01 / ENGINEER | 全栈工程师 | 代码是底座。从全栈工程到 AI 工程化，每个技术决定讲清楚为什么 |
| 02 / FOUNDER | 跨境创业者 | 选品、独立站、物流、合规，跑通过一遍 |
| 03 / CREATOR | 自媒体玩家 | 选题、分发、涨粉、变现，都有 SOP |
| 04 / GROWTH | 流量操盘手 | 投放、私域、转化漏斗，看数据说话 |
| 核心 CORE（信号朱红） | 本人 | 把技术、流量与商业闭环跑通，再把过程公开给你看 |

为什么是"仪器"而不是"粒子星空"：参考站的 wow 是一次性的；**仪器可以被拖动、分层、透视**，用户的每一次交互都在加深"这个人很精密、很可靠"的印象——酷炫之外，它在讲可信度。

### 3.2 视觉规格

| 项目 | DARK（门面） | LIGHT（阅读层） |
|---|---|---|
| 底色 | `#090B0E` 阳极氧化黑 | `#F4F2ED` 纸白 |
| 卡片/表面 | `#0F1319` / `#151B23` | `#FFFFFF` / `#ECE9E2` |
| 正文 / 次要 | `#EBF0F5` / `#8E99A8` | `#14171C` / `#5A616B` |
| 发丝线 | `#232A35` | `#D9D5CB` |
| 强调色 | `#FF4D2E` 信号朱红（**只用于核心、主 CTA、导航高亮**） | `#E03E1F` |
| 暖色点缀 | `#FFB347` 琥珀（旋转轨道、次级数据） | `#BF731A` |
| 英文字体 | Space Grotesk Bold（DANIEL 104px / 字距 -6px） | 同左 |
| 中文 | Noto Sans SC（丹尼尔 52px Bold；正文 15–19px Regular，行高 1.7–1.8） | 同左 |
| 标签/遥测 | JetBrains Mono（11px / 字距 +1.6px） | 同左 |
| 布局 | 1440×900 cinema 舞台，64px 安全边距，80px 网格底纹 | 同左 |

> 已做成 Figma 变量集合 `Brand · Dark` / `Brand · Light` 与 12 个文字样式，所有节点都绑定变量，换色只需改变量。
> 注：Starter 套餐每个变量集合只允许 1 个 mode，所以做成两个集合；升级后可合并成一个集合双模式。

### 3.3 首屏层级（从上到下，0–3 秒读完）

```
[PJ.] PENG JIAN / IDENTITY ATELIER          首页 技术分享 知识库 产品 课程   联系我↗  001/002
──────────────────────────────────────────────────────────────────────────────
  ─ 01 / ENGINEER                                       02 / FOUNDER ─
  HELLO, WORLD. I'M
  DANIEL                        ╭──────────╮
  丹尼尔                         │  IDENTITY │  ← 同心轨道 + 双椭圆 + 信号核心
  FULL-STACK × FOUNDER × CREATOR │   CORE    │
  把技术、流量与商业闭环跑通，    ╰──────────╯
  再把过程公开给你看。
  $ whoami → I build TECH·TRAFFIC·REVENUE▮
  ─ 03 / CREATOR                                       04 / GROWTH ─
  [ 进入知识库 → ] [ 看我孵化什么 ]      128 ARTICLES │ 06 PRODUCTS │ 2.4K STUDENTS
──────────────────────────────────────────────────────────────────────────────
拆解程度 ───────● 100%   视图模式 (整车)(分层)(透视)   拖动旋转·滚轮缩放·点选模块   SCROLL↓
```

### 3.4 动效脚本（实现规格，直接给前端）

| 元素 | 行为 | 参数 |
|---|---|---|
| 背景网格 | 轻微视差跟随鼠标 | `translate3d(mx*8px, my*8px, 0)`，lerp 0.06，仅桌面 |
| Identity Core | 双椭圆轨道 18s/26s 反向旋转；核心呼吸 3.2s | `rotate`，`prefers-reduced-motion` 下静止 |
| 文字入场 | 错峰上浮 | 0/80/160/240/320ms，`translateY(14px)→0`，opacity 0→1，ease-out 600ms |
| 打字机 | 轮播 `全栈工程师 / 跨境创业者 / 自媒体玩家 / 流量操盘手` | 80ms/字，停留 1.6s，光标闪烁 1s |
| 数字滚动 | 进入视口触发 | 1.2s，easeOutExpo，后缀按位数补零 |
| 拆解滑块 | 拖动时身份注解依次点亮，核心按层展开（CSS transform 三层） | 0–100，节流 16ms |
| 视图 pill | 整车 = 整体；分层 = 四张身份卡散开；透视 = 线框化 | 400ms cross-fade |
| 滚动揭示 | 每屏标题/卡片 | IntersectionObserver，threshold 0.3，一次性 |
| 降级 | 移动端只保留入场 + 数字；`prefers-reduced-motion` 全静止 | — |

性能红线：首屏 LCP < 2.0s（Core 用 SVG 不用 WebGL，零运行时开销）；单屏主动画 ≤ 2 个。

### 3.5 整页 7 屏叙事（已拼进 Figma 整页 Frame）

| 屏 | 高度 | 内容 | 记忆点 |
|---|---|---|---|
| Hero | 900 | 见 3.3 | 仪器点亮 |
| Marquee | 72 | 无限横向滚动标签条（`TECH × TRAFFIC × REVENUE` / 平台列表 / 数据） | 节奏感，制造"活跃" |
| 01 我是谁 | 600 | 三张身份卡：技术 / 流量 / 变现，每张带一条可验证数字 | 卡片悬停 3D 倾斜 |
| 02 数字证明 | 420 | 128 篇文章 / 06 个产品 / 2.4K 学员 / ¥1.2M GMV | 数字滚动 |
| 03 我在做的事 | 700 | 技术分享 / 产品孵化 / 知识付费 三栏 | 每栏一个 ↗ 入口 |
| 04 精选 | 960 | 3 篇最新文章 + 3 个在孵产品 | 横向滑动，悬停预览 |
| 05 时间线 | 520 | 2018 → 2026，已发生节点朱红、未来节点灰 | 滚动驱动的进度线 |
| 06 CTA | 460 | "下一段路，想和你一起跑" + 公众号 + 微信 + 二维码 | 磁吸按钮 |
| Footer | 120 | 版权 + 社交链接 | — |

### 3.6 文案口径（voice）

- 说人话：`我把坑踩了一遍，把路写给你。`
- 有主张：`技术不是目的，拿到结果才是。`
- 用数字：`写过的文章 / 上线的产品 / 带过的学员` 全部量化。
- 禁止：`赋能`、`闭环生态`、`重新定义`、`颠覆`。

---

## 4. 技术分享 + 后台多端发布

### 4.1 内容模型（唯一事实源）

`app/content/posts/*.mdx`，frontmatter：

```yaml
---
slug: wechat-10k-followers
title: 我用 3 个周末把公众号涨到 1 万粉
excerpt: 从选题、标题到发布时间，每一步都有可复制的模板。
cover: /images/wechat-10k.webp
tags: [流量, 公众号]
category: 技术分享
status: published          # draft | review | scheduled | published
publishedAt: 2026-12-18T09:00:00+08:00
channels:
  site: published
  wechat: published        # draft | publishing | published | failed
  zhihu: published
  juejin: failed
  xhs: null                # null = 未勾选
---
```

### 4.2 多端发布架构

```
[MDX 源] → Nitro /api/publish → 队列(Nitro tasks / BullMQ) → 适配器
                                  ├─ WeChatAdapter    开放 API（草稿箱 → freepublish）
                                  ├─ ZhihuAdapter     Playwright 持久化登录态
                                  ├─ JuejinAdapter    Playwright / 开放 API
                                  ├─ XhsAdapter       Playwright（二期）
                                  └─ SiteAdapter      直接构建
              ← 回执写回 frontmatter.channels，失败自动重试 3 次后告警
```

关键工程点：

1. **公众号**：`cgi-bin/stable_token` 缓存（有效期 7200s，提前 5 分钟刷新）→ `draft/add` 建草稿 → `freepublish/submit` 发布 → `publish/get` 轮询结果。正文需内联样式（`juice` 处理），图片先 `media/uploadimg` 换成微信域内 URL。
2. **知乎 / 掘金**：Playwright `storageState` 加密存 SQLite；失效时后台红点告警 + 一键扫码续期。
3. **幂等**：`(slug, channel)` 唯一键，同一篇重复发布返回既有 task，不重复提交。
4. **预览**：后台每个平台一个"平台预览"标签页，用各平台自己的 CSS 渲染。
5. **凭据**：`APPID/APPSECRET`、Cookie 全在服务端 `.env` + 加密存储，前端永远拿不到。

### 4.3 后台界面（Figma 待补，第 6 节给出规格）

左侧：内容 / 发布队列 / 产品 / 课程 / 会员 / 数据 / 设置。
中间：文章列表（标题、状态、多端状态徽标、更新时间）。
右侧抽屉：编辑 + 「多端发布」面板（平台勾选 → 定时 → 预览 → 发布 → 回执时间线）。

---

## 5. 产品孵化 + 知识付费

### 5.1 产品（三态透明，可信度优先）

| 状态 | 展示 | CTA |
|---|---|---|
| `live` 在营 | 真实截图、用户数、GMV、评价 | 立即使用 |
| `beta` 内测 | 进度条、已邀请人数 | 申请内测（收集邮箱/微信） |
| `soon` 预告 | 概念图 + 路线图 | 订阅上线提醒 |

### 5.2 课程（三主题，按"看完能拿到什么"设计）

| 课程 | 适合谁 | 学完能做什么 | 结构 |
|---|---|---|---|
| 跨境电商实战 | 有货 / 有供应链 / 想做独立站 | 选品 → 建站 → 投放 → 履约，跑通第一单 | 6 章 / 32 课时 / 12 个模板 |
| 自媒体起盘 | 想靠内容涨粉变现 | 定位 → 选题库 → 多平台分发 → 私域承接 | 5 章 / 28 课时 / 选题库 200 条 |
| 流量操盘 | 有产品但没流量 | 投放 → 内容钩子 → 转化漏斗 → 复购 | 7 章 / 36 课时 / 漏斗表 |

付费三级：单课（¥199–699）→ 专栏（¥999）→ 会员（¥1,999/年，含全部课程 + 社群 + 每月直播答疑）。
支付：起步接知识星球 / 小鹅通（1 周上线），二期自建微信支付。

转化路径：免费文章 → 课程落地页 → 试看 2 节 → 购买 → 社群 → 案例回流首页（社会证明飞轮）。

---

## 6. Figma 设计稿交付状态

**文件**：https://www.figma.com/design/LZXSWfS8eKx1wQFjLcnC4Z

### 已完成（可编辑图层，非截图）

| 页面 | 内容 |
|---|---|
| `01 · Home 首页` | `Home · Hero DARK (1440×900)`、`Home · Hero LIGHT (1440×900)`、`Home · 首页整页 DARK`（9 个 Section，4752px） |
| `02 · Components 组件` | 颜色变量 ×2 集合（Dark/Light 各 9 个）、12 个文字样式、`Button`（Primary/Secondary）、`Chip`、`KeywordCard`、`ProductCard`、`ArticleCard` |

### 未完成（受 Figma Starter 套餐限制）

> 写到这里时 Figma MCP 返回：`You've reached the Figma MCP tool call limit on the Starter plan`。
> 同时 Starter 只允许 **3 个页面**，所以内页只能放在第 3 页或另开文件。

> **校验状态（如实）**：暗色首屏曾截图校验并修复过文字样式问题（样式 ID 末尾多一个逗号导致样式不生效、中文被压窄），修复后已重建；
> 但**修复后的截图与整页首页的截图都没能取到**（额度在最后一次写入后即用尽）。因此：Hero DARK/LIGHT 与整页首页属于「已生成、未做最终视觉核对」。
> 恢复额度后第一件事就是逐屏截图检查：中文断行、按钮文字是否被裁切、卡片内文字是否溢出。

**恢复后要做的（按优先级）**：

1. `03 · Inner Pages` 新建 Section 逐个放：
   - `Article · 详情页`（1440×2400）：左 TOC 240px 粘性 + 右正文 720px + 顶部阅读进度 + 文末多端发布状态徽标
   - `Admin · 多端发布`（1440×900）：三栏（侧边导航 240 / 列表 420 / 编辑 + 发布抽屉）
   - `Products · 卡片墙`（1440×1600）：三态卡片 + 筛选栏
   - `Courses · 课程详情`（1440×2000）：Hero + 大纲 + 试看 + 付费墙
   - `Wiki · 专题页`（1440×1600）：专题树 + 章节列表
2. 首页整页的 LIGHT 版本（复制整页 → 重绑定 Light 变量即可，5 分钟）
3. 移动端（375×812）Hero 与首页前两屏

### 怎么接着做

- 升级 Figma 到 Professional（页面数 + MCP 调用额度都放开），再让我继续用同一套变量/样式建内页；
- 或者在现有文件里新建第 3 页，把内页 Section 塞进去；
- 设计变量和组件都已在 `02 · Components`，内页直接实例化即可保持一致。

---

## 7. 工程落地：目录规划

```
app/
├── components/
│   ├── home/        Hero, IdentityCore, Marquee, IdentityCards, StatCounter, Featured, Timeline, CtaFooter
│   ├── blog/        ArticleCard, Toc, ReadingProgress, ChannelBadge
│   ├── product/     ProductCard, ProductStatus, BetaForm
│   ├── course/      CourseCard, Paywall, ChapterList
│   └── ContactCard.vue        （已有，沿用）
├── content/
│   ├── posts/                 文章 MDX
│   ├── wiki/                  专题 MDX（迁移自 books.json）
│   ├── products/              产品 JSON/MD
│   └── courses/               课程 JSON/MD
├── pages/          见第 2 节
├── assets/css/     tokens.css（从 Figma 变量导出）
└── app.config.ts   品牌 / 联系方式 / 导航
server/
├── api/publish/[slug].post.ts
├── api/auth/[...].ts
├── api/products/...
├── utils/adapters/  wechat.ts, zhihu.ts, juejin.ts, xhs.ts
└── utils/mdx-to-html/  site.ts, wechat.ts（内联样式）
```

依赖建议：`@nuxt/content`、`playwright`、`juice`、`gray-matter`、`shiki`、`gsap`（可选，CSS 动画能覆盖就不引）。

---

## 8. 实施路线（5 阶段）

| 阶段 | 周期 | 交付 | 验收 |
|---|---|---|---|
| P1 门面 | 1–2 周 | Hero + 7 屏 + /about + 导航 | LCP < 2s；移动端不降级到"不可用" |
| P2 内容 | 2–3 周 | /blog + /wiki + 搜索 + RSS | 235 章全部可读，SEO 收录 |
| P3 后台 | 3–4 周 | /admin + 公众号 API + 知乎/掘金自动发 | 一篇发布到 3 个平台，回执可见 |
| P4 变现 | 2–3 周 | /products + /courses + 支付 + 会员 | 完成一笔真实支付 |
| P5 增长 | 持续 | 数据看板 + A/B + 多端节奏 | 每周 2 篇，转化率周环比 |

---

## 9. 待你填的真实信息

- [x] 姓名：Daniel / 丹尼尔 / logo `PJ.`（Figma 已写入）
- [ ] 真实数字：文章数、产品数、学员数、GMV、各平台粉丝
- [ ] 一句话人设（目前用"把技术、流量与商业闭环跑通"）
- [ ] 头像 / 真实照片（拒绝 AI 生成）
- [ ] 产品清单（名称、状态、截图、数据）
- [ ] 课程定价
- [ ] 公众号名 / 微信号 / 邮箱 / 二维码

> 当前 Figma 里的 128 / 06 / 2.4K / ¥1.2M 都是占位，别上线前忘了换。

---

## 10. 与旧稿 SITE-PLAN.md 的差异

| 项 | 旧稿 | 本稿 |
|---|---|---|
| 首屏概念 | 「终端 + 星轨」→「Identity Atelier」 | 定为 Identity Atelier，**已出图** |
| 首屏框架 | 提到 GSAP | 改为 CSS + IntersectionObserver 优先，GSAP 仅备用 |
| Figma 文件 | `Untitled`，fileKey 旧 | 新文件，含变量/样式/组件 |
| 页面数 | 10 个路由 | 12 个路由，新增 /membership |
| 数据 | 占位 | 占位 + 明确标记待替换 |

---

## 11. 后台页面规范（2026-12-26 定版）

后台新页反复跑偏的根因不是配色，而是只有设计令牌、没有页面级共享组件：每批新页都自创一套类名前缀与 scoped 样式，后端先行时还会退化成原生控件加兜底色。以后按下面硬规则做，不靠自觉：

1. **页面外壳只用 `AdminPage`**（eyebrow / title / lead / actions），禁止自创页头、标题字号与页面间距。
2. **内容面板只用 `AdminPanel`**，指标卡只用 `AdminStat`；表面、描边、圆角、内边距只认 `--adm-*` 令牌，禁止 `rgba(255,255,255,…)`、`#ddd` 一类兜底色，亮暗两套必须同时成立。
3. **控件只用 shadcn 组件**（Button / Input / Label / Select / Switch / Badge / Table / AdminDialog），禁止裸 `<button>`、`<input>`、`<select>`、`<table>` 与 inline style 排版。
4. 页面 scoped 样式只允许布局（grid/flex/gap）与本页特有行列结构；颜色、字号层级走令牌与共享组件，不再发明 `.xx-card` / `.xx-title`。
5. 枚举与事件名必须映射成人话标签再展示，空态、加载、禁用、错误四态齐全。
6. 验收必须 ego lite 登录态实看：亮暗两系、窄窗口、弹窗层级、每个按钮点穿；只探活 200 不算完成。

参考实现：`app/pages/admin/trends.vue`（视觉口径）、`app/pages/admin/webmaster/*`、`app/pages/admin/users.vue`、`app/pages/admin/posts.vue`（共享组件用法）。
