// 按飞书原文的标题层级（h1 → h2 → h3）重建 data/seed 章节，替换掉旧 build-books.mjs 的启发式切章。
//
// 旧逻辑的病根：isHeading() 把 h1–h5 一律当章（标题只剩 "1." / "3.物联卡流量"），
// 再叠一条「短于 80 字并到上一章」，于是出现空壳章、被吞进上一章的 h4，以及
// operator-plan 一篇 10 大节的计划书被拆成 47 章。
//
// 现在的规则：
//   - 章节边界只认 h1（少数文档没有 h1 时退到 h2）；h2 / h3 作为正文里的 ## / ### 保留；
//   - h4 及以下降成正文里的一段加粗行，不再切章；
//   - 飞书每页页脚的「知光共创-相伴十年 / 更多玩法添加：刘枪枪 / 微信号 / 做AI赛道的领军者」
//     四行 h1 水印直接丢掉；没有正文的标题（只剩图片/附件）不产生章节；
//   - table 块还原成真正的 Markdown 表格（旧逻辑把它当噪音丢了，entry-primer 的赛道表整张没了）；
//   - callout / quote_container 与紧随其后的 text 重复的段落只留一次。
//
// 人工手写的 6 本专题（start-here / cross-border / …）不在 raw 里，原样保留不动。
// 跑法：node scraper/rebuild-seed.mjs            # 写 data/seed/<slug>/*.md 和 books.json
//       node scraper/rebuild-seed.mjs --check    # 只打印新旧结构对比，不落盘
import fs from "node:fs/promises";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const SEED_DIR = path.join(ROOT, "data/seed");
const SEED_FILE = path.join(SEED_DIR, "books.json");
const CHECK = process.argv.includes("--check");

// 这些 slug 是手写专题，不走 raw 重建
const HANDWRITTEN = new Set(["start-here", "cross-border", "content-engine", "traffic", "ai-workflow", "build"]);

// raw.books 的 index（1 起）→ 专题 slug。顺序对应 scraper/scrape-feishu.mjs 的 URLS。
const SLUG_BY_INDEX = {
  1: "sop-199",
  2: "operator-plan",
  4: "private-domain-camp",
  5: "private-domain-manual",
  6: "redbook-series",
  7: "push-logic",
  8: "traffic-basics",
  9: "entry-primer",
};

// redbook-traffic 来自 PDF（data/book3-pdf.json），单独处理
const PDF_SLUG = "redbook-traffic";

const ZERO = /[\u200B-\u200D\u2060\uFEFF\u00AD\u2061-\u2064]/g;
const clean = (s) =>
  String(s || "")
    .replace(ZERO, "")
    .replace(/\r/g, "")
    .split("\n")
    .map((l) => l.replace(/[\t\u00a0]+/g, " ").trimEnd())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

// 飞书页脚水印：每页重复出现的那几行
// 飞书页脚水印：每页重复出现的那几行（含微信号那行）
const FOOTER_RE = [/^知光共创-相伴十年$/, /^更多玩法添加/, /^做AI赛道的领军者$/, /^\d{6,}$/, /^刘枪枪$/, /^[A-Za-z0-9_-]{6,20}$/];
function isFooterLine(t) {
  const s = t.replace(/[：:]/g, "").replace(/\s/g, "");
  return FOOTER_RE.some((re) => re.test(s));
}

// 附件哈希 / 时间码：转成正文只是噪音
const HEX32 = /^[0-9a-f]{32}$/i;
const TIMECODE = /^\d{1,2}:\d{2}(:\d{2})?$/;

function levelOf(type) {
  const m = /^heading([1-9])$/i.exec(type || "");
  return m ? Number(m[1]) : 0;
}

function stripEmoji(s) {
  return s.replace(/^(\p{Emoji_Presentation}|\p{Extended_Pictographic})\uFE0F?\s*/u, "").trim();
}

// 飞书把同一段落同时导出成 callout / quote_container 和 text：文本重复。
// 按「去掉空白和标点后的前 60 字」做键，先到先得。
const normKey = (s) => s.replace(/[\s\p{P}\p{S}]/gu, "").slice(0, 60);
function dedupeTexts(blocks) {
  const seen = new Set();
  const out = [];
  for (const b of blocks) {
    if (b.heading) { out.push(b); continue; }
    const k = normKey(b.plain || "");
    if (k && seen.has(k)) continue;
    if (k) seen.add(k);
    out.push(b);
  }
  return out;
}

