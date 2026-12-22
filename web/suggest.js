// Suggestions while typing: block names after :::, their options and
// properties, front matter keys and values, inline elements, fence languages.
// What fits where comes from the VS Code extension (complete.js, catalog.js),
// bundled by build.sh as window.ornaComplete. Ctrl+Space opens the list.
'use strict';
(function () {
  const ed = document.getElementById('src');
  const wrap = ed.parentElement;
  const list = Object.assign(document.createElement('ul'), { className: 'suggest', id: 'suggest', hidden: true });
  list.setAttribute('role', 'listbox');
  list.setAttribute('aria-label', 'Suggestions');
  wrap.append(list);
  ed.setAttribute('aria-autocomplete', 'list');
  ed.setAttribute('aria-controls', 'suggest');

  let items = [], sel = 0, word = '', charW = 0;
  const open = () => !list.hidden;

  function caret() {
    const before = ed.value.slice(0, ed.selectionStart);
    return { line: before.split('\n').length - 1, ch: before.length - before.lastIndexOf('\n') - 1 };
  }

  // force: show even before a word is typed (Ctrl+Space, after a trigger character).
  function update(force) {
    if (!window.ornaComplete || ed.selectionStart !== ed.selectionEnd) return close();
    const { line, ch } = caret();
    const r = window.ornaComplete.completionsAt(ed.value, line, ch);
    if (!r || (!r.word && !force)) return close();
    const w = r.word.toLowerCase();
    const starts = r.items.filter((i) => i.label.toLowerCase().startsWith(w));
    const has = r.items.filter((i) => w && !starts.includes(i) && i.label.toLowerCase().includes(w));
    items = [...starts, ...has].slice(0, 60);
    if (!items.length || (items.length === 1 && items[0].label === r.word)) return close();
    word = r.word;
    sel = 0;
    render();
    place(line, ch);
  }

  function render() {
    list.innerHTML = '';
    items.forEach((it, i) => {
      const li = document.createElement('li');
      li.id = 'sg-' + i;
      li.setAttribute('role', 'option');
      li.setAttribute('aria-selected', i === sel);
      li.append(Object.assign(document.createElement('b'), { textContent: it.label }));
      if (it.detail) li.append(Object.assign(document.createElement('small'), { textContent: it.detail }));
      li.addEventListener('mousedown', (e) => { e.preventDefault(); accept(i); });
      list.append(li);
    });
    list.hidden = false;
    ed.setAttribute('aria-activedescendant', 'sg-' + sel);
  }

  function place(line, ch) {
    const cs = getComputedStyle(ed);
    if (!charW) {
      const ctx = document.createElement('canvas').getContext('2d');
      ctx.font = `${cs.fontSize} ${cs.fontFamily}`;
      charW = ctx.measureText('0'.repeat(50)).width / 50;
    }
    const lh = parseFloat(cs.lineHeight);
    const left = parseFloat(cs.paddingLeft) + (ch - word.length) * charW - ed.scrollLeft;
    let top = parseFloat(cs.paddingTop) + (line + 1) * lh - ed.scrollTop + 2;
    if (top + list.offsetHeight > wrap.clientHeight) top -= lh + list.offsetHeight + 4;
    list.style.left = Math.max(4, Math.min(left, wrap.clientWidth - list.offsetWidth - 4)) + 'px';
    list.style.top = Math.max(4, top) + 'px';
  }

  function move(d) {
    sel = (sel + d + items.length) % items.length;
    [...list.children].forEach((li, i) => li.setAttribute('aria-selected', i === sel));
    list.children[sel].scrollIntoView({ block: 'nearest' });
    ed.setAttribute('aria-activedescendant', 'sg-' + sel);
  }

  // VS Code snippet text: ${1:default}, ${1|a,b|}, $1. Returns the text and the
  // range of the first stop, which gets selected so typing replaces it.
  function expand(snippet) {
    let text = '', stop = null, end = null, last = 0;
    for (const m of snippet.matchAll(/\$\{(\d+):([^}]*)\}|\$\{(\d+)\|([^|]*)\|\}|\$(\d+)/g)) {
      text += snippet.slice(last, m.index);
      last = m.index + m[0].length;
      const n = m[1] || m[3] || m[5], value = m[2] ?? (m[4] ? m[4].split(',')[0] : '');
      if (n === '0') end = text.length;
      else if (!stop) stop = [text.length, text.length + value.length];
      text += value;
    }
    text += snippet.slice(last);
    return { text, stop: stop || (end != null ? [end, end] : [text.length, text.length]) };
  }

  function accept(i) {
    const it = items[i];
    close();
    const start = ed.selectionStart - word.length;
    const { text, stop } = expand(it.insert);
    replaceRange(start, ed.selectionStart, text); // app.js: keeps undo history
    ed.setSelectionRange(start + stop[0], start + stop[1]);
    if (/:\s*$/.test(text)) setTimeout(() => update(true)); // after a key its values, after a group its keys
  }

  function close() {
    list.hidden = true;
    ed.removeAttribute('aria-activedescendant');
  }

  // Capture phase: runs before app.js's Tab and Escape handling.
  ed.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === ' ') { e.preventDefault(); return update(true); }
    if (!open()) return;
    const k = e.key;
    if (k === 'ArrowDown' || k === 'ArrowUp') move(k === 'ArrowDown' ? 1 : -1);
    else if (k === 'Enter' || k === 'Tab') accept(sel);
    else if (k === 'Escape') close();
    else return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }, true);
  ed.addEventListener('input', (e) => {
    // One typed character: programmatic edits (templates, theme picker) insert more.
    if (e.inputType === 'insertText' && e.data && e.data.length === 1) update(/[:\s`{,|]/.test(e.data));
    else if (e.inputType === 'deleteContentBackward' && open()) update(true);
    else close();
  });
  ed.addEventListener('blur', close);
  ed.addEventListener('scroll', close);
  ed.addEventListener('click', close);
})();
