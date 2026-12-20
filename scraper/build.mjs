import fs from "node:fs/promises";
import path from "node:path";

const ROOT = "/Applications/MyProject/ai-guide";
const cai = JSON.parse(await fs.readFile(path.join(ROOT, "out/data.json"), "utf8"));
const fde = JSON.parse(await fs.readFile(path.join(ROOT, "out/fde/data.json"), "utf8"));

const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// 把中文长段按句拆成 2-4 句、<=140 字的短段（taste: 段落不超过 5 行）
function splitParas(text) {
  const s = String(text || "").trim();
  if (s.length <= 140) return [s];
  const sents = s.match(/[^。！？；]+[。！？；]+|[^。！？；]+$/g) || [s];
  const out = [];
  let cur = "", n = 0;
  for (const sn of sents) {
    if (cur && (cur.length + sn.length > 140 || n >= 4)) { out.push(cur); cur = ""; n = 0; }
    cur += sn; n++;
  }
  if (cur) out.push(cur);
  return out;
}

/* ---------- 章节一：AI不烧心指南（caidog） ---------- */
function caiArticle(a, i, colIdx) {
  const id = `c${colIdx}-a${i}`;
  return `<article class="doc-article" id="${id}" data-article="${i}">
  <div class="art-head"><span class="art-num">${esc(a.num)}</span>
    <h3>${esc(a.title)}</h3>
    <time>${esc(a.date || a.listDate || "")}</time></div>
  <div class="prose">${a.html || `<p class="empty">${a.error ? "抓取失败：" + esc(a.error) : "暂无正文"}</p>`}</div>
  <div class="art-foot"><span>原文 · ${esc(a.sourceUrl || a.url || "")}</span>
    <a href="${esc(a.sourceUrl || a.url || "")}" target="_blank" rel="noopener">查看原文 <span aria-hidden="true">↗</span></a></div>
</article>`;
}

function caiPane() {
  const col = cai.columns[0];
  const toc = col.articles.map((a, j) =>
    `<li><a href="#c0-a${j}" data-toc="0-${j}"><span class="toc-num">${esc(a.num)}</span><span class="toc-title">${esc(a.title)}</span></a></li>`).join("");
  const arts = col.articles.map((a, j) => caiArticle(a, j, 0)).join("\n");
  return `<section class="layout" data-pane="cai" id="pane-cai">
  <aside class="sidebar">
    <div class="side-head"><div class="side-eyebrow">专题存档</div><b>${esc(col.title)}</b>
      <div class="side-sub">${col.articles.length} 篇 · 知乎专栏</div>
      <div class="side-search"><input type="search" placeholder="搜索目录…" aria-label="搜索目录" autocomplete="off"></div>
    </div>
    <nav class="toc" aria-label="文章目录"><div class="toc-group"><div class="toc-group-head">全部文章 <span class="toc-count">${col.articles.length}</span></div><ol>${toc}</ol></div></nav>
    <div class="side-foot">${esc(new Date(cai.generatedAt).toLocaleString("zh-CN"))} · <a href="data.json">data.json</a></div>
  </aside>
  <main class="main"><div class="doc">
    <header class="doc-head"><div class="eyebrow">新手指南</div><h1>${esc(col.title)}</h1>
      <p class="lead">${esc(col.description)}</p>
      <div class="doc-meta"><span>${col.articles.length} 篇</span><a href="${esc(col.url)}" target="_blank" rel="noopener">来源：caidog.ai <span aria-hidden="true">↗</span></a></div>
    </header>
    ${arts}
  </div></main>
</section>`;
}

/* ---------- 章节二：FDE案例100 ---------- */
function fdeArticle(a, i) {
  const secs = a.sections.map((s) => {
    const paras = s.paras.flatMap(splitParas).map((p) => `<p>${esc(p)}</p>`).join("");
    return `<div class="qa"><h4><span class="q-badge">${esc(s.q)}</span>${esc(s.title)}</h4>${paras}</div>`;
  }).join("\n");
  return `<article class="doc-article" id="f-a${i}" data-article="${i}">
  <div class="art-head"><span class="art-num">${esc(a.num)}</span>
    <h3>${esc(a.title)}</h3>
    <time>书内 P${a.bookPage}</time></div>
  <div class="prose">${secs || '<p class="empty">暂无正文</p>'}</div>
  <div class="art-foot"><span>六问访谈 · ${a.sections.length} 节 · PDF ${a.pdfStart}–${a.pdfEnd} 页</span></div>
</article>`;
}