// 标题清洗：去零宽 / 去掉「1.⏎」这种被换行切断的序号尾巴 / 合并多余空格 / 去外层括号
// 原文编号笔误：同一篇里章节编号从 1.1 排到 1.5，原文编号笔误：同一篇里章节编号从 1.1 排到 1.5，「5.4 收录机制」实际是 1.5
function fixNumbering(t) {
  if (/^5\.4\s*收录机制/.test(t)) return "1.5 收录机制";
  // 原文里「1.5注意事项」排在收录机制之后：顺延为 1.6
  if (/^1\.5\s*注意事项/.test(t)) return t.replace(/^1\.5/, "1.6");
  return t;
}


function cleanTitle(raw) {
  let t = clean(raw).replace(/\n/g, " ").replace(/\s+/g, " ").trim();
  // 飞书里 【xxx】 只是强调：换成全角括号，比直接删掉更好读；被截断只剩「【xxx」的也补上
  t = t.replace(/【([^】]*)】/g, "（$1）");
  t = t.replace(/【([^】]*)$/, "（$1）");
  // 标题整句被括号包住（「【SOP核心定位定位】」→「（SOP核心定位定位）」）：括号是强调，去掉
  if (/^（[^（）]{2,30}）$/.test(t)) t = t.slice(1, -1);
  t = t.replace(/[：:]\s*$/, "").trim();
  return t;
}

/**
 * 表格还原：飞书的 table 块 text 是整张表的 innerText（按行、单元格用 \t 分隔），
 * 紧随其后是一串 table_cell（row-major）。以 table_cell 为准重建网格，用 table 的行结构对列数。
 */
function buildTable(_tableText, cells) {
  // 飞书表格：table_cell 本身是 row-major（行优先），按顺序取即可。
  // table 块的 text 是列优先拼接的（先整列赛道名，再整列后端），不能用来切行。
  // 列数：表头 3 个单元格（赛道 / 变现后端 / 风险系数）都在最前面且很短 → 3 列；
  // 其余情况按「能整除的最大列数」猜。
  if (!cells.length) return "";
  let cols = cells.length >= 3 && cells.slice(0, 3).every((c) => c.length <= 6) ? 3 : 0;
  if (!cols) for (let c = 6; c >= 2; c--) if (cells.length % c === 0) { cols = c; break; }
  if (!cols) return "";
  const rows = [];
  for (let i = 0; i < cells.length; i += cols) rows.push(cells.slice(i, i + cols));
  if (rows.length < 2) return "";
  const esc = (s) => s.replace(/\|/g, "\\|").replace(/\n/g, "<br>");
  const head = `| ${rows[0].map(esc).join(" | ")} |`;
  const sep = `| ${rows[0].map(() => "---").join(" | ")} |`;
  const body = rows.slice(1).map((r) => `| ${r.map(esc).join(" | ")} |`).join("\n");
  return `${head}\n${sep}\n${body}`;
}

/**
 * 把 raw 的一本书切成 [{title, blocks: [{md, plain, heading?}]}]。
 *
 * 章节边界：
 *   - 有 h1 的文档：h1 是章，h2/h3 是章内小节，h4 及以下降成正文段；
 *   - 没有 h1 的文档（private-domain-manual 那种水印占位的）：退到 h2；
 *   - 一个 heading 都没有的（push-logic 是纯 text 堆）：退到「x.y 编号短行」。
 * 第一个章标题之前如果已经有正文，这节就是导语：正文很短就并进第一张，章名统一「开篇」。
 */
