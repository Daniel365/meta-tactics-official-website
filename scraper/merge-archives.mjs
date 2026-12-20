// 把旧存档 session 的两个 HTML（AI不烧心指南 / FDE案例100）融合进 Nuxt 书库
// 数据源：out/data.json（caidog 专栏） + out/fde/data.json（FDE 案例）
// 运行：node scraper/merge-archives.mjs
import fs from "node:fs/promises";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
async function readJson(p) { return JSON.parse(await fs.readFile(path.join(ROOT, p), "utf8")); }

const cai = await readJson("out/data.json");
const fde = await readJson("out/fde/data.json");

const ZERO = /[\u200B-\u200D\u2060\uFEFF\u00AD\u2061-\u2064]/g;
const ENT = {
  "&nbsp;": " ", "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot": '"',
  "&quot;": '"', "&#39;": "'", "&apos;": "'", "&mdash;": "—",
  "&ndash;": "–", "&hellip;": "…", "&#8217;": "’", "&#8220;": "“",
  "&#8221;": "”", "&#8226;": "•",
};
const decode = (s) => String(s || "").replace(/&(?:nbsp|amp|lt|gt|quot|apos|mdash|ndash|hellip|#\d+);/g, (m) => ENT[m] ?? m);
const strip = (html) =>
  decode(String(html || "").replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, ""))
    .replace(ZERO, "").replace(/\r/g, "")
    .replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();

// caidog 文章：html 是富文本，按块级标签拆成 blocks，h2/h3 标成 heading
function htmlToBlocks(html) {
  if (!html) return [];
  let h = String(html).replace(/<\/?div\b[^>]*>/gi, "");
  h = h.replace(/<\/td>/gi, " ｜ ").replace(/<\/tr>/gi, "\n");
  const re = /<(h2|h3|h4|p|li|blockquote|pre)\b[^>]*>([\s\S]*?)<\/\1>/gi;
  const out = [];
  let m, last = 0;
  while ((m = re.exec(h))) {
    const before = strip(h.slice(last, m.index));
    if (before) out.push({ text: before, type: "text", imgs: [] });
    const text = strip(m[2]);
    if (text) out.push({ text, type: /^h[234]$/i.test(m[1]) ? "heading" : "text", imgs: [] });
    last = re.lastIndex;
  }
  const tail = strip(h.slice(last));
  if (tail) out.push({ text: tail, type: "text", imgs: [] });
  if (!out.length && h.trim()) {
    for (const t of h.split(/\n{2,}/)) {
      const text = strip(t);
      if (text) out.push({ text, type: "text", imgs: [] });
    }
  }
  return out;
}

function makeBook({ id, slug, title, subtitle, sourceUrl, chapters }) {
  const cleanChapters = chapters
    .map((c, i) => ({ id: `ch-${i + 1}`, title: c.title, blocks: c.blocks.filter((b) => b.text) }))
    .filter((c) => c.blocks.length);
  return {
    id, slug, title, subtitle, sourceUrl,
    chapterCount: cleanChapters.length,
    blockCount: cleanChapters.reduce((n, c) => n + c.blocks.length, 0),
    hasContact: false,
    chapters: cleanChapters,
  };
}

// 第 10 本：AI不烧心指南（26 篇文章 → 26 章）
const col = cai.columns[0];
const bookCai = makeBook({
  id: 10,
  slug: "ai-bushaoxin-guide",
  title: col.title || "AI不烧心指南（新手）",
  subtitle: (col.description || "").replace(/\s+/g, " ").slice(0, 90),
  sourceUrl: col.url || "https://caidog.ai/column/xinran",
  chapters: col.articles.map((a) => ({
    title: a.title,
    blocks: a.html ? htmlToBlocks(a.html) : String(a.text || "").split(/\n{2,}/).map((t) => ({ text: strip(t), type: "text", imgs: [] })),
  })),
});

// 第 11 本：Datawhale FDE案例100（24 案例 → 24 章，每章 6 问）
const bookFde = makeBook({
  id: 11,
  slug: "fde-case100",
  title: fde.title || "Datawhale FDE案例100",
  subtitle: fde.subtitle || "24 个真实 AI 落地案例 · 访谈实录",
  sourceUrl: "https://www.datawhale.cn/",
  chapters: fde.articles.map((a) => ({
    title: `${a.num || ""} ${a.title}`.trim(),
    blocks: (a.sections || []).flatMap((s) => [
      { text: `${s.q} ${s.title}`.trim(), type: "heading", imgs: [] },
      ...(s.paras || []).map((p) => ({ text: strip(p), type: "text", imgs: [] })),
    ]),
  })),
});

const merged = await readJson("data/books.json");
const kept = merged.books.filter((b) => b.slug !== bookCai.slug && b.slug !== bookFde.slug);
const books = [...kept, bookCai, bookFde].map((b, i) => ({ ...b, id: i + 1 }));
const next = { ...merged, books, updatedAt: new Date().toISOString() };

for (const rel of ["data/books.json", "app/data/books.json"]) {
  await fs.writeFile(path.join(ROOT, rel), JSON.stringify(next, null, 2), "utf8");
  console.log("WROTE", rel);
}
console.log(`books: ${kept.length} + 2 = ${books.length}`);
for (const b of [bookCai, bookFde]) {
  console.log(`  #${b.id} ${b.slug} — ${b.chapterCount} 章 ${b.blockCount} 段 — ${b.title}`);
}