function fdePane() {
  const toc = fde.articles.map((a, i) =>
    `<li><a href="#f-a${i}" data-toc="f-${i}"><span class="toc-num">${esc(a.num.replace("NO.", ""))}</span><span class="toc-title">${esc(a.title)}</span></a></li>`).join("");
  const arts = fde.articles.map((a, i) => fdeArticle(a, i)).join("\n");
  const intro = fde.intro.map((p) => `<p>${esc(p)}</p>`).join("");
  return `<section class="layout" data-pane="fde" id="pane-fde" hidden>
  <aside class="sidebar">
    <div class="side-head"><div class="side-eyebrow">案例集</div><b>${esc(fde.title)}</b>
      <div class="side-sub">${fde.articles.length} 个案例 · 六问访谈</div>
      <div class="side-search"><input type="search" placeholder="搜索案例…" aria-label="搜索案例" autocomplete="off"></div>
    </div>
    <nav class="toc" aria-label="案例目录"><div class="toc-group"><div class="toc-group-head">案例目录 <span class="toc-count">${fde.articles.length}</span></div><ol>${toc}</ol></div></nav>
    <div class="side-foot">${esc(fde.source)} · <a href="fde/data.json">data.json</a></div>
  </aside>
  <main class="main"><div class="doc">
    <header class="doc-head"><div class="eyebrow">企业 AI 落地实录</div><h1>${esc(fde.title)}</h1>
      <p class="lead">${esc(fde.subtitle)} · 按 FDE 姓名首字母排序</p>
      <div class="doc-meta"><span>${fde.articles.length} 个案例</span><span>144 个问答</span><span>${esc(fde.source)}</span></div>
    </header>
    <div class="prose intro">${intro}</div>
    ${arts}
  </div></main>
</section>`;
}

