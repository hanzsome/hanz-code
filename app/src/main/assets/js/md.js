/* HANZ CODE — md.js
 * Markdown -> HTML. Semua teks di-escape dulu, jadi aman dari XSS.
 * Kode yang belum ditutup (saat streaming) tetap dirender sebagai blok kode. */
(function (W) {
'use strict';
const HZ = (W.HZ = W.HZ || {});
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const indentOf = (s) => {
  let n = 0;
  for (const c of s) { if (c === ' ') n++; else if (c === '\t') n += 4; else break; }
  return n;
};
const LI = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
const FENCE = /^\s*(`{3,}|~{3,})\s*([\w+#.-]*)\s*$/;
const TSEP = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;

function inline(t) {
  const hold = [];
  const keep = (html) => { hold.push(html); return '\u0001' + (hold.length - 1) + '\u0001'; };
  t = t.replace(/`([^`\n]+)`/g, (m, c) => keep('<code>' + esc(c) + '</code>'));
  t = esc(t);
  t = t.replace(/!\[([^\]]*)\]\((https?:\/\/[^)\s]+)\)/g, (m, a, u) => keep('<img alt="' + a + '" src="' + u + '" loading="lazy">'));
  t = t.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, (m, a, u) => keep('<a href="' + u + '" data-x="1">' + a + '</a>'));
  t = t.replace(/(^|[\s(])(https?:\/\/[^\s<]+[^\s<).,;:!?])/g, (m, p, u) => p + keep('<a href="' + u + '" data-x="1">' + u + '</a>'));
  t = t.replace(/\*\*([^*\n]+?)\*\*/g, '<strong>$1</strong>');
  t = t.replace(/(^|[^*\w])\*([^*\s][^*\n]*?)\*(?![*\w])/g, '$1<em>$2</em>');
  t = t.replace(/~~([^~\n]+?)~~/g, '<del>$1</del>');
  let guard = 0;
  while (/\u0001\d+\u0001/.test(t) && guard++ < 5) t = t.replace(/\u0001(\d+)\u0001/g, (m, i) => hold[+i]);
  return t;
}

function codeBlock(code, lang) {
  return '<div class="code"><div class="code-h"><span>' + esc(lang || 'teks') + '</span><button class="copy" type="button">Salin</button></div><pre><code>' + esc(code) + '</code></pre></div>';
}

function list(L, i) {
  const first = L[i].match(LI);
  const base = first[1].length;
  const tag = /\d/.test(first[2]) ? 'ol' : 'ul';
  const items = [];
  while (i < L.length) {
    const mm = L[i].match(LI);
    if (mm && mm[1].length === base) { items.push({ t: mm[3], sub: [] }); i++; continue; }
    if (/^\s*$/.test(L[i])) {
      let j = i;
      while (j < L.length && /^\s*$/.test(L[j])) j++;
      if (items.length && j < L.length && (LI.test(L[j]) ? indentOf(L[j]) >= base : indentOf(L[j]) > base)) { i = j; continue; }
      break;
    }
    if (items.length && indentOf(L[i]) > base) { items[items.length - 1].sub.push(L[i]); i++; continue; }
    break;
  }
  const html = '<' + tag + '>' + items.map((it) => {
    let s = '<li>' + inline(it.t);
    if (it.sub.length) {
      const mi = Math.min.apply(null, it.sub.filter((x) => x.trim()).map(indentOf));
      const re = new RegExp('^\\s{0,' + mi + '}');
      s += render(it.sub.map((x) => x.replace(re, '')).join('\n'));
    }
    return s + '</li>';
  }).join('') + '</' + tag + '>';
  return { html, next: i };
}

function render(src) {
  const L = String(src == null ? '' : src).replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  let i = 0;
  while (i < L.length) {
    const line = L[i];
    let m;
    if ((m = line.match(FENCE))) {
      const close = new RegExp('^\\s*' + (m[1][0] === '`' ? '`' : '~') + '{' + m[1].length + ',}\\s*$');
      const buf = [];
      i++;
      while (i < L.length && !close.test(L[i])) buf.push(L[i++]);
      i++;
      out.push(codeBlock(buf.join('\n'), m[2]));
      continue;
    }
    if (/^\s*$/.test(line)) { i++; continue; }
    if ((m = line.match(/^(#{1,6})\s+(.*?)\s*#*\s*$/))) {
      out.push('<h' + m[1].length + '>' + inline(m[2]) + '</h' + m[1].length + '>');
      i++;
      continue;
    }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) { out.push('<hr>'); i++; continue; }
    if (/^\s*>/.test(line)) {
      const buf = [];
      while (i < L.length && /^\s*>/.test(L[i])) buf.push(L[i++].replace(/^\s*>\s?/, ''));
      out.push('<blockquote>' + render(buf.join('\n')) + '</blockquote>');
      continue;
    }
    if (line.includes('|') && i + 1 < L.length && TSEP.test(L[i + 1]) && L[i + 1].includes('-')) {
      const cells = (s) => s.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
      const head = cells(line);
      i += 2;
      const rows = [];
      while (i < L.length && L[i].includes('|') && !/^\s*$/.test(L[i])) rows.push(cells(L[i++]));
      out.push('<div class="tbl"><table><thead><tr>' + head.map((c) => '<th>' + inline(c) + '</th>').join('') + '</tr></thead><tbody>' +
        rows.map((r) => '<tr>' + r.map((c) => '<td>' + inline(c) + '</td>').join('') + '</tr>').join('') + '</tbody></table></div>');
      continue;
    }
    if (LI.test(line)) { const r = list(L, i); out.push(r.html); i = r.next; continue; }
    const buf = [];
    while (i < L.length && !/^\s*$/.test(L[i]) && !FENCE.test(L[i]) && !/^#{1,6}\s/.test(L[i]) && !/^\s*>/.test(L[i]) && !(buf.length && LI.test(L[i]))) buf.push(L[i++]);
    if (!buf.length) buf.push(L[i++]);
    out.push('<p>' + buf.map(inline).join('<br>') + '</p>');
  }
  return out.join('');
}

HZ.md = render;
HZ.mdInline = inline;
})(window);
