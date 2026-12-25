// The preview keeps up with typing. Run after ./build.sh, like editor.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { launch } from '../../website/test/chrome.mjs';

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.svg': 'image/svg+xml' };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('the preview keeps up with typing', async () => {
  const hits = {};
  const server = createServer(async (req, res) => {
    const path = new URL(req.url, 'http://x').pathname;
    hits[path] = (hits[path] || 0) + 1;
    if (path === '/slow.svg') {
      await wait(2000);
      return res.writeHead(200, { 'content-type': 'image/svg+xml' }).end('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="900"/>');
    }
    try {
      const body = await readFile(join('dist', path === '/' ? 'index.html' : path));
      res.writeHead(200, { 'content-type': TYPES[extname(path) || '.html'] || 'text/plain', 'cache-control': 'max-age=600' }).end(body);
    } catch { res.writeHead(404).end(); }
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  const base = `http://127.0.0.1:${server.address().port}/`;
  const { tab, close } = await launch();
  const until = async (expr) => {
    for (let i = 0; i < 200; i++) { if (await tab.eval(expr)) return; await wait(50); }
    assert.fail('timeout: ' + expr);
  };
  const setDoc = (src) => tab.eval(`(() => { const e = document.querySelector('#src'); e.value = ${JSON.stringify(src)}; e.dispatchEvent(new Event('input')); })()`);
  // Types a character every 150 ms; returns how many previews came to the front meanwhile, and the errors shown.
  const typing = (text) => tab.eval(`(async () => { let shown = 0, errors = 0; const e = document.querySelector('#src');
    const ready = (m) => { if (m.data && m.data.orna === 'ready') shown++; }; addEventListener('message', ready);
    for (const c of ${JSON.stringify(text)}) { e.value += c; e.dispatchEvent(new Event('input')); await new Promise((r) => setTimeout(r, 150)); if (!problem.hidden) errors++; }
    removeEventListener('message', ready); return { shown, errors }; })()`);
  try {
    await tab.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false }); // narrow windows hide the preview
    await tab.goto(base);
    await until(`document.querySelector('#status').textContent.startsWith('Up to date')`);

    await setDoc('# Hi\n\n');
    await until('!pending');
    assert.ok((await typing('hello world')).shown >= 1, 'updates between keystrokes');
    await until(`!pending && last.html.includes('hello world') && frames[cur].srcdoc.includes('hello world')`);

    assert.strictEqual((await typing('\n\n::: chart')).errors, 0, 'no error while a block is being typed');
    await until('!problem.hidden');

    await setDoc(`# Hi\n\n![a](${base}slow.svg)\n`);
    const t0 = Date.now();
    await until(`!pending && frames[cur].srcdoc.includes('slow.svg')`);
    assert.ok(Date.now() - t0 < 1500, 'a slow image does not hold the preview back');

    // An image arriving above the visible part does not move the scroll position.
    const tall = `![a](${base}slow.svg)\n\n` + 'Text.\n\n'.repeat(200);
    const loaded = () => wait(2600);
    await setDoc(tall);
    await loaded();
    await tab.eval('views.web = { y: 1500 }');
    for (let i = 0; i < 2; i++) {
      await setDoc(tall + 'x'.repeat(i + 1));
      await loaded();
      assert.strictEqual(await tab.eval('views.web.y'), 1500, 'keeps the scroll position');
    }

    await setDoc('# Hi\n\n');
    await tab.eval(`document.querySelector('[data-mode=pdf]').click()`);
    await until('pagedJs && !pending');
    const before = hits['/paged.js'];
    await typing(' x y z');
    await until('!pending');
    assert.strictEqual(hits['/paged.js'], before, 'edits do not download Paged.js again');
  } finally {
    await close();
    server.close();
  }
});
