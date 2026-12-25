// End-to-end: serves dist/ and drives the editor in headless Chrome: live
// render, errors with a line, the Web / PDF / PowerPoint previews and the
// .pptx export. Run after ./build.sh. SHOTS=dir also saves screenshots.
import { test } from 'node:test';
import assert from 'node:assert';
import { createServer } from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
import { extname, join, resolve, normalize } from 'node:path';
import { launch } from '../../website/test/chrome.mjs';

const dist = resolve('dist');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.orna': 'text/plain' };

function serve() {
  const server = createServer(async (req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
    try {
      const body = await readFile(join(dist, path.endsWith('/') ? path + 'index.html' : path));
      res.writeHead(200, { 'content-type': TYPES[extname(path) || '.html'] || 'application/octet-stream' }).end(body);
    } catch { res.writeHead(404).end(); }
  });
  return new Promise((ok) => server.listen(0, '127.0.0.1', () => ok(server)));
}

const until = (tab, expr, ms = 20000) => tab.eval(`new Promise((ok, fail) => { const t0 = Date.now();
  (function poll() { let v; try { v = ${expr}; } catch (e) {} if (v) return ok(v); if (Date.now() - t0 > ${ms}) return fail(new Error('timeout: ' + ${JSON.stringify(expr)})); setTimeout(poll, 50); })(); })`);

async function shot(tab, name) {
  if (!process.env.SHOTS) return;
  const { result } = await tab.send('Page.captureScreenshot', { format: 'png' });
  await writeFile(join(process.env.SHOTS, name + '.png'), Buffer.from(result.data, 'base64'));
}

test('editor renders live and previews as web, PDF and PowerPoint', async () => {
  const server = await serve();
  const { tab, close } = await launch();
  const type = (src) => tab.eval(`(() => { const e = document.querySelector('#src'); e.focus(); e.select(); document.execCommand('insertText', false, ${JSON.stringify(src)}); })()`);
  try {
    await tab.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await tab.goto(`http://127.0.0.1:${server.address().port}/`);
    await until(tab, `document.querySelector('#status').textContent.startsWith('Up to date')`);
    await until(tab, `document.querySelector('#loading').hidden`);
    assert.match(await tab.eval(`document.querySelector('#src').value`), /layout: slides/, 'starts with the slides template');
    await new Promise((r) => setTimeout(r, 800));
    await shot(tab, '1-web-slides');

    // A syntax error points at its line and keeps the last preview.
    await type('---\ntitle: T\n---\n# Hi\n\n::: chart bar\nlabels: a, b\nX: 1, nope\n:::\n');
    await until(tab, `!document.querySelector('#problem').hidden`);
    assert.match(await tab.eval(`document.querySelector('#problem').textContent`), /^Line \d+/);
    await shot(tab, '2-error');

    await type('---\ntitle: Report\n---\n# Report\n\nFirst page.\n\n::: pagebreak\n\n## Second page\n\nMore text.\n');
    await until(tab, `document.querySelector('#problem').hidden`);

    // PDF: Paged.js lays out pages, then the frame sizes to the page (A4 is 794px).
    await tab.eval(`document.querySelector('[data-mode=pdf]').click()`);
    await until(tab, `document.querySelector('#box').style.width === '842px'`); // A4 page + margin
    await new Promise((r) => setTimeout(r, 500));
    await shot(tab, '3-pdf');

    // PowerPoint needs a deck; the button turns the document into one.
    await tab.eval(`document.querySelector('[data-mode=slides]').click()`);
    assert.strictEqual(await tab.eval(`document.querySelector('#empty').hidden`), false);
    assert.strictEqual(await tab.eval(`document.querySelector('#download').disabled`), true, 'no .pptx without a deck');
    await shot(tab, '4-not-a-deck');
    await tab.eval(`document.querySelector('#make-slides').click()`);
    await until(tab, `document.querySelector('#empty').hidden`);
    assert.match(await tab.eval(`document.querySelector('#src').value`), /^---\ntitle: Report\nlayout: slides\n---/);
    const pk = await tab.eval(`(() => { const r = orna.pptx(document.querySelector('#src').value); return r.error || String.fromCharCode(r.bytes[0], r.bytes[1]); })()`);
    assert.strictEqual(pk, 'PK', 'pptx export is a zip');
    await new Promise((r) => setTimeout(r, 800));
    await shot(tab, '5-pptx');
    assert.strictEqual(await tab.eval(`document.querySelector('#download').disabled ? '' : document.querySelector('#download').querySelector('#download-label').textContent`), '.pptx');

    // Component toolbar and theme picker edit the source.
    await tab.eval(`document.querySelector('[data-snippet=box]').click()`);
    assert.match(await tab.eval(`document.querySelector('#src').value`), /\n---\n[^]*::: box tip/, 'inserted after the front matter');
    await tab.eval(`(() => { const s = document.querySelector('#theme'); s.value = 'dark'; s.dispatchEvent(new Event('change')); })()`);
    assert.match(await tab.eval(`document.querySelector('#src').value`), /\ntheme:\n  name: dark\n/);

    // Syntax colors and suggestions while typing.
    assert.ok(await tab.eval(`document.querySelectorAll('#hl .t-kw').length > 0 && document.querySelectorAll('#hl .t-key').length > 0`), 'block names and keys are colored');
    await tab.eval(`(() => { const e = document.querySelector('#src'); e.focus(); e.setSelectionRange(e.value.length, e.value.length);
      for (const c of '\\n::: ch') document.execCommand('insertText', false, c); })()`);
    await until(tab, `!document.querySelector('#suggest').hidden`);
    assert.strictEqual(await tab.eval(`document.querySelector('#suggest [aria-selected=true] b').textContent`), 'chart');
    await shot(tab, '5b-suggest');
    await tab.eval(`document.querySelector('#src').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))`);
    assert.match(await tab.eval(`document.querySelector('#src').value`), /::: chart bar title:"Title"\nlabels: Q1, Q2, Q3\n/, 'Enter inserts the chart snippet');
    assert.strictEqual(await tab.eval(`(() => { const e = document.querySelector('#src'); return e.value.slice(e.selectionStart, e.selectionEnd); })()`), 'bar', 'the first placeholder is selected');

    // Phone layout: one pane at a time.
    await tab.eval(`document.querySelector('[data-mode=web]').click()`);
    await tab.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    assert.strictEqual(await tab.eval(`document.documentElement.scrollWidth <= 390`), true, 'fits a phone');
    await shot(tab, '6-phone');
  } finally {
    await close();
    server.close();
  }
});

