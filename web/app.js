// Ornadoc editor: source on the left, a live preview on the right as a web
// page, PDF pages or a slide deck. Rendering runs in the browser (orna.wasm),
// so documents never leave the device.
'use strict';

const $ = (s) => document.querySelector(s);
const ed = $('#src'), gutter = $('#gutter'), problem = $('#problem'), status = $('#status');
const split = $('#split'), stage = $('#stage'), box = $('#box'), hint = $('#hint');
const frames = [...box.querySelectorAll('iframe')];
const STORE = 'ornadoc-editor';
const DEVICES = { desktop: 0, tablet: 768, phone: 390 };
const PAGED = new URL('paged.js', location.href).href;
const BLANK = '---\ntitle: Untitled\n---\n# Untitled\n\nStart writing here. Plain Markdown works, and so do Ornadoc blocks - click one in the toolbar above to add it.\n';
const SNIPPETS = {
  heading: '## Heading\n',
  box: '::: box tip title:"Good to know"\nWrite the tip here.\n:::\n',
  cards: '::: grid 2\n::: card title:"First point"\nA short sentence.\n:::\n::: card title:"Second point"\nAnother short sentence.\n:::\n:::\n',
  chart: '::: chart bar title:"Sales"\nlabels: Q1, Q2, Q3, Q4\nSales: 12, 34, 72, 130\n:::\n',
  table: '| Item | Qty | Price |\n|------|----:|------:|\n| Apples | 3 | $2.40 |\n| Pears | 2 | $1.90 |\n',
  button: '::: button href:"https://example.com"\nGet started\n:::\n',
  image: '::: figure src:"https://ornadoc.com/favicon.svg" caption:"Describe the image" width:120px\n',
  steps: '::: steps\n1. **Plan** - decide what to build\n2. **Build** - make the first version\n3. **Ship** - share it\n:::\n',
  timeline: '::: timeline\n- **January** - Project starts\n- **March** - First release\n:::\n',
  tabs: '::: tabs\n::: tab title:"First"\nText in the first tab.\n:::\n::: tab title:"Second"\nText in the second tab.\n:::\n:::\n',
  details: '::: details title:"Read more"\nText shown when opened.\n:::\n',
  section: '::: section background:"linear-gradient(135deg, #4f46e5, #9333ea)" color:white\n## Banner title\n\nA short message.\n:::\n',
  math: '```math\n\\int_0^1 x^2\\,dx = \\frac{1}{3}\n```\n',
  toc: '::: toc\n',
  pagebreak: '::: pagebreak\n',
  slide: '---\n\n## New slide\n\n',
};
const HINTS = {
  web: (deck) => deck ? 'Click the preview, then use the arrow keys to move between slides.' : '',
  pdf: () => 'Laid out page by page, as it prints. Download PDF opens the print dialog: choose "Save as PDF".',
  slides: () => 'Close to the .pptx: PowerPoint keeps text, lists, tables and pictures; charts and diagrams become pictures, and cards keep only their text.',
};

const saved = load();
let mode = saved.mode || 'web', device = saved.device || 'desktop';
let last = null, cur = 0, pending = null, pendingTimer = 0, renderTimer = 0, saveTimer = 0, pageW = 860;
let renderMs = 0, costMs = 0, frameMs = 0, shownAt = 0, seq = 0, pagedJs = '', gutterKey = '';
let views = {}; // scroll position and slide per mode, kept across re-renders

function load() {
  try { return JSON.parse(localStorage.getItem(STORE)) || {}; } catch { return {}; }
}
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const state = { src: ed.value, name: $('#name').value, mode, device, split: split.style.getPropertyValue('--split') };
    try { localStorage.setItem(STORE, JSON.stringify(state)); $('#saved').textContent = 'Saved in this browser'; }
    catch { $('#saved').textContent = 'Not saved - browser storage is full'; }
  }, 400);
}

