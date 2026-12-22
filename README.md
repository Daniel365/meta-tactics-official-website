# meta-tactics-official-website

元弈官网项目（原 meta-tactics-wiki）。

用 **Nuxt 4** 维护的多卷文档书库：9 篇飞书文档 + 2 份旧 HTML 存档，共 **11 本书 / 235 章**。品牌口径与联系方式走全局配置，联系方式用统一组件，视觉基于 design-taste-frontend skill。

## 目录结构（标准 Nuxt 4）

```
ai-guide/
├── app/                        # Nuxt 应用源码（Nuxt 4 的 srcDir）
│   ├── app.config.ts           # 全局配置：品牌 / 联系方式 / 书库口径（改这里全书生效）
│   ├── app.vue                 # 根组件：header + 页面 + footer
│   ├── assets/css/main.css     # 站点样式（taste 调色板 + 覆盖）
│   ├── components/
│   │   ├── ContactCard.vue     # 联系方式组件（读全局 contact 配置）
│   │   └── SiteHeader.vue
│   ├── data/books.json         # 结构化书库数据（构建产物，由 scraper 生成）
│   └── pages/
│       ├── index.vue           # 首页：书库九宫格 + 阅读路径 + 关于
│       └── books/[slug].vue    # 书籍详情：左目录 + 右章节正文
├── public/
│   ├── assets/                 # taste skill 素材（system.css / layout / moments / ui ...）
│   ├── favicon.ico
│   └── robots.txt
├── scraper/                    # 数据抓取与构建管线
│   ├── scrape-feishu.mjs       # ego lite 抓取飞书文档 → data/books.raw.json
│   ├── build-books.mjs         # 清洗前 9 本 → data/books.json
│   ├── merge-archives.mjs      # 融合两份旧 HTML 存档 → 最终 11 本 books.json
│   └── ...                     # 旧 caidog/FDE 存档脚本
├── data/                       # 抓取中间产物（books.raw.json / book3-pdf.json / books.json）
├── out/                        # 旧单文件 HTML 存档 + 其数据源 + README-legacy.md
├── nuxt.config.ts
├── package.json
└── tsconfig.json
```

## 开发

```bash
npm install
npm run dev        # http://localhost:3000
npm run build      # 生产构建
npm run preview    # 预览构建产物
```

> dev server 绑定的是 localhost / IPv6，用 `http://localhost:3000` 访问（不要用 `127.0.0.1`）。

## 修改内容

- **品牌名 / 联系方式**：改 `app/app.config.ts`，所有页面与 `ContactCard` 组件自动同步。
- **书籍正文**：改 `app/data/books.json`（结构见下），或重跑 scraper 管线重新生成。
- **样式**：`app/assets/css/main.css`；taste skill 基础 token 在 `public/assets/system.css` 等文件。

## 数据管线

```bash
# 1) 用 ego lite（ego-browser）抓取飞书文档（需登录态，SPACE_ID 见脚本头部）
ego-browser nodejs < scraper/scrape-feishu.mjs        # → data/books.raw.json

# 2) 清洗成结构化书库（前 9 本，第 3 篇 PDF 由 data/book3-pdf.json 补）
node scraper/build-books.mjs                          # → data/books.json

# 3) 融合两份旧 HTML 存档（caidog「AI不烧心指南」+ FDE案例100）
node scraper/merge-archives.mjs                       # → data/books.json + app/data/books.json（11 本）
```

`books.json` 结构：`{ updatedAt, brand, contact, books: [{ id, slug, title, subtitle, sourceUrl, chapterCount, blockCount, hasContact, chapters: [{ id, title, blocks: [{ text, type, imgs, page? }] }] }] }`。

## 视觉

基于 design-taste-frontend skill：调色板 forest-pale-lime，字体 Geist + Geist Mono + Noto Sans SC，software 类型，pinned-chapters 阅读路径 moment。taste 验收状态见 `.taste-skill/`。