/* ---------- 样式：taste 排版系统原则（token / 字体比例 / measure / 间距 / motion） ---------- */
const css = `
:root{
  --bg:#fcfbfa; --surface:#f4f2ef; --ink:#1c1917; --muted:#6b6560; --accent:#0f6f66; --accent-ink:#fff;
  --line:rgba(28,25,23,.12); --line-soft:rgba(28,25,23,.07);
  --side-w:296px; --measure:70ch;
  --font-display:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif;
  --font-text:var(--font-display); --font-mono:ui-monospace,"SFMono-Regular",Menlo,Consolas,monospace;
  --t-h1:clamp(32px,calc(2.6vw + 18px),52px); --t-h2:clamp(24px,calc(1.4vw + 18px),34px);
  --t-h3:clamp(19px,calc(.9vw + 15px),24px); --t-h4:17px; --t-lead:clamp(16px,calc(.6vw + 14px),19px);
  --t-body:16px; --t-small:14px; --t-label:13px;
  --s1:4px;--s2:8px;--s3:12px;--s4:16px;--s5:24px;--s6:32px;--s7:48px;--s8:64px;
  --ease:cubic-bezier(.2,.8,.2,1); --dur:180ms;
}
*,*::before,*::after{box-sizing:border-box}
html{scroll-behavior:smooth}
body{margin:0;background:var(--bg);color:var(--ink);font-family:var(--font-text);font-size:var(--t-body);line-height:1.75;-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility}
a{color:var(--accent);text-decoration:none}
button,input{font:inherit}
:focus-visible{outline:2px solid var(--accent);outline-offset:2px;border-radius:4px}

/* 顶部章节切换 */
.chapters{position:sticky;top:0;z-index:20;display:flex;align-items:center;gap:var(--s5);height:60px;padding:0 var(--s6);background:rgba(252,251,250,.9);backdrop-filter:saturate(1.4) blur(12px);border-bottom:1px solid var(--line)}
.brand{display:flex;align-items:center;gap:10px;font-weight:600;letter-spacing:-.01em;white-space:nowrap}
.brand .mark{width:22px;height:22px;border-radius:6px;background:var(--ink);display:grid;place-items:center;color:var(--bg);font-size:12px;font-weight:700}
.brand .sep{color:var(--line);font-weight:400}
.tabbar{display:flex;gap:var(--s1);margin-left:auto;background:var(--surface);border:1px solid var(--line);border-radius:10px;padding:4px}
.tab{border:0;background:transparent;color:var(--muted);padding:8px 16px;border-radius:7px;cursor:pointer;font-size:var(--t-small);font-weight:500;white-space:nowrap;transition:background var(--dur) var(--ease),color var(--dur) var(--ease),transform var(--dur) var(--ease)}
.tab:hover{color:var(--ink)}
.tab[aria-selected="true"]{background:var(--bg);color:var(--ink);box-shadow:0 1px 3px var(--line);font-weight:600}
.tab:active{transform:translateY(1px)}

.layout{display:flex;min-height:calc(100vh - 60px)}
.layout[hidden]{display:none}
.sidebar{position:sticky;top:60px;align-self:flex-start;height:calc(100vh - 60px);width:var(--side-w);flex:none;background:var(--surface);border-right:1px solid var(--line);display:flex;flex-direction:column}
.side-head{padding:26px 24px 18px;border-bottom:1px solid var(--line)}
.side-eyebrow{font-size:var(--t-label);color:var(--accent);font-weight:600;margin-bottom:10px}
.side-head b{display:block;font-size:18px;line-height:1.4;letter-spacing:-.01em}
.side-sub{color:var(--muted);font-size:var(--t-small);margin-top:6px}
.side-search{margin-top:18px;position:relative}
.side-search input{width:100%;border:1px solid var(--line);background:var(--bg);border-radius:8px;padding:9px 12px 9px 34px;font-size:var(--t-small);outline:none;transition:border-color var(--dur) var(--ease)}
.side-search input:focus{border-color:var(--accent)}
.side-search::before{content:"⌕";position:absolute;left:12px;top:50%;transform:translateY(-50%);color:var(--muted);font-size:18px;line-height:1}
.toc{flex:1;overflow-y:auto;padding:16px 12px 28px;scrollbar-width:thin}
.toc-group-head{padding:6px 12px 10px;font-size:var(--t-label);font-weight:600;color:var(--muted);display:flex;justify-content:space-between;align-items:center}
.toc-count{font-weight:500;background:var(--bg);border:1px solid var(--line);border-radius:20px;padding:1px 8px;font-size:11px}
.toc ol{list-style:none;margin:0;padding:0}
.toc li{margin:1px 0}
.toc a{display:flex;gap:10px;align-items:baseline;padding:8px 12px;border-radius:8px;color:var(--muted);font-size:var(--t-small);line-height:1.5;transition:background var(--dur) var(--ease),color var(--dur) var(--ease)}
.toc a:hover{background:var(--line-soft);color:var(--ink)}
.toc a.active{background:color-mix(in srgb,var(--accent) 10%,transparent);color:var(--accent);font-weight:600}
.toc-num{flex:none;color:var(--muted);font:500 11px var(--font-mono);font-variant-numeric:tabular-nums;min-width:20px;padding-top:2px}
.toc a.active .toc-num{color:var(--accent)}
.toc-title{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.side-foot{border-top:1px solid var(--line);padding:14px 24px;font-size:12px;color:var(--muted);line-height:1.5}
.side-foot a{color:var(--muted)}.side-foot a:hover{color:var(--accent)}

.main{flex:1;min-width:0;padding:0 clamp(24px,5vw,72px) 120px}
.doc{max-width:var(--measure);margin:0 auto}
.doc-head{padding:72px 0 40px;border-bottom:1px solid var(--line);margin-bottom:8px}
.eyebrow{font-size:var(--t-label);font-weight:600;color:var(--accent);letter-spacing:.02em;margin-bottom:16px}
.doc-head h1{font-size:var(--t-h1);font-weight:600;line-height:1.15;letter-spacing:-.025em;margin:0 0 20px}
.lead{font-size:var(--t-lead);line-height:1.7;color:var(--muted);margin:0 0 24px;max-width:62ch}
.doc-meta{display:flex;flex-wrap:wrap;gap:8px 20px;font-size:var(--t-small);color:var(--muted)}
.doc-meta span::after{content:"·";margin-left:20px;color:var(--line)}
.doc-meta span:last-child::after{content:none}
.doc-meta a{color:var(--muted)}.doc-meta a:hover{color:var(--accent)}

.doc-article{padding:48px 0 44px;border-bottom:1px solid var(--line);scroll-margin-top:80px}
.art-head{display:flex;gap:14px;align-items:baseline;flex-wrap:wrap;margin-bottom:28px}
.art-num{flex:none;font:600 12px var(--font-mono);color:var(--accent);background:color-mix(in srgb,var(--accent) 9%,transparent);border-radius:5px;padding:3px 8px}
.art-head h3{font-size:var(--t-h3);font-weight:600;line-height:1.4;letter-spacing:-.015em;margin:0;flex:1 1 300px}
.art-head time{color:var(--muted);font-size:var(--t-small);white-space:nowrap}

.prose{color:var(--ink);max-width:var(--measure)}
.prose p{margin:0 0 20px;line-height:1.85}
.prose strong{font-weight:650}
.prose h2,.prose h3{font-size:var(--t-h3);font-weight:600;line-height:1.4;letter-spacing:-.015em;margin:40px 0 16px}
.prose ul,.prose ol{padding-left:1.4em;margin:0 0 20px}
.prose li{margin:8px 0;line-height:1.8}
.prose a{text-decoration:underline;text-underline-offset:3px;text-decoration-color:var(--line);transition:text-decoration-color var(--dur) var(--ease)}
.prose a:hover{text-decoration-color:var(--accent)}
.prose code{font-family:var(--font-mono);font-size:.88em;background:var(--surface);color:#9f3a2f;padding:2px 6px;border-radius:5px;white-space:break-spaces}
.prose pre{background:#1c1917;color:#e7e5e4;padding:20px 24px;border-radius:12px;overflow:auto;font:13px/1.75 var(--font-mono);margin:0 0 24px}
.prose pre code{background:none;color:inherit;padding:0;font-size:inherit}
.prose blockquote{margin:0 0 24px;padding:4px 0 4px 20px;border-left:2px solid var(--accent);color:var(--muted)}
.prose img{max-width:100%;height:auto;border-radius:12px;display:block;margin:0 0 24px}
.prose table{border-collapse:collapse;width:100%;margin:0 0 28px;font-size:var(--t-small)}
.prose th,.prose td{border:1px solid var(--line);padding:11px 14px;text-align:left;vertical-align:top;line-height:1.6}
.prose th{background:var(--surface);font-weight:600}
.table-scroll{overflow-x:auto;margin:0 0 28px}
.table-scroll table{margin:0}
.empty{color:var(--muted)}

.qa{margin:0 0 34px}
.qa h4{font-size:var(--t-h4);font-weight:600;line-height:1.6;margin:0 0 16px;letter-spacing:-.01em}
.q-badge{display:inline-block;font:600 11px var(--font-mono);color:var(--accent);background:color-mix(in srgb,var(--accent) 9%,transparent);border-radius:5px;padding:3px 8px;margin-right:10px;vertical-align:1px}
.intro{padding:8px 0 32px;border-bottom:1px solid var(--line);margin-bottom:0}
.intro p{color:var(--muted)}

.art-foot{margin-top:24px;padding-top:16px;border-top:1px solid var(--line-soft);display:flex;justify-content:space-between;gap:16px;align-items:center;font-size:var(--t-small);color:var(--muted)}
.art-foot span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.art-foot a{flex:none;font-weight:500;transition:transform var(--dur) var(--ease)}
.art-foot a:hover{transform:translateX(2px)}

.to-top{position:fixed;right:24px;bottom:24px;width:44px;height:44px;border-radius:12px;border:1px solid var(--line);background:var(--bg);color:var(--ink);cursor:pointer;font-size:18px;box-shadow:0 4px 16px var(--line);opacity:0;pointer-events:none;transition:opacity var(--dur) var(--ease),transform var(--dur) var(--ease)}
.to-top.show{opacity:1;pointer-events:auto}
.to-top:hover{transform:translateY(-2px)}
.to-top:active{transform:translateY(0)}

@media(max-width:900px){:root{--side-w:248px}.main{padding:0 28px 96px}.chapters{padding:0 20px;gap:16px}}
@media(max-width:680px){
  .chapters{height:auto;min-height:56px;flex-wrap:wrap;gap:10px;padding:10px 16px}
  .brand{font-size:14px}.tabbar{margin-left:0;width:100%}.tab{flex:1;text-align:center;padding:8px 6px}
  .layout{display:block}
  .sidebar{position:relative;top:0;height:auto;width:100%;border-right:0;border-bottom:1px solid var(--line)}
  .side-head{padding:18px 20px 14px}.toc{max-height:34vh}.side-foot{display:none}
  .main{padding:0 20px 72px}.doc-head{padding:44px 0 30px}
  .doc-article{padding:36px 0 32px;scroll-margin-top:120px}
  .art-head h3{flex-basis:100%}
  .prose table{font-size:13px}.prose th,.prose td{padding:8px 10px}
  .art-foot span{display:none}
}
@media(prefers-reduced-motion:reduce){html{scroll-behavior:auto}*,*::before,*::after{animation-duration:.01ms!important;transition-duration:.01ms!important}}
@media print{.chapters,.sidebar,.to-top,.art-foot a{display:none}.layout{display:block}.main{padding:0}.doc-article{break-inside:avoid;page-break-inside:avoid;border:none;padding:16px 0}body{background:#fff}}
`;

