// The theme picker and 'Turn it into slides' edit front matter groups (theme: name:) like the engine reads them.
import { test } from 'node:test';
import fs from 'node:fs';
import assert from 'node:assert';
const src = fs.readFileSync(new URL('../web/app.js', import.meta.url), 'utf8');
const code = src.slice(src.indexOf('const FM ='), src.indexOf("// ---- Editing"));
const { getMeta, setMeta } = new Function(code + '; return { getMeta, setMeta };')();
test('getMeta and setMeta read and write keys inside groups', () => {
const doc = '---\ntitle: T\ntheme:\n  name: ocean\n  accent: red\nvars:\n  theme: Winter\n---\nbody\n';
assert.strictEqual(getMeta(doc, 'theme.name'), 'ocean');
assert.strictEqual(getMeta(doc, 'vars.theme'), 'Winter');
assert.strictEqual(setMeta(doc, 'theme.name', 'dark'), doc.replace('name: ocean', 'name: dark'));
assert.strictEqual(setMeta(doc, 'theme.name', ''), '---\ntitle: T\ntheme:\n  accent: red\nvars:\n  theme: Winter\n---\nbody\n');
assert.strictEqual(setMeta('---\ntitle: T\ntheme:\n  name: x\n---\nb', 'theme.name', ''), '---\ntitle: T\n---\nb', 'empty group goes');
assert.strictEqual(setMeta('---\ntitle: T\n---\nb', 'theme.name', 'dark'), '---\ntitle: T\ntheme:\n  name: dark\n---\nb');
assert.strictEqual(setMeta('---\ntitle: T\ntheme:\n  accent: red\n\nvars:\n  a: 1\n---\nb', 'theme.name', 'dark'), '---\ntitle: T\ntheme:\n  accent: red\n  name: dark\n\nvars:\n  a: 1\n---\nb');
assert.strictEqual(setMeta('---\ntitle: T\ntheme:\n  name: x\n---\nb', 'layout', 'slides'), '---\ntitle: T\nlayout: slides\ntheme:\n  name: x\n---\nb');
assert.strictEqual(setMeta('# Hi\n', 'layout', 'slides'), '---\nlayout: slides\n---\n# Hi\n');
assert.strictEqual(setMeta('# Hi\n', 'theme.name', 'dark'), '---\ntheme:\n  name: dark\n---\n# Hi\n');
});
