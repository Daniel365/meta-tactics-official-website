import fs from "node:fs/promises";
import path from "node:path";

const ROOT = "/Applications/MyProject/ai-guide";
const SRC = path.join(ROOT, "scraper/fde_case100.txt");
const OUTDIR = path.join(ROOT, "out/fde");

// 目录：书内起始页码（书内页码 + 1 = PDF 页码；每个案例封面页无文字）
const CASES = [
  { num: "NO.1",  title: "从师徒带教到AI辅助培训：FDE用AI破解制造业经验传承难题", start: 6 },
  { num: "NO.2",  title: "从人工审材料到自动化办件：FDE用AI提升车管所网办效率", start: 14 },
  { num: "NO.3",  title: "从案头工作到智能协作：FDE用AI优化诉讼律师的案件处理能力", start: 24 },
  { num: "NO.4",  title: "从人工研判到智能调度：FDE用AI重构城市规划研判流程", start: 33 },
  { num: "NO.5",  title: "从大海捞针到全链路提效：FDE用AI重构TikTok达人建联与履约", start: 46 },
  { num: "NO.6",  title: "从经验装车到智能规划：FDE用AI优化跨境物流装载效率", start: 55 },
  { num: "NO.7",  title: "从个人提效到组织能力：FDE用AI推动企业研发转型", start: 67 },
  { num: "NO.8",  title: "从物料难找到精准定位：FDE用AI减少工业企业采购浪费", start: 76 },
  { num: "NO.9",  title: "从“表哥表姐”到智能执行：FDE用AI重构央国企财务流程效率", start: 86 },
  { num: "NO.10", title: "从人工核对到智能对账：FDE用AI让线下零售对账又快又准", start: 95 },
  { num: "NO.11", title: "从文件散乱到随取随用：FDE用AI帮外贸企业把资料变成可用资产", start: 105 },
  { num: "NO.12", title: "从人工盯图到公司级生产：FDE用AI重塑鞋服电商素材工作流", start: 118 },
  { num: "NO.13", title: "从纸质流程到数据驱动：FDE用AI推动传统消防维保企业数字化转型", start: 128 },
  { num: "NO.14", title: "从技术交付到业务自驱：FDE用AI推动国企工作流程真正落地", start: 135 },
  { num: "NO.15", title: "从经验写稿到稳定量产：FDE用AI重构本地生活短视频内容生产", start: 145 },
  { num: "NO.16", title: "从人工分析到分钟级洞察：FDE用AI重构电信网络数据分析", start: 157 },
  { num: "NO.17", title: "从老师傅报价到AI深度协同：FDE用AI重构非标制造售前链路", start: 165 },
  { num: "NO.18", title: "从纸质台账到AI经营：一家生物科技上市公司的0帧起手数智化", start: 177 },
  { num: "NO.19", title: "从人工排队到审核前置：FDE用AI重构消费品研发协同与包装审核", start: 185 },
  { num: "NO.20", title: "从看不清订单到看清经营：FDE用AI让制造企业的经营流程更透明", start: 196 },
  { num: "NO.21", title: "从人工绘图到智能协作：FDE用AI重塑建筑图纸交付流程", start: 206 },
  { num: "NO.22", title: "从库存割裂到业务联动：FDE用AI打通跨境电商的库存、补货与广告决策", start: 215 },
  { num: "NO.23", title: "从老板报价到长尾承接：FDE用AI打通工程租赁获客与报价", start: 225 },
  { num: "NO.24", title: "从发货到动销：FDE用AI打通跨境快消的海外数据断层", start: 233 },
];

const text = await fs.readFile(SRC, "utf8");
const pageParts = text.split(/===== PAGE (\d+) =====/);
const pages = {}; // pdf页码 -> 行数组
for (let i = 1; i < pageParts.length; i += 2) {
  const n = Number(pageParts[i]);
  const body = pageParts[i + 1] || "";
  pages[n] = body.split("\n").map(l => l.trim()).filter(Boolean);
}

function cleanLines(arr) {
  return arr.filter(l => l !== "[NO TEXT]" && !/^\d+\/243$/.test(l));
}