// ---- Front matter ----
const FM = /^---\r?\n([\s\S]*?)\r?\n?---[ \t]*(\r?\n|$)/;
// What follows "key:" is a value, then maybe a comment: a # with a space on both sides, outside the quotes.
const VALUE = /^(\s*(?:".*?"|'.*?')|.*?)((?:^|\s+)#(?:\s.*)?)?\s*$/;
// key is "layout" (top level) or "theme.name" (a key inside a group), as the engine reads them.
function findKey(lines, key) {
  const [group, name] = key.includes('.') ? key.split('.') : ['', key];
  let g = -1, end = lines.length;
  if (group) {
    g = lines.findIndex((l) => new RegExp(`^${group}:\\s*(#(\\s.*)?)?$`).test(l));
    if (g < 0) return { group, name, g, at: -1, end };
    for (end = g + 1; end < lines.length && (/^\s/.test(lines[end]) || !lines[end].trim()); end++);
    while (end > g + 1 && !lines[end - 1].trim()) end--;
  }
  const re = new RegExp(group ? `^\\s+${name}:` : `^${name}:`);
  for (let i = g + 1; i < end; i++) if (re.test(lines[i])) return { group, name, g, at: i, end };
  return { group, name, g, at: -1, end };
}
function getMeta(src, key) {
  const m = src.match(FM);
  if (!m) return '';
  const lines = m[1].split('\n'), k = findKey(lines, key);
  return k.at < 0 ? '' : lines[k.at].slice(lines[k.at].indexOf(':') + 1).match(VALUE)[1].trim().replace(/^["']|["']$/g, '');
}
function setMeta(src, key, value) {
  const m = src.match(FM);
  const lines = m ? m[1].split('\n').filter((l, i, all) => l || all.length > 1) : [];
  const k = findKey(lines, key);
  const line = (k.group ? '  ' : '') + `${k.name}: ${value}`;
  if (k.at >= 0 && value) lines[k.at] = lines[k.at].match(/^\s*/)[0] + `${k.name}: ${value}` + (lines[k.at].slice(lines[k.at].indexOf(':') + 1).match(VALUE)[2] || '');
  else if (k.at >= 0) {
    lines.splice(k.at, 1);
    const left = lines.slice(k.g + 1, k.end - 1);
    if (k.group && !left.some((l) => l.trim())) lines.splice(k.g, k.end - 1 - k.g); // the group is empty now
  } else if (value && k.group && k.g < 0) lines.push(`${k.group}:`, line);
  else if (value && k.group) lines.splice(k.end, 0, line);
  else if (value) lines.splice(lines.findIndex((l) => /^title:/.test(l)) + 1, 0, line); // after the title
  else return src;
  const fm = `---\n${lines.join('\n')}\n---`;
  return m ? fm + m[2] + src.slice(m[0].length) : `${fm}\n${src}`;
}

// ---- Editing (keeps the browser's undo history) ----
function replaceRange(start, end, text) {
  ed.focus();
  ed.setSelectionRange(start, end);
  if (!document.execCommand('insertText', false, text)) {
    ed.setRangeText(text, start, end, 'end');
    ed.dispatchEvent(new Event('input'));
  }
}
function setSource(next) {
  const old = ed.value;
  let a = 0, b = 0;
  while (a < old.length && a < next.length && old[a] === next[a]) a++;
  while (b < old.length - a && b < next.length - a && old[old.length - 1 - b] === next[next.length - 1 - b]) b++;
  replaceRange(a, old.length - b, next.slice(a, next.length - b));
}
function insertBlock(text) {
  const fm = ed.value.match(FM);
  let at = ed.selectionEnd;
  if (at && ed.value[at - 1] !== '\n') at = (ed.value + '\n').indexOf('\n', at); // mid-line: after the line, not inside it
  const pos = Math.max(at, fm ? fm[0].length : 0), before = ed.value.slice(0, pos); // never inside the front matter
  const gap = !before || before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n';
  replaceRange(pos, pos, gap + text + (ed.value.slice(pos).startsWith('\n') ? '' : '\n'));
}
function goToLine(n) {
  const lines = ed.value.split('\n');
  const start = lines.slice(0, n - 1).reduce((s, l) => s + l.length + 1, 0);
  showPane('edit');
  ed.focus();
  ed.setSelectionRange(start, start + (lines[n - 1] || '').length);
  ed.scrollTop = Math.max(0, (n - 6) * parseFloat(getComputedStyle(ed).lineHeight));
}
function paintGutter(errLine = 0) {
  const n = ed.value.split('\n').length, key = n + ':' + errLine;
  if (key === gutterKey) return; // same numbers: rebuilding them on every key slows typing in long documents
  gutterKey = key;
  gutter.innerHTML = Array.from({ length: n }, (_, i) => (i + 1 === errLine ? `<span class="err">${i + 1}</span>` : i + 1)).join('\n');
  gutter.scrollTop = ed.scrollTop;
}

// ---- Rendering ----
// Waits longer the slower the last render and frame were: quick documents update
// between keystrokes, slow ones (long, math, paged PDF) at a pause in typing.
function schedule() {
  clearTimeout(renderTimer);
  const least = last?.html.includes('animation:orna-') ? 220 : 60; // each render replays entrance animations
  renderTimer = setTimeout(render, Math.min(500, Math.max(least, costMs * 3, frameMs)));
}
function render() {
  if (!window.orna) return;
  const t0 = performance.now();
  const r = window.orna.render(ed.value);
  const ms = performance.now() - t0;
  costMs = Math.min(renderMs, ms); // the faster of the last two: the first render after loading is far slower
  renderMs = ms;
  // Half-typed blocks are errors too: report only what is still wrong at a pause (the next key clears the timer).
  if (r.error) { renderTimer = setTimeout(showProblem, 250, r.error); return; }
  showProblem('');
  last = r;
  status.textContent = `Up to date - ${Math.round(ms)} ms`;
  paint();
}
function showProblem(msg) {
  status.classList.toggle('bad', !!msg);
  problem.hidden = !msg;
  if (!msg) return paintGutter();
  const lines = [...msg.matchAll(/(?:^|: )line (\d+)/g)]; // not a block's own "data line 2"
  const n = lines.length ? +lines[lines.length - 1][1] : 0;
  const files = /file references need a document file/.test(msg)
    ? ' The online editor works on one file: paste the data in (a ```csv block, for example) instead.' : '';
  problem.innerHTML = '';
  problem.append(Object.assign(document.createElement('b'), { textContent: n ? `Line ${n}` : 'Error' }), msg.replace(/^line \d+: /, '') + files);
  problem.dataset.line = n;
  status.textContent = last ? 'Error - showing the last good preview' : 'Error';
  paintGutter(n);
}

function paint() {
  const deck = last?.layout === 'slides';
  $('#empty').hidden = !(mode === 'slides' && !deck);
  $('#devices').hidden = mode !== 'web';
  $('#download-label').textContent = { web: 'HTML', pdf: 'PDF', slides: '.pptx' }[mode];
  $('#download').disabled = !last || (mode === 'slides' && !deck);
  hint.textContent = HINTS[mode](deck);
  fit();
  if (last && !(mode === 'slides' && !deck)) { seq++; show(decorate(last.html)); }
}

// The page's styles for print apply on screen, so Paged.js lays out the printed version.
function printStyles(html) {
  return html.replace(/(<style[^>]*>)([\s\S]*?)(<\/style>)/gi, (_, a, css, z) =>
    a + css.replace(/@media([^{]*)\{/g, (m, q) => (/\bscreen\b/.test(q) ? '@media not all{' : /\bprint\b/.test(q) ? `@media ${q.replace(/\bprint\b/, 'all')}{` : m)) + z);
}

const DECK_CSS = `@media screen{html,body{height:auto!important;overflow:auto!important}body{background:#e9ecf3!important}
.orna-deck{display:block!important;height:auto!important;padding:24px 16px!important;counter-reset:s}
.orna-slide{position:relative!important;visibility:visible!important;width:100%!important;max-width:1000px;margin:0 auto 20px!important;box-shadow:0 2px 12px rgba(0,0,0,.2);border-radius:4px;counter-increment:s}
.orna-slide::after{content:counter(s);position:absolute;right:1.4cqw;bottom:1cqw;font:600 1.3cqw system-ui;opacity:.45}.orna-deck-n{display:none!important}}`;
// No @media here: Paged.js rewrites the page's styles and drops screen-only rules.
// Decks print one slide per page (1280x720 unless pdf.size says otherwise), so their PDF view needs no Paged.js.
const DECK_PDF_CSS = `html,body{background:#e9ecf3!important;height:auto!important;overflow:auto!important}.orna-deck{display:block!important;padding:24px 0!important}
.orna-slide{margin:0 auto 24px!important;box-shadow:0 2px 12px rgba(0,0,0,.2)}`;
const PAGED_CSS = `html,body{background:#e9ecf3!important}.pagedjs_pages{padding:24px 0}
.pagedjs_page{margin:0 auto 24px;box-shadow:0 2px 12px rgba(0,0,0,.2)}`;

// Calls back once mermaid diagrams have drawn (at most 5 s), like the
// virtual-time budget `orna pdf` gives scripts.
const SETTLED = `var bad=false;addEventListener('unhandledrejection',function(){bad=true}); // a diagram with a mistake
function settled(cb){var t0=Date.now();(function p(){var w=!bad&&[].some.call(document.querySelectorAll('.mermaid pre'),function(e){return !e.querySelector('svg')});if(!w||Date.now()-t0>5000)return cb();setTimeout(p,50)})()}`;

// The sandboxed frames have no HTTP cache, so a <script src> would download
// Paged.js again on every edit: fetch it once here and inline it.
async function loadPaged() {
  try {
    const r = await fetch(PAGED);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    pagedJs = (await r.text()).replace(/<\/script/gi, '<\\/script');
  } catch (err) { console.warn('paged.js: loading it per render instead,', err.message); }
}

function decorate(html) {
  const v = views[mode] || {};
  const pdf = mode === 'pdf', paged = pdf && last.layout !== 'slides';
  // srcdoc pages resolve URLs against the editor, so history.replaceState
  // throws and "#x" links would load the editor in the frame: both handled here.
  const boot = `(function(){var y=${+v.y || 0},slide=${+v.slide || 0},paged=${paged},at=-1,loaded=false;
history.replaceState=function(s,t,u){var m=/#(\\d+)$/.exec(u||'');if(m)parent.postMessage({orna:'view',slide:+m[1]},'*')};
addEventListener('message',function(e){if(e.data==='orna:print')print()});
addEventListener('error',function(e){parent.postMessage({orna:'error',message:String(e.message)},'*')});
addEventListener('scroll',function(){if(loaded||scrollY!==at)parent.postMessage({orna:'view',y:scrollY},'*')},{passive:true});
document.addEventListener('click',function(e){var a=e.target.closest&&e.target.closest('a[href]');if(!a)return;var h=a.getAttribute('href');
if(h.charAt(0)==='#'){e.preventDefault();var t=document.getElementById(decodeURIComponent(h.slice(1)));if(t)t.scrollIntoView()}else{a.target='_blank';a.rel='noopener'}},true);
function done(){if(at>=0)return;scrollTo(0,y);at=scrollY;for(var i=1;i<slide;i++)document.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight'}));
var p=${pdf}&&document.querySelector('.pagedjs_page,.orna-slide');parent.postMessage({orna:'ready',seq:${seq},width:p?p.offsetWidth:0},'*')}
${SETTLED}
// Slow images do not hold the preview back; once they are in, the scroll position is restored again
// (no scroll anchoring until then: it would look like the reader scrolled).
var root=document.documentElement;if(!paged)root.style.overflowAnchor='none';
if(!paged)addEventListener('DOMContentLoaded',function(){setTimeout(done,150)});
addEventListener('load',function(){loaded=true;if(!paged){if(at>=0&&scrollY===at)scrollTo(0,y);done();root.style.overflowAnchor='';return}settled(function(){PagedPolyfill.preview().then(done,function(e){parent.postMessage({orna:'error',message:'Paged.js: '+e},'*');done()})})});})();`;
  let head = `<script>${boot}</script>`;
  if (mode === 'slides') head += `<style>${DECK_CSS}</style>`;
  if (pdf && !paged) head += `<style>${DECK_PDF_CSS}</style>`;
  if (paged) head += `<script>window.PagedConfig={auto:false}</script>${pagedJs ? `<script>${pagedJs}</script>` : `<script src="${PAGED}"></script>`}<style>${PAGED_CSS}</style>`;
  return (pdf ? printStyles(html) : html).replace(/<head[^>]*>/i, (m) => m + head);
}

// Double buffering: the next render loads in the frame behind and comes to the
// front when ready, so the preview never flashes white or jumps while typing.
// (Behind, not hidden: Chrome pauses hidden frames, and Paged.js with them.)
function show(html) {
  shownAt = performance.now();
  pending = frames[1 - cur];
  pending.srcdoc = html;
  clearTimeout(pendingTimer);
  pendingTimer = setTimeout(() => swap({}), 8000);
}
function swap(msg) {
  if (!pending) return;
  frameMs = performance.now() - shownAt;
  clearTimeout(pendingTimer);
  pending.classList.add('front');
  pending.inert = false;
  frames[cur].classList.remove('front');
  frames[cur].inert = true;
  frames[cur].srcdoc = '';
  cur = 1 - cur;
  pending = null;
  if (msg.width) { pageW = msg.width + 48; fit(); }
  $('#loading').hidden = true;
}
addEventListener('message', (e) => {
  const d = e.data;
  if (!d || typeof d !== 'object' || !d.orna) return;
  if (d.orna === 'error') console.warn('preview:', d.message);
  if (d.orna === 'ready' && pending && d.seq === seq && e.source === pending.contentWindow) return swap(d);
  if (d.orna === 'ready' && d.width && e.source === frames[cur].contentWindow) { pageW = d.width + 48; fit(); } // Paged.js after the 5 s fallback
  if (d.orna === 'view' && e.source === frames[cur].contentWindow) views[mode] = { ...views[mode], ...('y' in d ? { y: d.y } : { slide: d.slide }) };
});

// Fixed-width previews (phone, tablet, PDF pages) scale down to fit the pane.
function fit() {
  const W = stage.clientWidth, H = stage.clientHeight;
  const w = mode === 'web' ? DEVICES[device] : mode === 'pdf' ? pageW : 0;
  const pad = mode === 'web' && w ? 16 : 0;
  if (!w || !W) {
    Object.assign(box.style, { width: W + 'px', height: H + 'px', top: '0', transform: 'translateX(-50%)' });
    box.classList.remove('device');
    return;
  }
  const s = Math.min(1, (W - pad * 2) / w);
  box.classList.toggle('device', !!pad);
  Object.assign(box.style, { width: w + 'px', height: (H - pad * 2) / s + 'px', top: pad + 'px', transform: `translateX(-50%) scale(${s})` });
}
new ResizeObserver(fit).observe(stage);

function setMode(m) {
  mode = m;
  if (m === 'pdf' && !pagedJs) loadPaged();
  document.querySelectorAll('[data-mode]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.mode === m));
  save();
  paint();
}
function setDevice(d) {
  device = d;
  document.querySelectorAll('[data-device]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.device === d));
  save();
  fit();
}

// ---- Files and export ----
function fileName(ext) {
  return ($('#name').value.trim().replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '') || 'document') + ext;
}
function download(name, data, type) {
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([data], { type })), download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
function toast(msg) {
  const t = Object.assign(document.createElement('div'), { className: 'toast', role: 'status', textContent: msg });
  document.body.append(t);
  setTimeout(() => t.remove(), 6000);
}
// Runs in a frame showing a one-block deck: sends the block as a PNG, two pixels
// per CSS pixel, without the slide's background and trimmed. The page goes
// through an SVG image, the only way a browser lets a page draw HTML.
const DRAW = `history.replaceState=function(){};${SETTLED}
function send(png){parent.postMessage({ornaDrawn:png},'*')}
function draw(){
var W=1280,H=720,page=document.documentElement.cloneNode(true);
page.querySelectorAll('script,.orna-deck-n').forEach(function(e){e.remove()});
var css=document.createElement('style');
css.textContent='html,body,.orna-deck,.orna-slide{background:none!important;box-shadow:none!important}.orna-slide{position:static!important;transform:none!important}pre{border:0!important}*{animation:none!important}';
page.querySelector('body').append(css);
var img=new Image();
img.onerror=function(){send(null)};
img.onload=function(){try{
var c=document.createElement('canvas'),g=c.getContext('2d');c.width=W*2;c.height=H*2;g.drawImage(img,0,0,c.width,c.height);
var px=new Uint32Array(g.getImageData(0,0,c.width,c.height).data.buffer),x0=c.width,y0=c.height,x1=-1,y1=-1;
for(var i=0;i<px.length;i++)if(px[i]){var x=i%c.width,y=(i-x)/c.width;if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y}
if(x1<0)return send(null);
var o=document.createElement('canvas');o.width=x1-x0+1;o.height=y1-y0+1;o.getContext('2d').drawImage(c,-x0,-y0);
o.toBlob(function(b){if(!b)return send(null);b.arrayBuffer().then(function(a){send(new Uint8Array(a))})});
}catch(e){send(null)}};
img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="'+W+'" height="'+H+'"><foreignObject width="100%" height="100%">'+new XMLSerializer().serializeToString(page)+'</foreignObject></svg>');
}
addEventListener('load',function(){settled(function(){if(bad)send(null);else draw()})});`;

// drawBlock returns the PNG of a one-block deck, or null if this browser cannot draw it.
function drawBlock(html) {
  if (!html) return Promise.resolve(null);
  return new Promise((ok) => {
    const f = Object.assign(document.createElement('iframe'), { className: 'draw-frame', title: 'Drawing', inert: true });
    f.setAttribute('sandbox', 'allow-scripts');
    const done = (png) => { clearTimeout(timer); removeEventListener('message', got); f.remove(); ok(png); };
    const got = (e) => { if (e.source === f.contentWindow && e.data && 'ornaDrawn' in e.data) done(e.data.ornaDrawn instanceof Uint8Array ? e.data.ornaDrawn : null); };
    const timer = setTimeout(done, 15000, null);
    addEventListener('message', got);
    f.srcdoc = html.replace(/<head[^>]*>/i, (m) => `${m}<script>${DRAW}</script>`);
    document.body.append(f);
  });
}

let exporting = false;
async function exportDeck() {
  if (exporting) return;
  exporting = true;
  try {
    const src = ed.value, name = fileName('.pptx'), d = window.orna.drawings(src);
    if (d.error) return toast(d.error);
    if (d.pages.length) toast('Drawing the charts and diagrams...');
    const pngs = [];
    for (const page of d.pages) pngs.push(await drawBlock(page)); // one at a time: each diagram page holds megabytes of script
    const r = window.orna.pptx(src, pngs);
    if (r.error) return toast(r.error);
    if (pngs.includes(null)) toast('Some charts or diagrams could not be drawn: they are in the .pptx as text.');
    download(name, r.bytes, 'application/vnd.openxmlformats-officedocument.presentationml.presentation');
  } finally { exporting = false; }
}
function exportAs(kind) {
  if (kind === 'orna') return download(fileName('.orna'), ed.value, 'text/markdown');
  if (!last) return toast('Fix the error first: there is no preview to export yet.');
  if (!problem.hidden && kind !== 'pptx') toast('The document has an error: exporting the last version without one.');
  if (kind === 'html') return download(fileName('.html'), last.html, 'text/html');
  if (kind === 'pptx') return exportDeck();
  // PDF: Chrome's own print engine, the same one `orna pdf` uses.
  const f = Object.assign(document.createElement('iframe'), { className: 'print-frame', title: 'Print' });
  f.setAttribute('sandbox', 'allow-scripts allow-modals');
  f.srcdoc = last.html.replace(/<head[^>]*>/i, (m) => `${m}<title>${fileName('')}</title><script>${SETTLED};addEventListener('load',function(){settled(function(){setTimeout(print,100)})})</script>`);
  document.body.append(f);
  setTimeout(() => f.remove(), 120000);
}

function useText(text, name) {
  if (ed.value.trim() && ed.value !== text && !confirm('Replace the current document? Download it first (Export > Source) if you want to keep it.')) return;
  views = {};
  setSource(text);
  ed.setSelectionRange(0, 0);
  ed.scrollTop = 0;
  if (name) $('#name').value = name;
  save();
}
async function useTemplate(t) {
  if (t === 'blank') return useText(BLANK, 'untitled');
  try {
    const r = await fetch(`templates/${t}.orna`);
    if (!r.ok) throw new Error(r.status);
    useText(await r.text(), t);
  } catch (err) { toast(`Could not load the ${t} template (${err.message}).`); }
}
async function openFile(file) {
  if (!file) return;
  if (file.size > 5e6) return toast('That file is over 5 MB - too big for the editor.');
  useText(await file.text(), file.name.replace(/\.(orna|md|markdown|txt)$/i, ''));
}

// ---- Layout ----
function showPane(which) {
  split.dataset.show = which;
  document.querySelectorAll('[data-show]').forEach((b) => b.classList.toggle('on', b.dataset.show === which));
  if (which === 'preview') fit();
}
function setSplit(pct) {
  split.style.setProperty('--split', Math.min(80, Math.max(20, pct)).toFixed(1) + '%');
  save();
}
const splitter = $('#splitter');
splitter.addEventListener('pointerdown', (e) => {
  splitter.setPointerCapture(e.pointerId);
  splitter.classList.add('drag');
  box.style.pointerEvents = 'none'; // the iframe would swallow the drag
});
splitter.addEventListener('pointermove', (e) => {
  if (!splitter.hasPointerCapture(e.pointerId)) return;
  const r = split.getBoundingClientRect();
  setSplit(((e.clientX - r.left) / r.width) * 100);
});
splitter.addEventListener('pointerup', () => { splitter.classList.remove('drag'); box.style.pointerEvents = ''; });
splitter.addEventListener('keydown', (e) => {
  const d = { ArrowLeft: -2, ArrowRight: 2 }[e.key];
  if (d) { e.preventDefault(); setSplit(parseFloat(getComputedStyle(split).getPropertyValue('--split')) + d); }
});

// ---- Wiring ----
let escaped = false;
ed.addEventListener('keydown', (e) => {
  if (e.key === 'Tab' && !escaped && !e.shiftKey) { e.preventDefault(); replaceRange(ed.selectionStart, ed.selectionEnd, '  '); }
  escaped = e.key === 'Escape'; // Esc then Tab leaves the editor (keyboard users are not trapped)
});
ed.addEventListener('input', () => {
  paintGutter(problem.hidden ? 0 : +problem.dataset.line);
  $('#theme').value = getMeta(ed.value, 'theme.name');
  $('#saved').textContent = '';
  schedule();
  save();
});
ed.addEventListener('scroll', () => { gutter.scrollTop = ed.scrollTop; });
problem.addEventListener('click', () => +problem.dataset.line && goToLine(+problem.dataset.line));
$('#name').addEventListener('input', save);
$('#theme').addEventListener('change', (e) => setSource(setMeta(ed.value, 'theme.name', e.target.value)));
$('#make-slides').addEventListener('click', () => setSource(setMeta(ed.value, 'layout', 'slides')));
$('#download').addEventListener('click', () => exportAs({ web: 'html', pdf: 'pdf', slides: 'pptx' }[mode]));
$('#open').addEventListener('click', () => $('#file').click());
$('#file').addEventListener('change', (e) => { openFile(e.target.files[0]); e.target.value = ''; });
document.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode)));
document.querySelectorAll('[data-device]').forEach((b) => b.addEventListener('click', () => setDevice(b.dataset.device)));
document.querySelectorAll('[data-show]').forEach((b) => b.addEventListener('click', () => showPane(b.dataset.show)));
document.querySelectorAll('[data-template]').forEach((b) => b.addEventListener('click', () => useTemplate(b.dataset.template)));
document.querySelectorAll('[data-snippet]').forEach((b) => b.addEventListener('click', () => insertBlock(SNIPPETS[b.dataset.snippet])));
document.querySelectorAll('[data-export]').forEach((b) => b.addEventListener('click', () => exportAs(b.dataset.export)));

// Menus: one open at a time; close on pick, outside click or Esc.
const menus = [...document.querySelectorAll('.menu')];
menus.forEach((m) => m.addEventListener('toggle', () => m.open && menus.forEach((o) => o !== m && (o.open = false))));
document.addEventListener('click', (e) => menus.forEach((m) => (!m.contains(e.target) || e.target.closest('.menu-list button')) && (m.open = false)));
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') menus.forEach((m) => m.open && ((m.open = false), m.querySelector('summary').focus()));
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); exportAs('orna'); }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p') { e.preventDefault(); exportAs('pdf'); }
});

