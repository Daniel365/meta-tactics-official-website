// 把抓取结果清洗成 Nuxt 用的结构化书库：data/books.json
// node scraper/build-books.mjs
import fs from "node:fs/promises";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const raw = JSON.parse(await fs.readFile(path.join(ROOT, "data/books.raw.json"), "utf8"));
const pdf = JSON.parse(await fs.readFile(path.join(ROOT, "data/book3-pdf.json"), "utf8"));

const ZERO = /[\u200B-\u200D\u2060\uFEFF\u00AD\u2061-\u2064]/g;
const clean = (s) => (s || "").replace(ZERO, "").replace(/\r/g, "").trim();

// 联系方式块：这些行在每个文档重复出现，做成组件的数据源
const CONTACT_LINES = [
  "知光共创-相伴十年", "更多玩法添加：刘枪枪", "刘枪枪:zq872464",
  "zq872464", "做AI赛道的领军者", "刘枪枪", "zq872464",
];
const isContact = (t) => {
  const s = t.replace(/[：:]/g, "").replace(/\s/g, "");
  return CONTACT_LINES.some((c) => s === c.replace(/[：:]/g, "")) ||
    /^(更多玩法添加|添加|联系方式|扫码|微信).{0,20}(刘枪枪|zq872464)/.test(s);
};

// 标题：从飞书 title 里剥掉水印；book3 用固定标题
const order = [
  { slug: "sop-199", title: "知光AI：共创199销转SOP", sub: "从“你好”到“已付款”的六式连招" },
  { slug: "operator-plan", title: "知光AI：共创操盘手落地执行计划书", sub: "产品矩阵、引流准备与账号包装的完整路径" },
  { slug: "redbook-traffic", title: "知光共创六：红书暴力引流大法", sub: "灰豚数据筛选与批量引流的 23 页交付文档" },
  { slug: "private-domain-camp", title: "知光共创六：最强私域爆粉巅峰训练营", sub: "第一节课件：私域曝光的渠道与裂变玩法" },
  { slug: "private-domain-manual", title: "知光共创四：私域打粉实战手册", sub: "从基础概念到小红书自然流底层逻辑" },
  { slug: "redbook-series", title: "知光共创三：小红书系列课程", sub: "养号、截流、爆款素材库与批量起号" },
  { slug: "push-logic", title: "各平台的底层推流逻辑", sub: "流量、匹配、检测、审核、权重与收录机制" },
  { slug: "traffic-basics", title: "知光共创二：引流认知搭建及前期准备", sub: "赛道定位、同行调研与账号设备网络环境" },
  { slug: "entry-primer", title: "知光互动与流量圈入门一本通", sub: "从流量圈基础认知到自热四要素" },
];

function dedupeTextBlocks(blocks) {
  const out = [];
  const seen = new Set();
  for (const b of blocks) {
    const text = clean(b.text).replace(/^•\s*\n?/, "").trim();
    if (!text) continue;
    // 同一段在 quote_container 与 text 里重复；保留第一次出现的完整文本
    const key = text.length > 80 ? text.slice(0, 80) : text;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ text, type: b.type || "text", imgs: (b.imgs || []).filter((u) => u.startsWith("http")) });
  }
  return out;
}

// 章节识别：heading* 类型，或独占一行且像章节标的纯文本
function isHeading(block) {
  if (/heading/i.test(block.type)) return true;
  const t = block.text;
  if (t.length > 42 || t.includes("\n")) return false;
  return /^(第[一二三四五六七八九十]+[式章部分：:]|[一二三四五六七八九十]+[、：.]|\d+(\.\d+)*[\s.、]|【[^】]+】$)/.test(t);
}

function buildChapters(blocks) {
  const chapters = [];
  let cur = { title: "开篇", blocks: [] };
  for (const b of blocks) {
    if (isContact(b.text)) continue; // 联系方式单独走组件
    if (isHeading(b)) {
      if (cur.blocks.length) chapters.push(cur);
      cur = { title: b.text.replace(/^【|】$/g, ""), blocks: [] };
    } else {
      cur.blocks.push(b);
    }
  }
  if (cur.blocks.length || chapters.length === 0) chapters.push(cur);
  // 合并太短的章节（<80字）到上一章，避免几十个空目录项
  const merged = [];
  for (const ch of chapters) {
    const len = ch.blocks.reduce((n, x) => n + x.text.length, 0);
    if (merged.length && len < 80) {
      merged[merged.length - 1].blocks.push(...ch.blocks);
    } else {
      merged.push(ch);
    }
  }
  return merged.map((ch, i) => ({ id: `ch-${i + 1}`, title: ch.title, blocks: ch.blocks }));
}

// book3：PDF 逐页文本按最长公共前缀去重，切成段（标页码）
function buildPdfChapters() {
  const pages = pdf.map((p) => ({ p: p.p, text: clean(p.text) }));
  const unique = [];
  let last = "";
  for (const page of pages) {
    let t = page.text;
    if (t.startsWith(last)) t = t.slice(last.length);
    else {
      // 找最长公共前缀，只取增量
      let n = 0;
      while (n < Math.min(last.length, t.length) && last[n] === t[n]) n++;
      if (n > 120) t = t.slice(n);
    }
    t = clean(t);
    if (t) unique.push({ p: page.p, text: t });
    last = page.text;
  }
  // 按句号/分号切成段落
  const blocks = [];
  for (const u of unique) {
    const parts = u.text.split(/(?<=[。！？；])/).map(clean).filter((s) => s.length > 1);
    for (const s of parts) blocks.push({ text: s, type: "text", imgs: [], page: u.p });
  }
  // 每 4 页左右成章
  const chapters = [];
  for (let i = 0; i < blocks.length; i += 28) {
    chapters.push({
      id: `ch-${chapters.length + 1}`,
      title: `第 ${chapters.length + 1} 步 · 第 ${blocks[i].page} 页起`,
      blocks: blocks.slice(i, i + 28),
    });
  }
  return chapters;
}

const books = raw.books.map((b, i) => {
  const meta = order[i];
  let chapters;
  let contactFound = false;
  if (i === 2) {
    chapters = buildPdfChapters();
  } else {
    const blocks = dedupeTextBlocks(b.blocks);
    contactFound = blocks.some((x) => isContact(x.text));
    chapters = buildChapters(blocks);
  }
  return {
    id: i + 1,
    slug: meta.slug,
    title: meta.title,
    subtitle: meta.sub,
    sourceUrl: b.sourceUrl,
    chapterCount: chapters.length,
    blockCount: chapters.reduce((n, c) => n + c.blocks.length, 0),
    hasContact: contactFound || [3, 4, 5, 7].includes(i),
    chapters,
  };
});

// 全局联系方式配置：文档中反复出现的联系方式汇总于此，组件读取它
const contact = {
  owner: "刘枪枪",
  wechat: "zq872464",
  slogans: ["知光共创-相伴十年", "做AI赛道的领军者"],
  note: "文档中提供的联系方式，由全局配置统一维护",
};

const brand = {
  name: "知光AI",
  community: "知光共创",
  fullName: "知光互动AI",
  tagline: "知识付费 + 陪跑服务 + AI工具",
};

const out = { updatedAt: new Date().toISOString(), brand, contact, books };
await fs.writeFile(path.join(ROOT, "data/books.json"), JSON.stringify(out, null, 2), "utf8");
console.log(`WROTE data/books.json — ${books.length} books, ${books.reduce((n, b) => n + b.chapterCount, 0)} chapters`);
books.forEach((b) => console.log(`  #${b.id} ${b.title}: ${b.chapterCount} chapters, ${b.blockCount} blocks`));