// Q 标题跨行合并：从 Q 行起，直到累计文本以「？」结尾
function parseSections(lines) {
  const L = cleanLines(lines);
  const sections = [];
  let i = 0;
  while (i < L.length) {
    const m = L[i].match(/^Q(\d+)[：:]\s*(.*)$/);
    if (!m) { i++; continue; }
    let title = m[2];
    i++;
    while (i < L.length && !/[？?]$/.test(title)) { title += L[i]; i++; }
    const bodyLines = [];
    while (i < L.length && !/^Q\d+[：:]/.test(L[i])) { bodyLines.push(L[i]); i++; }
    // 正文合并成段：语义标记处另起段
    const paras = [];
    let cur = "";
    for (const line of bodyLines) {
      const isMark = /^(第[一二三四五六七八九十]+[步，、]|首先[，,]|其次[，,]|另外[，,]|最后[，,]|图\s*\d|Q\d)/.test(line);
      if (isMark || /[：:]$/.test(cur)) {
        if (cur) paras.push(cur);
        cur = line;
      } else {
        cur += line;
      }
    }
    if (cur) paras.push(cur);
    sections.push({ q: "Q" + m[1], title, paras });
  }
  return sections;
}

const articles = CASES.map((c, idx) => {
  const pdfStart = c.start + 1;
  const pdfEnd = idx + 1 < CASES.length ? CASES[idx + 1].start : 244;
  const lines = [];
  for (let p = pdfStart; p <= pdfEnd; p++) if (pages[p]) lines.push(...pages[p]);
  const sections = parseSections(lines);
  return {
    num: c.num,
    title: c.title,
    bookPage: c.start,
    pdfStart,
    pdfEnd,
    chars: sections.reduce((n, s) => n + s.title.length + s.paras.reduce((a, p) => a + p.length, 0), 0),
    sections,
  };
});

// 前言（PDF 2-4）
const introLines = cleanLines([...(pages[2] || []), ...(pages[3] || []), ...(pages[4] || [])])
  .filter(l => !l.startsWith("（ 本案例集"));
const introParas = [];
let icur = "";
for (const line of introLines) {
  if (/^(AI开始真正走进企业|Datawhale|2026年)/.test(line) || /[：:]$/.test(icur)) {
    if (icur) introParas.push(icur);
    icur = line;
  } else icur += line;
}
if (icur) introParas.push(icur);

const data = {
  title: "Datawhale FDE案例100",
  subtitle: "24 个真实 AI 落地案例 · 访谈实录",
  generatedAt: new Date().toISOString(),
  source: "Datawhale FDE案例100（2026-09-06）",
  intro: introParas,
  articles,
};

await fs.mkdir(OUTDIR, { recursive: true });
await fs.writeFile(path.join(OUTDIR, "data.json"), JSON.stringify(data, null, 2), "utf8");

// ---- HTML（飞书文档风格，复用 caidog 专题的交互，已修复点击滚动） ----
const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const tocHtml = articles.map((a, i) =>
  `<li><a href="#a${i}" data-toc="${i}"><span class="toc-num">${esc(a.num)}</span><span class="toc-title">${esc(a.title)}</span></a></li>`
).join("");

const bodyHtml = articles.map((a, i) => {
  const secs = a.sections.map(s =>
    `<div class="qa"><h3><span class="q-badge">${esc(s.q)}</span>${esc(s.title)}</h3>${s.paras.map(p => `<p>${esc(p)}</p>`).join("")}</div>`
  ).join("\n");
  return `<article class="article" id="a${i}" data-article="${i}">
  <div class="meta"><span class="num">${esc(a.num)}</span><h2>${esc(a.title)}</h2><time>书内 P${a.bookPage}</time></div>
  <div class="body">${secs || '<p class="empty">暂无正文</p>'}</div>
  <div class="art-foot">PDF 第 ${a.pdfStart}–${a.pdfEnd} 页 · ${a.sections.length} 个问答 · ${a.chars} 字</div>
</article>`;
}).join("\n");

const introHtml = data.intro.map(p => `<p>${esc(p)}</p>`).join("");