test('the .pptx has charts and diagrams as pictures', async () => {
  const server = await serve();
  const { tab, close } = await launch();
  try {
    await tab.goto(`http://127.0.0.1:${server.address().port}/`);
    await until(tab, `document.querySelector('#status').textContent.startsWith('Up to date')`);
    const chart = '::: chart bar title:"Sales" legend:bottom animate:draw\nlabels: a, b\nX: 1, 2\nY: 2, 3\n:::\n';
    const src = (diagram) => `---\nlayout: slides\ntheme:\n  name: dark\n---\n## A\n\n${chart}\n---\n\n## B\n\n\`\`\`mermaid\n${diagram}\n\`\`\`\n`;
    // Exports as the button does; returns the size of each picture given to the exporter (null: not drawn) and the file.
    const run = (s) => tab.eval(`(async () => { const real = [download, orna.pptx]; let out, pics; download = (n, bytes) => { out = bytes; };
      orna.pptx = (src, pngs) => { pics = pngs.map((p) => { const v = p && new DataView(p.buffer); return v && [v.getUint32(16), v.getUint32(20)]; }); return real[1](src, pngs); };
      ed.value = ${JSON.stringify(s)}; await exportDeck(); [download, orna.pptx] = real;
      const names = new TextDecoder('latin1').decode(out).match(/ppt\\/media\\/\\w+\\.png/g) || [];
      let b = ''; for (const c of out) b += String.fromCharCode(c); return { pics, media: new Set(names).size, file: btoa(b) }; })()`);
    const r = await run(src('flowchart LR\n  A[Error page] --> B[Two]'));
    if (process.env.SHOTS) await writeFile(join(process.env.SHOTS, 'editor.pptx'), Buffer.from(r.file, 'base64'));
    assert.strictEqual(r.media, 2, 'a chart and a diagram');
    for (const [w, h] of r.pics) assert.ok(w > 200 && w < 2400 && h > 60 && h < 1300, `trimmed to its content: ${w}x${h}`);
    assert.ok(r.pics[0][0] > 1200 && r.pics[0][1] > 700, `the whole chart: ${r.pics[0]}`);
    const broken = await run(src('flowchart LR\n  A[['));
    assert.deepStrictEqual([broken.media, broken.pics[1]], [1, null], 'a broken diagram stays text');
    assert.strictEqual(await tab.eval(`document.querySelectorAll('.draw-frame').length`), 0, 'no frames left behind');
  } finally {
    await close();
    server.close();
  }
});