function splitByOriginalHeadings(rawBook) {
  const blocks = rawBook.blocks || [];
  const out = [];
  const hasH1 = blocks.some((b) => levelOf(b.type) === 1 && !isFooterLine(clean(b.text || "")));
  const noHeadings = !blocks.some((b) => levelOf(b.type) > 0);
  const boundaryLevel = hasH1 ? 1 : 2;
  // 纯 text 文档里的章标题形如「1.1流量来源」；「01 机器审核」「1.昵称…」是正文，不算
  const numberedTitle = (t) =>
    !t.includes("\n") && t.length >= 4 && t.length <= 40 && /^[1-9]\.\d+\s*[\u4e00-\u9fa5A-Za-z]/.test(t);
  // 像一句话的标题（「在开始前，我们必须…」）：章名改用「开篇」
  const sentenceLike = (t) => t.length >= 16 && /[，。！？]/.test(t);

  let cur = null;
  const PREFACE = "开篇";
  const open = (title) => { cur = { title, blocks: [], chars: 0 }; };
  const push = () => {
    if (!cur) return;
    const blocks = dedupeTexts(cur.blocks);
    if (blocks.length) out.push({ title: cur.title, blocks, chars: cur.chars });
    cur = null;
  };
  const ensure = () => { if (!cur) open(PREFACE); return cur; };
  const add = (md, plain, heading = 0) => {
    const c = ensure();
    c.blocks.push({ md, plain, heading });
    c.chars += md.length;
  };
  const addImg = (u) => add(`![配图](${u})`, "", 0);

  // 遇到章标题。规则：
  //   - 正文已经出现在第一个边界标题之前 → 那一段是导语，单独成「开篇」；
  //   - 首个边界标题是飞书页脚水印 → 这一节就是引言，章名「开篇」；
  //   - 其余边界标题（h1，或 h2 退路）按原文照切。
  // 是否已经切过章（遇到第一个边界标题）
  let opened = false;
  // 遇到章标题。规则：
  //   - 正文已经出现在第一个边界标题之前 → 那一段是导语，单独成「开篇」；
  //   - 首个边界标题是飞书页脚水印 → 这一节就是引言，章名「开篇」；
  //   - 首个边界标题是整句话 → 它属于引言，章名「开篇」，句子留在正文里；
  //   - 其余边界标题（h1，或 h2 退路）按原文照切。
  const boundary = (title) => {
    opened = true;
    if (!cur) { open(title); return; }
    // 开篇太短（不到 150 字）：并进下一章，不留空壳「开篇」
    if (cur.title === PREFACE && cur.chars < 150) { cur.title = title; return; }
    push();
    open(title);
  };

  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    const type = (b.type || "text").toLowerCase();
    const text = clean(b.text || "");
    const lv = levelOf(type);

    // 附件 / 嵌入视图 / 哈希 / 时间码
    if (type === "file" || type === "attachment" || type === "view") continue;
    if (HEX32.test(text) || (text && text.split("\n").every((l) => HEX32.test(l) || TIMECODE.test(l)))) continue;

    // 表格：收齐紧随其后的 table_cell
    if (type === "table") {
      const cells = [];
      let j = i + 1;
      while (j < blocks.length && (blocks[j].type || "").toLowerCase() === "table_cell") {
        cells.push(clean(blocks[j].text || ""));
        j++;
      }
      i = j - 1;
      const md = buildTable(text, cells);
      if (md) add(md, md);
      continue;
    }
    if (type === "table_cell" || type === "grid" || type === "grid_column") continue;

    const imgs = (b.imgs || []).filter((u) => typeof u === "string" && /^https?:\/\//.test(u));

    if (lv) {
      const title = cleanTitle(text);
      if (!title) { for (const u of imgs) addImg(u); continue; }
      if (isFooterLine(title)) {
        // 文档开头就是页脚水印：那几行 h1 后面的正文就是引言
        if (!cur && lv <= boundaryLevel) open(PREFACE);
        continue;
      }
      if (lv <= boundaryLevel) {
        // 首个边界标题是整句话（「在开始前，我们必须…」）：这一段是引言，章名用「开篇」
        if (!opened && sentenceLike(title)) { opened = true; ensure().title = PREFACE; add(`**${title}**`, title); continue; }
        boundary(title);
        for (const u of imgs) addImg(u);
        continue;
      }
      // h2 / h3 → 正文标题；h4+ 降成正文里的加粗行
      const depth = Math.min(3, lv);
      add(`${"#".repeat(depth)} ${title}`, "", depth);
      for (const u of imgs) addImg(u);
      continue;
    }

    if (imgs.length) for (const u of imgs) addImg(u);
    if (!text) continue;
    if (!text.includes("\n") && isFooterLine(text)) continue;

    if (noHeadings && numberedTitle(text)) { boundary(fixNumbering(cleanTitle(text))); continue; }

    let md;
    if (type === "bullet") {
      const lines = text.split("\n").map((l) => l.replace(/^[•·]\s*/, "").trim()).filter(Boolean);
      md = lines.map((l, k) => (k === 0 ? `- ${l}` : `  ${l}`)).join("\n");
    } else if (type === "ordered") {
      const lines = text.split("\n").map((l) => l.replace(/^\d+[.、)]\s*/, "").trim()).filter(Boolean);
      md = lines.map((l, k) => (k === 0 ? `1. ${l}` : `   ${l}`)).join("\n");
    } else if (type === "quote_container" || type === "quote") {
      md = text.split("\n").map((l) => `> ${l}`).join("\n");
    } else if (type === "callout") {
      const lines = text.split("\n");
      const emoji = /^(\p{Emoji_Presentation}|\p{Extended_Pictographic})\uFE0F?/u.exec(lines[0])?.[0] ?? "";
      const head = stripEmoji(lines[0]);
      const body = [head, ...lines.slice(1)].filter((l) => l && l !== "•");
      md = [`> **${emoji || "提示"}**`, ...body.map((l) => `> ${l.replace(/^[•·]\s*/, "")}`)].join("\n");
    } else {
      md = text;
    }
    add(md, text);
  }
  push();
  return out;
}