const html = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(data.title)} - ${esc(data.subtitle)}</title>
<style>
:root{--bg:#fff;--fg:#1f2329;--muted:#8f959e;--line:#e5e6eb;--accent:#3370ff;--hover:#f2f3f5;--card:#fff;--side:#f7f8fa;--side-w:300px}
*{box-sizing:border-box}html{scroll-behavior:smooth}body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.8 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif}
.layout{display:flex;min-height:100vh}
.sidebar{position:sticky;top:0;height:100vh;width:var(--side-w);flex:none;background:var(--side);border-right:1px solid var(--line);display:flex;flex-direction:column;z-index:5}
.side-head{padding:18px 20px 12px;border-bottom:1px solid var(--line)}
.side-head b{font-size:16px;display:block}.side-head .sub{color:var(--muted);font-size:12px;margin-top:2px}
.side-search{margin-top:12px;position:relative}.side-search input{width:100%;border:1px solid var(--line);background:#fff;border-radius:8px;padding:7px 10px 7px 30px;font-size:13px;outline:none}.side-search input:focus{border-color:var(--accent)}.side-search::before{content:'⌕';position:absolute;left:10px;top:50%;transform:translateY(-50%);color:var(--muted);font-size:16px}
.side-nav{flex:1;overflow-y:auto;padding:12px 10px 24px}
.toc-group{margin-bottom:18px}.toc-group-head{padding:6px 10px;font-size:13px;font-weight:600;color:#4e5969;display:flex;justify-content:space-between;align-items:center}
.toc-count{font-weight:400;color:var(--muted);font-size:12px;background:#e8eaed;border-radius:10px;padding:0 7px}
.toc-group ol{list-style:none;margin:4px 0 0;padding:0}
.toc-group li{margin:1px 0}.toc-group a{display:flex;gap:8px;align-items:baseline;padding:6px 10px;border-radius:6px;color:#4e5969;text-decoration:none;font-size:13px;line-height:1.5;transition:background .12s,color .12s}
.toc-group a:hover{background:#eceef1}.toc-group a.active{background:#e8f0ff;color:var(--accent);font-weight:600}
.toc-num{flex:none;color:var(--muted);font:11px ui-monospace,Menlo,Consolas,monospace;font-variant-numeric:tabular-nums;padding-top:2px}.toc-group a.active .toc-num{color:var(--accent)}
.toc-title{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.side-foot{border-top:1px solid var(--line);padding:10px 20px;font-size:12px;color:var(--muted)}
.side-foot a{color:var(--muted);text-decoration:none}.side-foot a:hover{color:var(--accent)}
.main{flex:1;min-width:0;padding:0 40px 100px}.doc{max-width:820px;margin:0 auto}
.doc-head{padding:36px 0 24px;border-bottom:1px solid var(--line)}.doc-head h1{font-size:32px;margin:0 0 8px;letter-spacing:-.01em}.doc-head .lead{color:#5c6370;font-size:15px;margin:0}
.intro{padding:20px 0 28px;border-bottom:1px solid var(--line);color:#3f4650}.intro p{margin:10px 0}
.article{padding:30px 0 26px;border-bottom:1px solid var(--line);scroll-margin-top:24px}
.meta{display:flex;gap:12px;align-items:baseline;margin-bottom:18px;flex-wrap:wrap}
.meta .num{font:600 12px ui-monospace,Menlo,Consolas,monospace;color:var(--accent);background:#e8f0ff;border-radius:4px;padding:2px 7px}.meta h2{font-size:22px;margin:0;flex:1;line-height:1.5;letter-spacing:-.01em}.meta time{color:var(--muted);font-size:12px;white-space:nowrap}
.body{color:#272c34}
.qa{margin:22px 0 30px}.qa h3{font-size:16px;margin:0 0 12px;line-height:1.6;padding-bottom:8px;border-bottom:1px solid var(--line);color:#1f2329;font-weight:600}
.q-badge{display:inline-block;font:600 11px ui-monospace,Menlo,Consolas,monospace;color:var(--accent);background:#e8f0ff;border-radius:4px;padding:2px 7px;margin-right:9px;vertical-align:1px}
.body p{margin:12px 0}.body strong{font-weight:700}
.body code{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:.9em;background:#f2f3f5;color:#c92a2a;padding:1px 5px;border-radius:4px}
.empty{color:var(--muted)}
.art-foot{margin-top:18px;font-size:12px;color:var(--muted)}
.to-top{position:fixed;right:24px;bottom:24px;width:40px;height:40px;border-radius:10px;border:1px solid var(--line);background:#fff;color:#4e5969;cursor:pointer;font-size:17px;box-shadow:0 4px 16px rgba(0,0,0,.08)}
@media(max-width:900px){:root{--side-w:250px}.main{padding:0 24px 80px}}
@media(max-width:680px){.layout{display:block}.sidebar{position:relative;width:100%;height:auto;max-height:42vh;border-right:none;border-bottom:1px solid var(--line)}.side-nav{max-height:30vh}.main{padding:0 20px 60px}.meta h2{font-size:18px}.doc-head h1{font-size:26px}}
@media print{.sidebar,.to-top{display:none}.layout{display:block}.main{padding:0}.article{break-inside:avoid;page-break-inside:avoid;border:none;padding:16px 0}body{background:#fff}}
</style></head><body>
<div class="layout">
<aside class="sidebar">
  <div class="side-head"><b>${esc(data.title)}</b><div class="sub">${esc(data.subtitle)}</div>
    <div class="side-search"><input id="tocSearch" type="search" placeholder="搜索案例…" autocomplete="off"></div>
  </div>
  <nav class="side-nav" id="tocNav"><div class="toc-group"><div class="toc-group-head">案例目录<span class="toc-count">${articles.length}</span></div><ol>${tocHtml}</ol></div></nav>
  <div class="side-foot">${esc(data.source)} · <a href="data.json">data.json</a></div>
</aside>
<main class="main"><div class="doc">
  <div class="doc-head"><h1>${esc(data.title)}</h1><p class="lead">${esc(data.subtitle)} · 按 FDE 姓名首字母排序 · 全文收录 24 个案例、六问访谈实录</p></div>
  <div class="intro">${introHtml}</div>
  ${bodyHtml}
</div></main>
</div>
<button class="to-top" onclick="scrollTo({top:0,behavior:'smooth'})" title="回到顶部">↑</button>
<script>
(function(){
  var nav=document.getElementById('tocNav');
  var pairs=[].slice.call(document.querySelectorAll('.toc-group a')).map(function(a){return {a:a,art:document.querySelector(a.getAttribute('href'))}}).filter(function(p){return !!p.art});
  var lockUntil=0, curActive=null;
  function setActive(a){if(curActive===a)return;if(curActive)curActive.classList.remove('active');curActive=a||null;if(a)a.classList.add('active')}
  function reveal(a){if(!a)return;var nr=nav.getBoundingClientRect(),ar=a.getBoundingClientRect();if(ar.top<nr.top+8)nav.scrollTop+=ar.top-nr.top-8;else if(ar.bottom>nr.bottom-8)nav.scrollTop+=ar.bottom-nr.bottom+8}
  pairs.forEach(function(p){p.a.addEventListener('click',function(ev){
    ev.preventDefault();lockUntil=Date.now()+500;setActive(p.a);reveal(p.a);
    history.replaceState(null,'',p.a.getAttribute('href'));
    window.scrollTo({top:p.art.getBoundingClientRect().top+window.scrollY-24,behavior:'instant'});
  })});
  var ticking=false;
  function onScroll(){if(ticking)return;ticking=true;requestAnimationFrame(function(){
    if(Date.now()>=lockUntil){var found=null;for(var i=0;i<pairs.length;i++){if(pairs[i].art.getBoundingClientRect().top<=80)found=pairs[i].a;else break}setActive(found);if(found)reveal(found)}
    ticking=false})}
  window.addEventListener('scroll',onScroll,{passive:true});onScroll();
  var q=document.getElementById('tocSearch');
  q.addEventListener('input',function(){var v=q.value.trim().toLowerCase();pairs.forEach(function(p){var t=(p.a.textContent||'').toLowerCase();p.a.parentElement.style.display=!v||t.indexOf(v)>-1?'':'none'})});
})();
</script>
</body></html>`;

await fs.writeFile(path.join(OUTDIR, "index.html"), html, "utf8");
console.log("articles:", articles.length);
articles.forEach(a => console.log(`  ${a.num} | sections=${a.sections.length} | chars=${a.chars} | PDF ${a.pdfStart}-${a.pdfEnd}`));
console.log("intro paras:", introParas.length, "chars:", data.intro.join("").length);
console.log("saved", path.join(OUTDIR, "index.html"), html.length, "bytes");