const code = $('#code');
code.addEventListener('dragover', (e) => { e.preventDefault(); code.classList.add('drop'); });
code.addEventListener('dragleave', () => code.classList.remove('drop'));
code.addEventListener('drop', (e) => { e.preventDefault(); code.classList.remove('drop'); openFile(e.dataTransfer.files[0]); });

// ---- Start ----
async function loadRenderer() {
  const go = new Go();
  let r;
  try {
    r = await WebAssembly.instantiateStreaming(fetch('orna.wasm'), go.importObject);
  } catch {
    // Servers that do not send application/wasm.
    const res = await fetch('orna.wasm');
    if (!res.ok) throw new Error(`orna.wasm: HTTP ${res.status}`);
    r = await WebAssembly.instantiate(await res.arrayBuffer(), go.importObject);
  }
  go.run(r.instance);
}

(async function start() {
  if (saved.split) split.style.setProperty('--split', saved.split);
  if (saved.name) $('#name').value = saved.name;
  setDevice(device);
  setMode(mode);
  if (saved.src != null) ed.value = saved.src;
  else {
    try { ed.value = await (await fetch('templates/slides.orna')).text(); $('#name').value = 'slides'; }
    catch { ed.value = BLANK; }
  }
  $('#theme').value = getMeta(ed.value, 'theme.name');
  paintGutter();
  window.ornaSyntax.paint();
  try {
    await loadRenderer();
    $('.brand-tag').textContent = `Editor · Ornadoc ${window.orna.version}`;
    render();
    if (!last) $('#loading').hidden = true; // the error shows on the left instead
  } catch (err) {
    $('#loading').innerHTML = '';
    $('#loading').textContent = location.protocol === 'file:'
      ? 'Browsers cannot load the renderer from a file.'
      : `Could not load the renderer (${err.message}). Reload the page to try again.`;
    status.textContent = 'Renderer not loaded';
  }
})();