test('every toolbar button inserts a component that renders', async () => {
  const server = await serve();
  const { tab, close } = await launch();
  try {
    await tab.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await tab.goto(`http://127.0.0.1:${server.address().port}/`);
    await until(tab, `document.querySelector('#status').textContent.startsWith('Up to date')`);
    const click = (key, src, at) => tab.eval(`(() => { const e = document.querySelector('#src'); e.value = ${JSON.stringify(src)}; e.setSelectionRange(${at}, ${at});
      document.querySelector('.toolbox [data-snippet=${key}]').click(); return { src: e.value, snippet: SNIPPETS['${key}'], error: orna.render(e.value).error || '' }; })()`);
    const keys = await tab.eval(`[...document.querySelectorAll('.toolbox [data-snippet]')].map((b) => b.dataset.snippet)`);
    assert.deepStrictEqual([...keys].sort(), await tab.eval('Object.keys(SNIPPETS).sort()'), 'one button per snippet');
    const doc = '---\ntitle: T\n---\nHello world\n';
    for (const key of keys) {
      const r = await click(key, doc, doc.length);
      assert.strictEqual(r.src, `${doc}\n${r.snippet}\n`, key);
      assert.strictEqual(r.error, '', key);
    }
    const mid = await click('toc', doc, doc.indexOf(' world'));
    assert.strictEqual(mid.src, '---\ntitle: T\n---\nHello world\n\n::: toc\n\n', 'a cursor inside a line does not split it');
    const inFm = await click('toc', doc, 6);
    assert.strictEqual(inFm.src, '---\ntitle: T\n---\n\n::: toc\n\nHello world\n', 'never inside the front matter');

    // All components in one document, for the screenshot.
    await tab.eval(`(() => { const e = document.querySelector('#src'); e.value = ''; document.querySelectorAll('.toolbox [data-snippet]').forEach((b) => b.click()); })()`);
    await until(tab, `document.querySelector('#status').textContent.startsWith('Up to date')`);
    await new Promise((r) => setTimeout(r, 1000));
    await shot(tab, 'toolbox');
  } finally {
    await close();
    server.close();
  }
});

test('starter templates paginate in the PDF view and show in every view', async () => {
  const server = await serve();
  const { tab, close } = await launch();
  try {
    await tab.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await tab.goto(`http://127.0.0.1:${server.address().port}/`);
    await until(tab, `document.querySelector('#status').textContent.startsWith('Up to date')`);
    await tab.eval(`window.confirm = () => true; window.__ready = []; addEventListener('message', (e) => e.data && e.data.orna === 'ready' && __ready.push(e.data.width))`);
    for (const [t, pageWidth] of [['document', 794], ['slides', 1280], ['page', 816]]) { // A4, a 16:9 slide, Letter
      await tab.eval(`document.querySelector('[data-mode=web]').click(); document.querySelector('[data-template=${t}]').click()`);
      await until(tab, `document.querySelector('#name').value === '${t}' && document.querySelector('#problem').hidden`);
      await new Promise((r) => setTimeout(r, 600));
      await shot(tab, `t-${t}-web`);
      const t0 = Date.now();
      await tab.eval(`__ready = []; document.querySelector('[data-mode=pdf]').click()`);
      // Paged.js reports the page width once it has laid out every page.
      assert.strictEqual(await until(tab, `__ready.find((w) => w > 0)`), pageWidth, `${t}: PDF pages`);
      console.log(`# ${t}: paginated in ${Date.now() - t0} ms`);
      await new Promise((r) => setTimeout(r, 300));
      await shot(tab, `t-${t}-pdf`);
      await tab.eval(`document.querySelector('[data-mode=slides]').click()`);
      await new Promise((r) => setTimeout(r, 800));
      await shot(tab, `t-${t}-pptx`);
    }
  } finally {
    await close();
    server.close();
  }
});
