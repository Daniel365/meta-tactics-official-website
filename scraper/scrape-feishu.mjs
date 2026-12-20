// 用 ego lite 抓取飞书文档 -> data/books.raw.json
// 运行：ego-browser nodejs < /Applications/MyProject/ai-guide/scraper/scrape-feishu.mjs
import fs from "node:fs/promises";

const SPACE_ID = 580; // 复用 ego task space；失效改成 null 新建
const OUT = "/Applications/MyProject/ai-guide/data/books.raw.json";

const URLS = [
  "https://dcntdkuvhz7y.feishu.cn/wiki/ZdFwwXhwciTJ9Rk1FvdcyqMDnNe",
  "https://dcntdkuvhz7y.feishu.cn/docx/V5s6dCOX6oGre5xIT8GcSsnxnDd",
  "https://dcntdkuvhz7y.feishu.cn/wiki/NN3qwOQHRifiGNkhN18cFtOenQe",
  "https://dcntdkuvhz7y.feishu.cn/wiki/FyPNw2qhDiUCaFkWqshcqabZnZc",
  "https://dcntdkuvhz7y.feishu.cn/wiki/Ah1zwWOuHi7AsrkJzVicYVYfnSe",
  "https://dcntdkuvhz7y.feishu.cn/wiki/Ncq3wnoJ2imS2OkDEFccqAgnnA2",
  "https://dcntdkuvhz7y.feishu.cn/wiki/EgfRwCKhwi90dokXIvLcMLiMnnf",
  "https://dcntdkuvhz7y.feishu.cn/wiki/OiXlw2EHsiKfJ5kTEoccKFZpnLe",
  "https://dcntdkuvhz7y.feishu.cn/wiki/Mqrjw5gCRiOZWYk8X98c6nDQnte",
];

const entry = SPACE_ID ? (await listTaskSpaces()).find((s) => s.id === SPACE_ID) : null;
const task = !entry
  ? await taskSpace("知光飞书文档爬取")
  : entry.ownership === "user"
    ? await claimTaskSpace(SPACE_ID)
    : await taskSpace(SPACE_ID);
const page = (await task.pages())[0] ?? task.page("p1") ?? (await task.newPage());
console.log(JSON.stringify({ taskSpaceId: task.spaceId, page: page.label }));

// 在页面内累积采集：返回当前 DOM 的所有有效块（纯数据，可 JSON 序列化）
const COLLECT = () => {
  const zero = /[\u200B-\u200D\u2060\uFEFF\u00AD]/g;
  const clean = (s) => (s || "").replace(zero, "").replace(/\r/g, "").trim();
  const blocks = [];
  document.querySelectorAll("[data-block-id]").forEach((el) => {
    const type = el.getAttribute("data-block-type") || "text";
    if (["back_ref_list", "page"].includes(type)) return;
    const recordId = el.getAttribute("data-record-id") || el.getAttribute("data-block-id");
    const seq = Number(el.getAttribute("data-block-id")) || 0;
    const text = clean(el.innerText);
    const imgs = [...el.querySelectorAll("img")]
      .map((img) => img.getAttribute("src") || "")
      .filter((src) => src && !src.startsWith("data:") && !src.includes("image_size=72x72") && !src.startsWith("blob:"));
    if (!text && !imgs.length) return;
    blocks.push({ recordId, seq, type, text, imgs });
  });
  return {
    blocks,
    docTitle: clean(document.title).replace(/飞书云文档$/, "").trim(),
    h1: clean(document.querySelector("h1")?.innerText),
  };
};

const books = [];
for (let idx = 0; idx < URLS.length; idx++) {
  const url = URLS[idx];
  console.log(`[${idx + 1}/${URLS.length}] ${url}`);
  try {
    try {
      await page.goto(url, { timeout: 60000 });
      await page.waitForSelector("[data-block-id]", { timeout: 60000 });
    } catch (e) {
      // 第3篇偶发慢：重载一次
      await page.reload({ timeout: 60000 });
      await page.waitForSelector("[data-block-id]", { timeout: 60000 });
    }
    await page.waitForTimeout(1000);

    const collected = new Map();
    let stable = 0;
    for (let round = 0; round < 200; round++) {
      const snap = await page.evaluate(COLLECT);
      snap.blocks.forEach((b) => {
        const key = b.recordId;
        const prev = collected.get(key);
        // 同 key 保留文本更长的版本（图片可能后加载）
        if (!prev || b.text.length > prev.text.length || (b.imgs.length && !prev.imgs.length)) {
          collected.set(key, b);
        }
      });
      const state = await page.evaluate(() => {
        const sc = [...document.querySelectorAll("*")].find(
          (el) => el.scrollHeight > el.clientHeight + 80 && el.clientHeight > 100 &&
            ["auto", "scroll"].includes(getComputedStyle(el).overflowY)
        );
        if (!sc) return { found: false };
        sc.scrollTop += Math.max(300, Math.floor(sc.clientHeight * 0.8));
        return { found: true, sh: sc.scrollHeight, st: sc.scrollTop, ch: sc.clientHeight };
      });
      await page.waitForTimeout(220);
      if (state.found && state.st + state.ch >= state.sh - 5) {
        stable++;
        if (stable >= 3) break;
      } else {
        stable = 0;
      }
    }

    const final = await page.evaluate(COLLECT);
    const blocks = [...collected.values()].sort((a, b) => a.seq - b.seq);
    const book = {
      index: idx + 1,
      sourceUrl: url,
      url: page.url ? await page.url() : url,
      docTitle: final.docTitle,
      title: final.h1 || final.docTitle || `文档 ${idx + 1}`,
      blocks,
    };
    books.push(book);
    console.log(`  ${book.title} — ${blocks.length} blocks, ${blocks.reduce((n, b) => n + b.text.length, 0)} chars`);
  } catch (err) {
    console.error(`  ERROR ${url}: ${err.message}`);
    books.push({ index: idx + 1, sourceUrl: url, title: `文档 ${idx + 1}`, blocks: [], error: err.message });
  }
}

await fs.writeFile(OUT, JSON.stringify({ scrapedAt: new Date().toISOString(), books }, null, 2), "utf8");
console.log(`WROTE ${OUT}`);