/* ---------- 交互：章节切换 + 每 pane 独立目录高亮/搜索/点击 ---------- */
const js = `
(function(){
  var tabs=[].slice.call(document.querySelectorAll('.tab'));
  var panes=[].slice.call(document.querySelectorAll('.layout'));
  function activate(name,push){
    tabs.forEach(function(t){t.setAttribute('aria-selected',String(t.dataset.pane===name))});
    panes.forEach(function(p){p.hidden=p.dataset.pane!==name});
    if(push)history.replaceState(null,'','#'+name);
    var p=panes.filter(function(x){x.dataset.pane===name})[0];
    if(p){var t=p.querySelector('.toc a.active');window.scrollTo({top:t?t.getBoundingClientRect().top+window.scrollY-80:0,behavior:'instant'})}
  }
  tabs.forEach(function(t){t.addEventListener('click',function(){activate(t.dataset.pane,true)})});

  panes.forEach(function(pane){
    var nav=pane.querySelector('.toc'), q=pane.querySelector('.side-search input');
    if(!nav)return;
    var pairs=[].slice.call(nav.querySelectorAll('a')).map(function(a){return {a:a,art:document.getElementById(a.getAttribute('href').slice(1))}}).filter(function(x){return !!x.art});
    var lockUntil=0,cur=null;
    function setActive(a){if(cur===a)return;if(cur)cur.classList.remove('active');cur=a||null;if(a)a.classList.add('active')}
    function reveal(a){if(!a)return;var nr=nav.getBoundingClientRect(),ar=a.getBoundingClientRect();if(ar.top<nr.top+8)nav.scrollTop+=ar.top-nr.top-8;else if(ar.bottom>nr.bottom-8)nav.scrollTop+=ar.bottom-nr.bottom+8}
    pairs.forEach(function(x){x.a.addEventListener('click',function(ev){
      ev.preventDefault();lockUntil=Date.now()+500;setActive(x.a);reveal(x.a);
      history.replaceState(null,'',x.a.getAttribute('href'));
      window.scrollTo({top:x.art.getBoundingClientRect().top+window.scrollY-80,behavior:'instant'});
    })});
    var tick=false;
    function onScroll(){if(pane.hidden||tick)return;tick=true;requestAnimationFrame(function(){
      if(Date.now()>=lockUntil){var f=null;for(var i=0;i<pairs.length;i++){if(pairs[i].art.getBoundingClientRect().top<=110)f=pairs[i].a;else break}setActive(f);if(f)reveal(f)}
      tick=false})}
    window.addEventListener('scroll',onScroll,{passive:true});
    q.addEventListener('input',function(){var v=q.value.trim().toLowerCase();pairs.forEach(function(x){var t=(x.a.textContent||'').toLowerCase();x.a.parentElement.style.display=!v||t.indexOf(v)>-1?'':'none'})});
    pane.__onScroll=onScroll;
  });

  var topBtn=document.getElementById('toTop');
  window.addEventListener('scroll',function(){topBtn.classList.toggle('show',window.scrollY>600)},{passive:true});
  topBtn.addEventListener('click',function(){window.scrollTo({top:0,behavior:'smooth'})});

  var hash=location.hash.slice(1);
  if(hash==='fde')activate('fde',false);
})();
`;

const html = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="description" content="AI 内容存档：新手指南与 FDE 企业 AI 落地案例集，飞书风格单文件阅读器">
<meta name="theme-color" content="#fcfbfa">
<title>AI 内容存档 · 新手指南 / FDE案例100</title>
<style>${css}</style></head><body>
<header class="chapters">
  <div class="brand"><span class="mark" aria-hidden="true">AI</span><span>内容存档</span><span class="sep" aria-hidden="true">/</span></div>
  <div class="tabbar" role="tablist" aria-label="章节切换">
    <button class="tab" role="tab" data-pane="cai" aria-selected="true" aria-controls="pane-cai">AI不烧心指南</button>
    <button class="tab" role="tab" data-pane="fde" aria-selected="false" aria-controls="pane-fde">FDE案例100</button>
  </div>
</header>
${caiPane()}
${fdePane()}
<button class="to-top" id="toTop" title="回到顶部" aria-label="回到顶部">↑</button>
<script>${js}</script>
</body></html>`;

await fs.writeFile(path.join(ROOT, "out/index.html"), html, "utf8");
console.log("saved", path.join(ROOT, "out/index.html"), html.length, "bytes");
console.log("caidog articles:", cai.columns[0].articles.length, "| fde articles:", fde.articles.length);