/**
 * redbook-traffic：源是 PDF 逐页提取的转写（data/book3-pdf.json）。
 * 每页是「当前视口能看到的那段讲稿」，页与页之间是滑动窗口，内容会互相重叠、交错。
 * 所以不能按页切章：按页顺序扫一遍，每页只收「之前没出现过」的句子（跨页重叠就跳过），
 * 拼成一条连续讲稿，再按原课件的 4 个环节切章。
 */
const PDF_TITLE_PREFIX = "价值万元红书暴力引流大法（禁止二次售卖）";
const PDF_SECTIONS = [
  { match: /^做这套引流呢/, title: "第一步：用灰豚数据筛出素人达人的邮箱" },
  { match: /^你可以自己去拼多多或者淘宝上搜/, title: "第二步：开通会员，导出上万条联系方式" },
  { match: /^就是没做过邮件批量群发的同学/, title: "第三步：用 sufaxin 批量群发邮件" },
  { match: /^所以当这边邮件批量发出去之后/, title: "第四步：引流效果与后端变现" },
];
const SENT_RE = /[^。！？]*[。！？]|[^。！？]+$/g;

/**
 * 把 PDF 逐页转写拼成一条连续全文。
 * 每页是「当前视口看到的那一段」，页与页之间是滑动窗口，有重叠、也有交错（页 10 和 11 的区间互相穿插）。
 * 做法：每页跟已拼好的全文尾部找最长公共子串，用它的位置把这一页「钉」回去；对不上就整页追加。
 * 这样全文只有一份，不会出现「页尾 + 下一页」的错接。
 */
function stitchPages(pages) {
  let acc = pages[0] || "";
  for (let i = 1; i < pages.length; i++) {
    const t = pages[i];
    if (!t) continue;
    const win = Math.min(acc.length, 3000);
    const tail = acc.slice(-win);
    const m = longestCommonSubstring(tail, t);
    if (m.size < 20) { acc += t; continue; }
    const start = acc.length - win + m.a;
    acc = acc.slice(0, start) + t.slice(m.b);
  }
  return acc;
}

// 最长公共子串（O(n*m) 足够：每页 < 2000 字、尾部窗口 3000 字）
function longestCommonSubstring(a, b) {
  let best = { a: 0, b: 0, size: 0 };
  let prev = new Uint32Array(b.length + 1);
  let cur = new Uint32Array(b.length + 1);
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      if (a[i - 1] === b[j - 1]) {
        const v = prev[j - 1] + 1;
        cur[j] = v;
        if (v > best.size) best = { a: i - v, b: j - v, size: v };
      } else cur[j] = 0;
    }
    [prev, cur] = [cur, prev];
    cur.fill(0);
  }
  return best;
}

