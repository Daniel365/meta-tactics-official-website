/**
 * caidog.ai 专题抓取器（ego lite / ego-browser）
 * 用法: ego-browser nodejs -e "$(cat /Applications/MyProject/ai-guide/scraper/scrape.mjs)"
 *
 * 读取 scraper/config.json 中的 columns 列表，逐个专栏抓取：
 *   - 专栏标题、描述、封面、文章列表（序号/标题/链接/日期/解锁状态）
 *   - 每篇文章正文 HTML（article .article-body）+ 清理零宽水印字符
 *   - 封面/正文图片下载到 out/assets/
 * 输出 out/data.json 供 build.mjs 生成单文件 HTML。
 */
const fs = (await import("node:fs/promises")).default;
const path = (await import("node:path")).default;

const ROOT = "/Applications/MyProject/ai-guide";
const CONFIG_PATH = path.join(ROOT, "scraper/config.json");
const OUT_DIR = path.join(ROOT, "out");
const ASSETS_DIR = path.join(OUT_DIR, "assets");

const cfg = JSON.parse(await fs.readFile(CONFIG_PATH, "utf8"));
const columns = cfg.columns || [];
const opts = cfg.options || {};
await fs.mkdir(ASSETS_DIR, { recursive: true });

// 复用同一个 task space；脚本每次独立进程，需显式指定 ID（首次为 null，见 README）
const SPACE_ID = 179;
const entry = SPACE_ID === null ? undefined : (await listTaskSpaces()).find((s) => s.id === SPACE_ID);
const task = !entry
  ? await taskSpace("caidog 专题批量抓取")
  : entry.ownership === "user"
    ? await claimTaskSpace(SPACE_ID)
    : await taskSpace(SPACE_ID);
const page = (await task.pages())[0] ?? (await task.adopt((await task.tabs())[0].page));
console.log({ taskSpaceId: task.spaceId, page: page.label });

const ZERO_WIDTH_RE = /[\u200B-\u200D\u2060\uFEFF\u00AD\u034F\u180E\u061C\u115F\u1160\u17B4\u17B5\u3164\uFFA0]/g;
const clean = (s) => (s || "").replace(ZERO_WIDTH_RE, "");

async function goto(url) {
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.waitForLoadState("load").catch(() => {});
}

async function fetchColumnIndex(url) {
  await goto(url);
  return page.evaluate(() => {
    const h1 = document.querySelector("main h1, h1");
    const desc = document.querySelector("main h1 + p, article p")?.textContent?.trim() || "";
    const cover = document.querySelector('main img, img[class*="object-cover"]')?.src || "";
    const items = [...document.querySelectorAll("ol li a[href*='/column/']")].map((a, idx) => {
      const t = (a.textContent || "").trim().replace(/\s+/g, " ");
      const date = (t.match(/\d{4}-\d{2}-\d{2}/) || [])[0] || "";
      const unlocked = /已解锁/.test(t);
      const num = String(idx + 1).padStart(2, "0");
      const title = t.replace(/^\d{2}\s*/, "").replace(/已解锁/, "").replace(/\d{4}-\d{2}-\d{2}/, "").trim();
      return { num, title, href: a.href, date, unlocked };
    });
    const badge = [...document.querySelectorAll("main span, main div")].map((x) => x.textContent?.trim()).find((t) => /共\s*\d+\s*篇/.test(t || "")) || "";
    return {
      url: location.href,
      title: h1?.textContent?.trim() || "",
      description: desc,
      cover,
      countBadge: badge.slice(0, 60),
      articles: items,
    };
  });
}

async function fetchArticle(url) {
  await goto(url);
  const data = await page.evaluate(() => {
    const art = document.querySelector("article") ;
    const h1 = art?.querySelector("h1") || document.querySelector("h1");
    let date = "";
    if (art) {
      const nodes = [...art.querySelectorAll("div")];
      for (const n of nodes) {
        const t = n.textContent?.trim() || "";
        if (/更新于\s*\d{4}-\d{2}-\d{2}/.test(t) && n.children.length < 3) {
          date = (t.match(/\d{4}-\d{2}-\d{2}/) || [])[0] || "";
          break;
        }
      }
    }
    const body = art?.querySelector(".article-body") || art?.querySelector(".article-protected") || document.querySelector(".article-body");
    const notice = art?.querySelector(".article-protected > p")?.textContent?.trim() || "";
    const html = body?.innerHTML?.trim() || "";
    const text = body?.innerText?.trim() || "";
    const imgs = [...(body?.querySelectorAll("img") || [])].map((im) => ({ src: im.currentSrc || im.src || "", alt: im.getAttribute("alt") || "" })).filter((x) => x.src);
    const next = document.querySelector("a[href*='/column/']:last-of-type");
    return {
      url: location.href,
      title: h1?.textContent?.trim() || document.title.split(" · ")[0],
      date,
      notice,
      html,
      text,
      images: imgs,
    };
  });
  data.title = clean(data.title);
  data.notice = clean(data.notice);
  data.html = clean(data.html);
  data.text = clean(data.text);
  return data;
}

async function saveImage(url, name) {
  if (!opts.downloadImages || !url) return "";
  if (/^data:/.test(url)) return "";
  try {
    const res = await page.fetch(url, { saveAs: path.join(ASSETS_DIR, name), timeout: 20000 });
    return `assets/${name}`;
  } catch (e) {
    console.log("image fail", url, e.message);
    return url;
  }
}

const result = { generatedAt: new Date().toISOString(), source: "https://caidog.ai", columns: [] };

for (const colUrl of columns) {
  console.log("column:", colUrl);
  const col = await fetchColumnIndex(colUrl);
  col.title = clean(col.title);
  col.description = clean(col.description).replace(/[\r\n]+/g, " ").replace(/\s{2,}/g, " ").trim();
  const slug = (colUrl.split("/").filter(Boolean).pop() || "column").replace(/[^a-z0-9_-]/gi, "-");
  col.slug = slug;
  if (col.cover) col.coverLocal = await saveImage(col.cover, `${slug}-cover.webp`);
  const articles = [];
  for (const item of col.articles) {
    console.log("  article:", item.num, item.title);
    try {
      const a = await fetchArticle(item.href);
      a.num = item.num;
      a.sourceUrl = item.href;
      a.listDate = item.date;
      a.unlocked = item.unlocked;
      // 下载正文图片并替换路径
      for (let i = 0; i < a.images.length; i++) {
        const ext = (a.images[i].src.split("?")[0].split(".").pop() || "png").slice(0, 5);
        const name = `${slug}-${item.num || "a"}-${i + 1}.${ext}`;
        const local = await saveImage(a.images[i].src, name);
        if (local.startsWith("assets/")) {
          a.html = a.html.split(a.images[i].src).join(local);
        }
      }
      articles.push(a);
    } catch (e) {
      console.log("  article fail:", item.href, e.message);
      articles.push({ ...item, html: "", text: "", error: e.message });
    }
  }
  col.articles = articles;
  result.columns.push(col);
}

await fs.writeFile(path.join(OUT_DIR, "data.json"), JSON.stringify(result, null, 2), "utf8");
console.log("saved", path.join(OUT_DIR, "data.json"));
console.log({ spaces: task.spaceId, columns: result.columns.length, articles: result.columns.reduce((s, c) => s + c.articles.length, 0) });
