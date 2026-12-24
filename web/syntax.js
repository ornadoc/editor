// Ornadoc syntax colors: a <pre> painted under the textarea, whose own text is
// transparent. Line based; front matter and code fences carry state across lines.
// shortcut: repaints the whole document per keystroke (fine to a few thousand lines); paint only the visible lines if it lags.
'use strict';
(function () {
  const ed = document.getElementById('src');
  const hl = document.getElementById('hl');
  const esc = (s) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  const t = (cls, s) => (s ? `<span class="t-${cls}">${esc(s)}</span>` : '');

  // key:value options after a block name or inside {...}
  function attrs(s) {
    return s.replace(/("[^"]*"?)|([\w-]+)(:)|([^\s"]+)|(\s+)/g, (m, str, key, colon, word, ws) =>
      str ? t('str', str) : key ? t('key', key) + t('punct', colon) : word ? t('word', word) : ws);
  }

  // Inline syntax in prose.
  const INLINE = /(`[^`]*`)|(\{\{[^}]*\}\})|(:[a-z][\w-]*)(\[[^\]]*\])(\{[^}]*\})?|(\*\*[^*]+\*\*)|(!?\[[^\]]*\]\([^)]*\))|(\|)/g;
  function inline(s) {
    let out = '', last = 0;
    for (const m of s.matchAll(INLINE)) {
      out += esc(s.slice(last, m.index));
      last = m.index + m[0].length;
      if (m[1]) out += t('code', m[1]);
      else if (m[2]) out += t('var', m[2]);
      else if (m[3]) out += t('inl', m[3]) + t('punct', m[4][0]) + esc(m[4].slice(1, -1)) + t('punct', m[4].slice(-1)) + (m[5] ? t('punct', '{') + attrs(m[5].slice(1, -1)) + t('punct', '}') : '');
      else if (m[6]) out += t('strong', m[6]);
      else if (m[7]) out += t('link', m[7]);
      else out += t('punct', m[8]);
    }
    return out + esc(s.slice(last));
  }

  function paint() {
    const lines = ed.value.split('\n');
    let fm = lines[0] === '---', fence = '';
    const out = lines.map((l, i) => {
      if (fm) {
        if (i > 0 && l.trim() === '---') { fm = false; return t('punct', l); }
        if (i === 0) return t('punct', l);
        if (/^\s*#/.test(l)) return t('com', l);
        const kv = /^(\s*)([\w-]+)(:)(.*)$/.exec(l);
        if (!kv) return esc(l);
        const val = /^(\s*(?:".*?"|'.*?')|.*?)((?:^|\s+)#(?:\s.*)?)?\s*$/.exec(kv[4])[1]; // the rest is a comment
        return kv[1] + t('key', kv[2]) + t('punct', kv[3]) + t('str', val) + t('com', kv[4].slice(val.length));
      }
      const f = /^(\s*)(```+|~~~+)(.*)$/.exec(l);
      if (fence) {
        if (f && f[2].startsWith(fence) && !f[3].trim()) { fence = ''; return f[1] + t('punct', f[2]); }
        return t('code', l);
      }
      if (f) { fence = f[2]; return f[1] + t('punct', f[2]) + t('kw', f[3].split(/\s/)[0]) + attrs(f[3].slice(f[3].split(/\s/)[0].length)); }
      const b = /^(\s*)(:{3,})(\s*)([\w-]*)(.*)$/.exec(l);
      if (b) return b[1] + t('punct', b[2]) + b[3] + t('kw', b[4]) + attrs(b[5]);
      if (/^#{1,6}\s/.test(l)) return t('h', l);
      if (l.trim() === '---') return t('sep', l);
      const li = /^(\s*)([-*+]|\d+\.|>)(\s.*)$/.exec(l);
      if (li) return li[1] + t('punct', li[2]) + inline(li[3]);
      return inline(l);
    });
    hl.innerHTML = out.join('\n') + '\n';
    sync();
  }
  function sync() {
    hl.scrollTop = ed.scrollTop;
    hl.scrollLeft = ed.scrollLeft;
  }

  let frame = 0;
  ed.addEventListener('input', () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(paint); });
  ed.addEventListener('scroll', sync);
  window.ornaSyntax = { paint };
})();