function rebuildPdfSections(pdfPages) {
  const pages = pdfPages.map((p) => {
    let t = clean(p.text || "");
    if (t.startsWith(PDF_TITLE_PREFIX)) t = t.slice(PDF_TITLE_PREFIX.length);
    return t;
  });
  const full = stitchPages(pages);

  // 按句切，再按环节切章。相邻两页重叠造成的整句重复用 Set 去掉；
  // 错接造成的半句（如「为什么要粉丝数越低越好？然后下一步怎么做？」）在按句去重后会只剩一处。
  const seen = new Set();
  const norm = (s) => s.replace(/[\s\p{P}\p{S}]/gu, "");
  const sents = [];
  for (const s of full.match(SENT_RE) || []) {
    const s2 = s.trim();
    if (!s2) continue;
    const k = norm(s2);
    if (k.length > 20 && seen.has(k)) continue;
    if (k.length > 20) seen.add(k);
    sents.push(s2);
  }

  const sections = [];
  let cur = null;
  for (const s of sents) {
    const hit = PDF_SECTIONS.find((x) => x.match.test(s));
    if (hit) { cur = { title: hit.title, paras: [] }; sections.push(cur); }
    if (!cur) { cur = { title: "开篇", paras: [] }; sections.push(cur); }
    cur.paras.push(s);
  }
  return sections.map((s) => ({
    title: s.title,
    blocks: groupParas(s.paras).map((p) => ({ md: p, plain: p })),
    chars: s.paras.join("").length,
  }));
}

// 句子合并成段落（2–4 句 / <=180 字），避免整节一大坨
function groupParas(sents) {
  const out = [];
  let buf = [];
  let n = 0;
  for (const s of sents) {
    buf.push(s);
    n += s.length;
    if (buf.length >= 3 || n >= 180) { out.push(buf.join("").trim()); buf = []; n = 0; }
  }
  if (buf.length) out.push(buf.join("").trim());
  return out.filter(Boolean);
}

// 一节 → 一份 md：第一行是 h1 章名，正文块之间空一行
function renderMd(section, title) {
  const parts = section.blocks.map((b) => b.md.trim()).filter(Boolean);
  const body = parts.join("\n\n").replace(/\n{3,}/g, "\n\n").trim();
  return `# ${title}\n\n${body}\n`;
}

async function main() {
  const raw = JSON.parse(await fs.readFile(path.join(ROOT, "data/books.raw.json"), "utf8"));
  const seed = JSON.parse(await fs.readFile(SEED_FILE, "utf8"));
  const rawByIndex = new Map(raw.books.map((b) => [b.index, b]));

  const changes = [];
  for (const book of seed.books) {
    if (HANDWRITTEN.has(book.slug)) continue;
    if (book.slug === PDF_SLUG) {
      const pdf = JSON.parse(await fs.readFile(path.join(ROOT, "data/book3-pdf.json"), "utf8"));
      changes.push({ book, rb: null, sections: rebuildPdfSections(pdf), source: "PDF" });
      continue;
    }
    const idx = Object.entries(SLUG_BY_INDEX).find(([, s]) => s === book.slug)?.[0];
    if (!idx) { console.warn(`! 未知专题 ${book.slug}，跳过`); continue; }
    const rb = rawByIndex.get(Number(idx));
    if (!rb || !rb.blocks?.length) { console.warn(`! ${book.slug} 没有原文，跳过`); continue; }
    changes.push({ book, rb, sections: splitByOriginalHeadings(rb), source: "飞书" });
  }

  for (const { book, rb, sections, source } of changes) {
    const old = book.chapters.length;
    const h1 = rb ? rb.blocks.filter((b) => b.type === "heading1" && !isFooterLine(clean(b.text || ""))).length : "-";
    console.log(`\n## ${book.slug}  ${book.title}   [${source}]`);
    console.log(`   ${old} 章 → ${sections.length} 节   原文 h1=${h1}`);
    for (const s of sections) {
      const bodyLen = s.blocks.reduce((n, b) => n + b.md.length, 0);
      const subs = s.blocks.filter((b) => b.heading).length;
      console.log(`   · ${String(bodyLen).padStart(5)}c  ${s.title.slice(0, 50)}${subs ? `  (${subs} 小节)` : ""}`);
    }
    if (CHECK) continue;

    const dir = path.join(SEED_DIR, book.slug);
    const existing = await fs.readdir(dir).catch(() => []);
    for (const f of existing) if (f.endsWith(".md")) await fs.rm(path.join(dir, f));
    const files = [];
    for (let i = 0; i < sections.length; i++) {
      const s = sections[i];
      const name = `${String(i + 1).padStart(2, "0")}-${book.slug}.md`;
      await fs.writeFile(path.join(dir, name), renderMd(s, s.title), "utf8");
      files.push(name);
    }
    book.chapters = files;
  }

  if (!CHECK) {
    seed.updatedAt = new Date().toISOString();
    await fs.writeFile(SEED_FILE, JSON.stringify(seed, null, 2) + "\n", "utf8");
    console.log(`\nWROTE ${path.relative(ROOT, SEED_FILE)}`);
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
