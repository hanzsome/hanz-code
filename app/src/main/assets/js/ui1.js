/* HANZ CODE — ui1.js
 * Helper DOM, sheet, render chat (rail), kartu tool, composer, slash command. */
(function (W) {
'use strict';
const HZ = (W.HZ = W.HZ || {});
const { U, Host } = HZ;
const A = HZ.agent;
const ui = (HZ.ui = {});
const st = (ui.st = { settings: null, S: null, atts: [], stick: true, perm: {}, running: false });
const $ = (id) => document.getElementById(id);
ui.$ = $;

function el(tag, props, ...kids) {
  const e = document.createElement(tag);
  if (props) {
    for (const k of Object.keys(props)) {
      const v = props[k];
      if (v == null || v === false) continue;
      if (k === 'class') e.className = v;
      else if (k === 'html') e.innerHTML = v;
      else if (k === 'text') e.textContent = v;
      else if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), v);
      else if (v === true) e.setAttribute(k, '');
      else e.setAttribute(k, v);
    }
  }
  for (const c of kids.flat(2)) if (c != null && c !== false) e.append(c.nodeType ? c : document.createTextNode(String(c)));
  return e;
}
ui.el = el;

const PATHS = {
  menu: '<line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="18" x2="21" y2="18"/>',
  x: '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
  plus: '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>',
  up: '<line x1="12" y1="19" x2="12" y2="5"/><polyline points="5 12 12 5 19 12"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor"/>',
  folder: '<path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>',
  file: '<path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><polyline points="13 2 13 9 20 9"/>',
  terminal: '<polyline points="4 17 10 11 4 5"/><line x1="12" y1="19" x2="20" y2="19"/>',
  sliders: '<line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><line x1="1" y1="14" x2="7" y2="14"/><line x1="9" y1="8" x2="15" y2="8"/><line x1="17" y1="16" x2="23" y2="16"/>',
  trash: '<polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>',
  search: '<circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>',
  globe: '<circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  list: '<line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/>',
  play: '<polygon points="5 3 19 12 5 21 5 3"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/>',
  phone: '<rect x="5" y="2" width="14" height="20" rx="2"/><line x1="12" y1="18" x2="12.01" y2="18"/>',
  chat: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
  down: '<line x1="12" y1="5" x2="12" y2="19"/><polyline points="19 12 12 19 5 12"/>',
  back: '<polyline points="14 9 9 4 4 9"/><path d="M20 20h-7a4 4 0 0 1-4-4V4"/>',
  eye: '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>',
  alert: '<path d="M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>',
};
const ic = (n, s) => '<svg viewBox="0 0 24 24" width="' + (s || 22) + '" height="' + (s || 22) + '" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + (PATHS[n] || '') + '</svg>';
ui.ic = ic;

let toastT = 0;
function toast(msg, ms) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('on');
  clearTimeout(toastT);
  toastT = setTimeout(() => t.classList.remove('on'), ms || 2200);
}
ui.toast = toast;

/* ---------- sheet ---------- */
const layer = $('layer');
const sheets = [];
function openSheet(title, build, opts) {
  opts = opts || {};
  const wrap = el('div', { class: 'ov' });
  const sheet = el('div', { class: 'sheet' + (opts.full ? ' full' : '') });
  const tt = el('b', { text: title });
  const head = el('div', { class: 'sheet-h' }, tt, opts.noClose ? null : el('button', { class: 'ib', 'aria-label': 'Tutup', html: ic('x'), onclick: () => api.close() }));
  const body = el('div', { class: 'sheet-b' });
  sheet.append(head, body);
  wrap.append(sheet);
  layer.append(wrap);
  wrap.addEventListener('click', (e) => { if (e.target === wrap && !opts.modal) api.close(); });
  const api = {
    el: sheet, body, closed: false,
    setTitle(t) { tt.textContent = t; },
    close(v) {
      if (api.closed) return;
      api.closed = true;
      const i = sheets.indexOf(api);
      if (i >= 0) sheets.splice(i, 1);
      wrap.classList.add('out');
      setTimeout(() => wrap.remove(), 160);
      if (opts.onClose) opts.onClose(v);
    },
  };
  sheets.push(api);
  build(body, api);
  return api;
}
ui.openSheet = openSheet;
const closeAllSheets = () => { for (const s of sheets.slice()) s.close(); };
ui.closeAllSheets = closeAllSheets;

function confirmDlg(title, msg, ok, danger) {
  return new Promise((resolve) => {
    let v = false;
    openSheet(title, (body, api) => {
      body.append(
        el('p', { class: 'muted', text: msg || '', style: 'margin:4px 0 10px' }),
        el('div', { class: 'btns' },
          el('button', { class: 'btn ' + (danger ? 'danger' : 'amber'), text: ok || 'Ya', onclick: () => { v = true; api.close(); } }),
          el('button', { class: 'btn ghost', text: 'Batal', onclick: () => api.close() }))
      );
    }, { onClose: () => resolve(v) });
  });
}
ui.confirmDlg = confirmDlg;

/* ---------- drawer ---------- */
let drawerOn = false;
function closeDrawer() { drawerOn = false; $('drawer').classList.remove('on'); $('scrim').classList.remove('on'); }
function buildDrawer() {
  const d = $('drawer');
  d.innerHTML = '';
  const list = el('div', { class: 'dr-l' });
  const idx = A.store.index;
  if (!idx.length) list.append(el('div', { class: 'muted', style: 'padding:16px', text: 'Belum ada riwayat.' }));
  for (const s of idx) {
    const on = st.S && st.S.id === s.id;
    list.append(el('div', { class: 'dr-i' + (on ? ' on' : '') },
      el('button', { class: 'b', onclick: () => { closeDrawer(); openSession(s.id); } }, el('b', { text: s.title || 'Chat' }), el('span', { text: U.baseName(s.cwd || '') + ' · ' + U.ago(s.updated) })),
      el('button', { class: 'ib', 'aria-label': 'Hapus', html: ic('trash', 18), onclick: async () => {
        if (!(await confirmDlg('Hapus chat ini?', s.title, 'Hapus', true))) return;
        await A.store.remove(s.id);
        if (on) newChat();
        buildDrawer();
      } })));
  }
  d.append(el('div', { class: 'dr-h' }, el('span', { text: 'Riwayat' }), el('button', { class: 'btn amber', text: 'Chat baru', onclick: () => { closeDrawer(); newChat(); } })), list);
}
function openDrawer() { buildDrawer(); drawerOn = true; $('drawer').classList.add('on'); $('scrim').classList.add('on'); }
ui.closeDrawer = closeDrawer;

/* ---------- chat ---------- */
const chat = $('chat');
const msgs = $('msgs');
const cur = { turn: null, live: null, cards: new Map() };
const nearBottom = () => chat.scrollHeight - chat.scrollTop - chat.clientHeight < 90;
function scrollEnd(force) { if (force || st.stick) chat.scrollTop = chat.scrollHeight; }
chat.addEventListener('scroll', () => { st.stick = nearBottom(); $('bDown').hidden = st.stick; });

function describe(u) {
  const a = u.input || {};
  const rel = (p) => (p ? U.relTo(U.resolvePath(p, (st.S && st.S.cwd) || '/'), (st.S && st.S.cwd) || '/') : '');
  switch (u.name) {
    case 'bash': return { icon: 'terminal', verb: 'Menjalankan', target: String(a.command || '').split('\n')[0].slice(0, 90) };
    case 'read_file': return { icon: 'file', verb: 'Membaca', target: rel(a.path) + (a.offset ? ':' + a.offset : '') };
    case 'write_file': return { icon: 'edit', verb: 'Menulis', target: rel(a.path) };
    case 'edit_file': return { icon: 'edit', verb: 'Mengedit', target: rel(a.path) };
    case 'list_dir': return { icon: 'folder', verb: 'Melihat folder', target: rel(a.path || '.') };
    case 'glob': return { icon: 'search', verb: 'Mencari file', target: a.pattern || '' };
    case 'grep': return { icon: 'search', verb: 'Mencari teks', target: a.pattern || '' };
    case 'web_fetch': return { icon: 'globe', verb: 'Membuka', target: a.url || '' };
    case 'web_search': return { icon: 'globe', verb: 'Mencari web', target: a.query || '' };
    case 'todo_write': return { icon: 'list', verb: 'Memperbarui rencana', target: '' };
    case 'ask_user': return { icon: 'chat', verb: 'Bertanya', target: a.question || '' };
    case 'android': return { icon: 'phone', verb: 'Perangkat', target: a.action || '' };
    case 'preview': return { icon: 'play', verb: 'Preview', target: a.target || '' };
    default: return { icon: 'terminal', verb: u.name, target: '' };
  }
}

const pre = (text, cls) => el('pre', { class: cls || '', text });
const lbl = (t) => el('div', { class: 'lbl', text: t });
function diffView(oldS, newS) {
  const box = el('pre');
  oldS.split('\n').slice(0, 30).forEach((l) => box.append(el('span', { class: 'dl del', text: '- ' + l })));
  newS.split('\n').slice(0, 30).forEach((l) => box.append(el('span', { class: 'dl add', text: '+ ' + l })));
  return box;
}
function inputView(u) {
  const a = u.input || {};
  if (u.name === 'bash') return [lbl('perintah'), pre('$ ' + a.command + (a.cwd ? '\n# cwd: ' + a.cwd : ''))];
  if (u.name === 'write_file') {
    const lines = String(a.content || '').split('\n');
    return [lbl(a.path + ' · ' + lines.length + ' baris'), pre(U.clip(lines.slice(0, 60).join('\n'), 4000) + (lines.length > 60 ? '\n…' : ''))];
  }
  if (u.name === 'edit_file') return [lbl(a.path + (a.replace_all ? ' · semua kemunculan' : '')), diffView(String(a.old_string || ''), String(a.new_string || ''))];
  if (u.name === 'todo_write') return [pre((a.todos || []).map((t) => (t.status === 'completed' ? '[x] ' : t.status === 'in_progress' ? '[>] ' : '[ ] ') + t.content).join('\n'))];
  return [pre(JSON.stringify(a, null, 1))];
}

function toolCard(u, res) {
  const d = describe(u);
  const seg = el('div', { class: 'seg tool st-wait' });
  const ms = el('span', { class: 'ms' });
  const body = el('div', { class: 'tb' }, inputView(u));
  seg.append(el('details', { class: 'tool' }, el('summary', {}, el('span', { class: 'ti', html: ic(d.icon, 16) }), el('span', { class: 'verb', text: d.verb }), el('span', { class: 'tgt', text: d.target }), ms), body));
  const api = {
    seg,
    setState(s) { seg.className = 'seg tool st-' + s; },
    finish(r, state, t) {
      seg.className = 'seg tool st-' + (state || (r.is_error ? 'error' : 'ok'));
      if (t >= 800) ms.textContent = (t / 1000).toFixed(1) + 's';
      if (!(u.name === 'todo_write' && !r.is_error)) body.append(lbl(r.is_error ? 'error' : 'hasil'), pre(U.clip(r.content, 5000), r.is_error ? 'err' : ''));
    },
  };
  cur.cards.set(u.id, api);
  if (res) api.finish(res, res.is_error ? (/^Dibatalkan|menolak|Mode Rencana/.test(res.content) ? 'denied' : 'error') : 'ok');
  return seg;
}

function textSeg(text) { return el('div', { class: 'seg text' }, el('div', { class: 'md', html: HZ.md(text) })); }
function thinkSeg(text) { return el('div', { class: 'seg text' }, el('details', { class: 'think' }, el('summary', { text: 'Pikiran agent' }), el('div', { class: 'tt', text }))); }

function ensureTurn() {
  if (!cur.turn) { cur.turn = el('div', { class: 'turn' }); msgs.append(cur.turn); }
  return cur.turn;
}

function addMessage(m, results, old) {
  if (m.role === 'user') {
    if (m.content.every((b) => b.type === 'tool_result')) return;
    const txt = m.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n');
    cur.turn = null;
    if (/^\[Ringkasan percakapan sebelumnya/.test(txt)) { msgs.append(el('div', { class: 'divider', text: 'ringkasan konteks lama' })); return; }
    const imgs = m.content.filter((b) => b.type === 'image');
    msgs.append(el('div', { class: 'user' + (old ? ' old' : '') },
      imgs.length ? el('div', { class: 'u-imgs' }, imgs.map((i) => el('img', { src: 'data:' + i.mime + ';base64,' + i.data }))) : null,
      el('div', { text: txt })));
    return;
  }
  const turn = ensureTurn();
  if (old) turn.classList.add('old');
  for (const b of m.content) {
    if (b.type === 'text' && b.text) turn.append(textSeg(b.text));
    else if (b.type === 'thinking' && b.thinking) turn.append(thinkSeg(b.thinking));
    else if (b.type === 'tool_use') turn.append(toolCard(b, results.get(b.id) || null));
  }
}

const STARTS = [
  ['Bikin web app', 'Satu file HTML yang langsung jalan di HP', 'Bikinin web app catatan keuangan satu file HTML, tampilan mobile, simpan data di localStorage.'],
  ['Jelasin proyek ini', 'Baca folder kerja dan ringkas isinya', 'Jelasin isi folder kerja ini: struktur, file penting, dan cara jalaninnya.'],
  ['Benerin error', 'Jalanin script, baca error, perbaiki sampai beres', 'Jalanin script di folder kerja. Kalau error, baca lognya dan benerin sampai jalan.'],
  ['Cek Termux', 'Lihat node, python, git, ffmpeg yang terpasang', 'Cek tool apa saja yang sudah ada di Termux (node, python, git, ffmpeg) dan install yang kurang.'],
];
function needRow(text, label, fn) {
  return el('div', { class: 'need' }, el('span', { html: ic('alert', 18) }), el('span', { text }), label ? el('button', { class: 'btn', text: label, onclick: fn }) : null);
}
function renderWelcome() {
  const box = el('div', { class: 'hello' }, el('h1', { html: 'HANZ <i>CODE</i>' }), el('p', { text: 'Agent coding di HP lu. Nulis file, jalanin perintah, benerin error sampai kelar.' }));
  const starts = el('div', { class: 'starts' });
  for (const s of STARTS) starts.append(el('button', { class: 'start', onclick: () => ui.setInput(s[2]) }, el('b', { text: s[0] }), el('span', { text: s[1] })));
  box.append(starts);
  const need = el('div', { class: 'todoCheck' });
  if (!st.settings.providers.length) need.append(needRow('Provider AI belum diatur', 'Atur', () => ui.openProviderForm(null, true)));
  if (st.perm && st.perm.storage === false) need.append(needRow('Akses semua file belum aktif', 'Aktifkan', () => Host.call('perm.request', { name: 'storage' })));
  if (HZ.env && HZ.env.termuxInstalled === false) need.append(needRow('Termux belum terpasang: shell terbatas (tanpa node/python/git)'));
  else if (st.perm && st.perm.termux === false) need.append(needRow('Izin "Run commands in Termux" belum aktif', 'Atur', () => ui.openSettings()));
  box.append(need);
  msgs.append(box);
}

function renderSession(S) {
  msgs.innerHTML = '';
  cur.turn = null;
  cur.live = null;
  cur.cards.clear();
  const results = new Map();
  for (const m of (S.archive || []).concat(S.messages)) for (const b of m.content) if (b.type === 'tool_result') results.set(b.tool_use_id, b);
  if (!S.messages.length && !(S.archive || []).length) renderWelcome();
  else {
    for (const m of S.archive || []) addMessage(m, results, true);
    if ((S.archive || []).length) { msgs.append(el('div', { class: 'divider', text: 'konteks lama diringkas' })); cur.turn = null; }
    for (const m of S.messages) addMessage(m, results, false);
  }
  renderTodos(S.todos);
  updateMeta();
  st.stick = true;
  scrollEnd(true);
}
ui.renderSession = renderSession;

/* ---------- todo & meta ---------- */
function renderTodos(list) {
  const box = $('todo');
  if (!list || !list.length) { box.hidden = true; box.innerHTML = ''; return; }
  const done = list.filter((t) => t.status === 'completed').length;
  const act = list.find((t) => t.status === 'in_progress') || list.find((t) => t.status === 'pending');
  const wasOpen = !!(box.firstChild && box.firstChild.open);
  box.hidden = false;
  box.innerHTML = '';
  box.append(el('details', { open: wasOpen },
    el('summary', {}, el('span', { class: 'tcount', text: done + '/' + list.length }), el('span', { class: 'grow', text: act ? act.content : 'Semua beres' })),
    el('ul', {}, list.map((t) => el('li', { class: t.status }, el('i'), el('span', { text: t.content }))))));
}

const MODES = [['ask', 'Tanya'], ['auto-edit', 'Auto-edit'], ['auto', 'Otonom'], ['plan', 'Rencana']];
const modeOf = () => (st.S && st.S.mode) || st.settings.mode || 'auto-edit';
function updateMeta() {
  const S = st.S;
  if (!S) return;
  const m = modeOf();
  const b = $('bMode');
  b.textContent = (MODES.find((x) => x[0] === m) || MODES[1])[1];
  b.className = 'chip m-' + m;
  $('bCwd').textContent = S.cwd.split('/').filter(Boolean).slice(-2).join('/') || '/';
  $('tTitle').textContent = S.title === 'Chat baru' ? 'HANZ CODE' : S.title;
  const cfg = A.providerOf(st.settings, S);
  $('tSub').textContent = cfg ? cfg.model : 'provider belum diatur';
  $('tok').textContent = S.usage && (S.usage.in || S.usage.out) ? 'in ' + U.fmtTok(S.usage.in) + ' · out ' + U.fmtTok(S.usage.out) : '';
}
ui.updateMeta = updateMeta;

/* ---------- callback buat agent ---------- */
const cb = {};
cb.onMessage = (m) => {
  if (m.role === 'user' && m.content.every((b) => b.type === 'tool_result')) return;
  addMessage(m, new Map(), false);
  updateMeta();
  scrollEnd(m.role === 'user');
};
cb.streamStart = () => {
  const turn = ensureTurn();
  const think = el('details', { class: 'think', hidden: true }, el('summary', { text: 'Berpikir…' }), el('div', { class: 'tt' }));
  const body = el('div', { class: 'md' });
  const note = el('div', { class: 'live-s' }, el('span', { class: 'dots', text: 'bekerja' }));
  const seg = el('div', { class: 'seg live' }, think, body, note);
  turn.append(seg);
  cur.live = { seg, think, tt: think.lastChild, body, note, text: '', thought: '', tool: '', t: 0 };
  scrollEnd();
};
function liveFlush() {
  const L = cur.live;
  if (!L) return;
  L.t = 0;
  if (L.thought) { L.think.hidden = false; L.tt.textContent = L.thought; }
  L.body.innerHTML = HZ.md(L.text);
  L.note.firstChild.textContent = L.tool ? 'menyusun ' + L.tool : L.text ? 'menulis' : L.thought ? 'berpikir' : 'bekerja';
  scrollEnd();
}
const liveSoon = () => { const L = cur.live; if (L && !L.t) L.t = setTimeout(liveFlush, 70); };
cb.streamText = (d) => { if (cur.live) { cur.live.text += d; liveSoon(); } };
cb.streamThink = (d) => { if (cur.live) { cur.live.thought += d; liveSoon(); } };
cb.streamTool = (n) => { if (cur.live) { cur.live.tool = n; liveSoon(); } };
cb.streamReset = () => { if (cur.live) { cur.live.text = ''; cur.live.thought = ''; cur.live.tool = ''; liveSoon(); } };
cb.streamEnd = () => { const L = cur.live; if (L) { clearTimeout(L.t); L.seg.remove(); cur.live = null; } };
cb.toolStart = (u) => { const c = cur.cards.get(u.id); if (c) c.setState('run'); scrollEnd(); };
cb.toolEnd = (u, r, state, ms) => { const c = cur.cards.get(u.id); if (c) c.finish(r, state, ms); scrollEnd(); };
cb.todos = renderTodos;
cb.usage = updateMeta;
cb.notice = (text, kind, extra) => {
  const n = el('div', { class: 'notice ' + (kind || 'info') }, el('span', { class: 'grow', text }));
  if (extra && extra.retry) n.append(el('button', { class: 'btn', text: 'Coba lagi', onclick: () => { n.remove(); startRun(null); } }));
  msgs.append(n);
  cur.turn = null;
  scrollEnd();
};
cb.onCompact = (S) => renderSession(S);
cb.onDone = (status) => {
  setRunning(false);
  if (document.hidden) {
    const S = st.S;
    let last = '';
    for (let i = S.messages.length - 1; i >= 0 && !last; i--) if (S.messages[i].role === 'assistant') last = S.messages[i].content.filter((b) => b.type === 'text').map((b) => b.text).join(' ');
    Host.call('device', { action: 'notify', title: status === 'done' ? 'Agent selesai' : 'Agent berhenti', text: (last || S.title).replace(/\s+/g, ' ').slice(0, 140) }).catch(() => {});
  }
};

function bgNotify(title, text) { if (document.hidden) Host.call('device', { action: 'notify', title, text }).catch(() => {}); }

function permDetail(req) {
  const a = req.input || {};
  const d = describe({ name: req.tool, input: a });
  const box = el('div', { class: 'tb', style: 'border:0;padding:0' });
  if (req.tool === 'bash') box.append(lbl('perintah'), pre('$ ' + a.command), lbl('folder'), pre(a.cwd || req.cwd));
  else for (const n of inputView({ name: req.tool, input: a })) box.append(n);
  if (!box.firstChild) box.append(pre(d.target));
  return box;
}
cb.confirm = (req) => new Promise((resolve) => {
  let done = false;
  const fin = (v) => { if (!done) { done = true; resolve(v); } };
  const d = describe({ name: req.tool, input: req.input });
  bgNotify('Agent butuh izin', d.verb + ' ' + d.target);
  openSheet(req.danger ? 'Perintah berisiko' : 'Agent minta izin', (body, api) => {
    body.append(
      el('div', { class: 'perm-h' + (req.danger ? ' danger' : '') }, el('span', { html: ic(req.danger ? 'alert' : d.icon, 20) }), el('span', { text: d.verb })),
      permDetail(req),
      el('div', { class: 'btns' },
        el('button', { class: 'btn amber', text: 'Izinkan', onclick: () => { fin('once'); api.close(); } }),
        req.danger ? null : el('button', { class: 'btn', text: 'Selalu izinkan (' + (req.tool === 'bash' ? String((req.input.command || '').trim().split(/\s+/)[0]) : d.verb) + ')', onclick: () => { fin('always'); api.close(); } }),
        el('button', { class: 'btn ghost', text: 'Tolak', onclick: () => { fin('deny'); api.close(); } }))
    );
  }, { modal: true, onClose: () => fin('deny') });
});
cb.ask = (q, options) => new Promise((resolve) => {
  let done = false;
  const fin = (v) => { if (!done) { done = true; resolve(v); } };
  bgNotify('Agent nanya', q);
  openSheet('Agent nanya', (body, api) => {
    const inp = el('input', { type: 'text', placeholder: 'Ketik jawaban…' });
    const send = (v) => { if (!String(v).trim()) return; fin(String(v).trim()); api.close(); };
    body.append(el('p', { text: q, style: 'margin:4px 0 8px;white-space:pre-wrap' }));
    if (options.length) body.append(el('div', { class: 'opts' }, options.map((o) => el('button', { class: 'btn', text: o, onclick: () => send(o) }))));
    body.append(inp, el('div', { class: 'btns' }, el('button', { class: 'btn amber', text: 'Kirim jawaban', onclick: () => send(inp.value) })));
  }, { modal: true, onClose: () => fin(null) });
});
ui.cb = cb;

/* ---------- composer ---------- */
const inp = $('inp');
function autosize() { inp.style.height = 'auto'; inp.style.height = Math.min(inp.scrollHeight, 140) + 'px'; }
ui.setInput = (t) => { inp.value = t; autosize(); inp.focus(); };
ui.onShared = (t) => ui.setInput(t);

function setRunning(b) {
  st.running = b;
  const s = $('bSend');
  s.className = 'send' + (b ? ' stop' : '');
  s.innerHTML = ic(b ? 'stop' : 'up', 22);
  s.setAttribute('aria-label', b ? 'Stop' : 'Kirim');
}
function stopRun() { A.abort(); closeAllSheets(); }

async function startRun(content) {
  const S = st.S;
  if (A.isRunning()) return;
  if (!st.settings.providers.length) { toast('Atur provider AI dulu'); ui.openProviderForm(null, true); return; }
  const last = S.messages[S.messages.length - 1];
  if (!content && !(last && last.role === 'user')) { toast('Nggak ada yang perlu dilanjutin'); return; }
  if (!S.messages.length) { msgs.innerHTML = ''; cur.turn = null; cur.cards.clear(); }
  setRunning(true);
  try { await Host.call('fs.mkdirs', { path: S.cwd }); } catch (e) { /* tool bakal lapor sendiri kalau gagal */ }
  st.stick = true;
  await A.run(S, content, cb, st.settings);
  if (drawerOn) buildDrawer();
}
ui.startRun = startRun;

async function send() {
  const text = inp.value.trim();
  if (!text && !st.atts.length) return;
  if (text.startsWith('/') && !st.atts.length) {
    inp.value = '';
    autosize();
    hideSlash();
    if (await slash(text)) return;
    toast('Perintah nggak dikenal. Ketik /help');
    return;
  }
  if (A.isRunning()) { toast('Agent masih jalan. Tekan stop dulu.'); return; }
  const content = [];
  if (text) content.push({ type: 'text', text });
  for (const a of st.atts) content.push({ type: 'image', mime: a.mime, data: a.data });
  inp.value = '';
  st.atts = [];
  renderAtts();
  autosize();
  hideSlash();
  startRun(content);
}

/* gambar */
function readImage(file) {
  return new Promise((res, rej) => {
    const fr = new FileReader();
    fr.onerror = () => rej(new Error('Gagal baca gambar'));
    fr.onload = () => {
      const img = new Image();
      img.onerror = () => rej(new Error('Gambar rusak'));
      img.onload = () => {
        const k = Math.min(1, 1568 / Math.max(img.width, img.height));
        const cv = document.createElement('canvas');
        cv.width = Math.round(img.width * k);
        cv.height = Math.round(img.height * k);
        cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
        const url = cv.toDataURL('image/jpeg', 0.85);
        res({ mime: 'image/jpeg', data: url.split(',')[1], url });
      };
      img.src = fr.result;
    };
    fr.readAsDataURL(file);
  });
}
function renderAtts() {
  const box = $('atts');
  box.innerHTML = '';
  st.atts.forEach((a, i) => box.append(el('div', { class: 'att' }, el('img', { src: a.url }), el('button', { 'aria-label': 'Hapus gambar', html: ic('x', 12), onclick: () => { st.atts.splice(i, 1); renderAtts(); } }))));
}

/* slash command */
const CMDS = [
  ['/new', 'Chat baru', 0], ['/compact', 'Ringkas konteks biar hemat token', 0], ['/plan', 'Mode rencana (hanya baca)', 0],
  ['/mode', 'Ganti mode: ask | auto-edit | auto | plan', 1], ['/model', 'Ganti provider untuk chat ini', 0],
  ['/init', 'Bikin HANZ.md (ringkasan proyek buat agent)', 0], ['/undo', 'Batalin perubahan file terakhir', 0],
  ['/cd', 'Ganti folder kerja: /cd <path>', 1], ['/files', 'Buka file manager', 0], ['/cost', 'Pemakaian token chat ini', 0],
  ['/export', 'Simpan chat ke file .md', 0], ['/settings', 'Pengaturan', 0], ['/help', 'Daftar perintah', 0],
];
function hideSlash() { $('slash').hidden = true; }
function slashMenu() {
  const v = inp.value;
  const box = $('slash');
  if (!v.startsWith('/') || v.includes(' ')) { box.hidden = true; return; }
  const hits = CMDS.filter((c) => c[0].startsWith(v.toLowerCase())).slice(0, 6);
  if (!hits.length) { box.hidden = true; return; }
  box.innerHTML = '';
  for (const c of hits) {
    box.append(el('button', { onclick: () => { if (c[2]) { ui.setInput(c[0] + ' '); box.hidden = true; } else { inp.value = c[0]; send(); } } }, el('b', { text: c[0] }), el('span', { text: c[1] })));
  }
  box.hidden = false;
}

function toMarkdown(S) {
  const out = ['# ' + S.title, '', '_Folder kerja: ' + S.cwd + '_', ''];
  for (const m of (S.archive || []).concat(S.messages)) {
    for (const b of m.content) {
      if (b.type === 'text') out.push((m.role === 'user' ? '## Kamu\n' : '## Agent\n') + b.text + '\n');
      else if (b.type === 'tool_use') out.push('**' + b.name + '** `' + U.clip(JSON.stringify(b.input), 300) + '`\n');
      else if (b.type === 'tool_result') out.push('```\n' + U.clip(b.content, 1500) + '\n```\n');
    }
  }
  return out.join('\n');
}

async function slash(text) {
  const parts = text.trim().split(/\s+/);
  const cmd = parts[0].toLowerCase();
  const arg = parts.slice(1).join(' ');
  const S = st.S;
  const info = (t, k) => cb.notice(t, k || 'info');
  const busy = () => { if (A.isRunning()) { toast('Tunggu agent selesai (atau tekan stop)'); return true; } return false; };
  switch (cmd) {
    case '/new': case '/clear': if (!busy()) newChat(); return true;
    case '/compact': if (!busy()) { setRunning(true); await A.compactNow(S, st.settings, cb); setRunning(false); renderSession(S); } return true;
    case '/plan': S.mode = 'plan'; updateMeta(); info('Mode Rencana: agent cuma baca & nyusun rencana. Ganti mode lewat chip di bawah buat eksekusi.'); return true;
    case '/mode': {
      const m = MODES.find((x) => x[0] === arg.toLowerCase());
      if (!m) { info('Pakai: /mode ask | auto-edit | auto | plan'); return true; }
      S.mode = m[0]; updateMeta(); A.store.saveSoon(S); info('Mode: ' + m[1]); return true;
    }
    case '/model': {
      openSheet('Pilih provider', (body, api) => {
        if (!st.settings.providers.length) body.append(el('p', { class: 'muted', text: 'Belum ada provider.' }));
        for (const p of st.settings.providers) {
          body.append(el('button', { class: 'card prov', style: 'width:100%', onclick: () => { S.providerId = p.id; A.store.saveSoon(S); updateMeta(); api.close(); toast('Provider: ' + p.name); } },
            el('div', { class: 'b' }, el('b', { text: p.name }), el('span', { text: p.model }))));
        }
      });
      return true;
    }
    case '/init': if (!busy()) startRun([{ type: 'text', text: 'Jelajahi folder kerja ini lalu buat atau perbarui file HANZ.md berisi: tujuan proyek, struktur folder, cara menjalankan/build/test, dan konvensi kode. Singkat, maksimal 60 baris.' }]); return true;
    case '/undo': {
      if (busy()) return true;
      try { info(await HZ.tools.undoLast(S)); A.store.saveSoon(S); } catch (e) { info('Gagal undo: ' + e.message, 'error'); }
      return true;
    }
    case '/cd': {
      if (!arg) { info('Folder kerja sekarang: ' + S.cwd); return true; }
      const p = U.resolvePath(arg, S.cwd);
      try {
        const r = await Host.call('fs.stat', { path: p });
        if (!r.exists || !r.dir) { info('Bukan folder: ' + p, 'error'); return true; }
        S.cwd = p; updateMeta(); A.store.saveSoon(S); info('Folder kerja: ' + p);
      } catch (e) { info(e.message, 'error'); }
      return true;
    }
    case '/files': ui.openFiles(); return true;
    case '/settings': ui.openSettings(); return true;
    case '/cost': info('Token chat ini: masuk ' + U.fmtTok(S.usage.in) + ', keluar ' + U.fmtTok(S.usage.out) + '. Prompt caching Anthropic otomatis aktif.'); return true;
    case '/export': {
      const p = S.cwd + '/.hanz/exports/' + (S.title.replace(/[^\w-]+/g, '_').slice(0, 40) || 'chat') + '.md';
      try { await Host.call('fs.write', { path: p, text: toMarkdown(S) }); info('Chat disimpan: ' + p); } catch (e) { info('Gagal simpan: ' + e.message, 'error'); }
      return true;
    }
    case '/help': info(CMDS.map((c) => c[0] + '  ' + c[1]).join('\n')); return true;
    default: return false;
  }
}

/* ---------- sesi ---------- */
function newChat() {
  if (A.isRunning()) { toast('Tunggu agent selesai (atau tekan stop)'); return; }
  st.S = A.store.newSession(st.settings.workspace, null);
  renderSession(st.S);
}
async function openSession(id) {
  if (A.isRunning()) { toast('Tunggu agent selesai (atau tekan stop)'); return; }
  const S = await A.store.loadSession(id);
  if (!S) { toast('Chat nggak ketemu'); return; }
  st.S = S;
  renderSession(S);
}
ui.newChat = newChat;
ui.openSession = openSession;

/* ---------- wiring ---------- */
$('bMenu').innerHTML = ic('menu');
$('bFiles').innerHTML = ic('folder');
$('bSet').innerHTML = ic('sliders');
$('bAtt').innerHTML = ic('image');
$('bDown').innerHTML = ic('down', 18);
setRunning(false);
$('bMenu').onclick = openDrawer;
$('bFiles').onclick = () => ui.openFiles();
$('bSet').onclick = () => ui.openSettings();
$('bCwd').onclick = () => ui.openFiles();
$('bDown').onclick = () => { st.stick = true; scrollEnd(true); };
$('scrim').onclick = closeDrawer;
$('bSend').onclick = () => { if (st.running) stopRun(); else send(); };
$('bAtt').onclick = () => $('fileIn').click();
$('fileIn').onchange = async (e) => {
  for (const f of Array.from(e.target.files || [])) {
    try { st.atts.push(await readImage(f)); } catch (x) { toast(x.message); }
  }
  e.target.value = '';
  renderAtts();
};
inp.addEventListener('input', () => { autosize(); slashMenu(); });
$('bMode').onclick = async () => {
  const S = st.S;
  const next = MODES[(MODES.findIndex((x) => x[0] === modeOf()) + 1) % MODES.length][0];
  if (next === 'auto' && !(await confirmDlg('Mode Otonom', 'Agent bakal nulis file dan jalanin perintah tanpa nanya dulu (yang berisiko tetap nanya). Yakin?', 'Aktifkan', false))) return;
  S.mode = next;
  updateMeta();
  A.store.saveSoon(S);
};
msgs.addEventListener('click', (e) => {
  const t = e.target;
  const cp = t.closest && t.closest('.copy');
  if (cp) {
    const text = cp.closest('.code').querySelector('pre').textContent;
    Host.call('device', { action: 'clipboard_set', text }).then(() => toast('Disalin')).catch(() => toast('Gagal menyalin'));
    return;
  }
  const a = t.closest && t.closest('a[data-x]');
  if (a) { e.preventDefault(); Host.call('device', { action: 'open_url', url: a.getAttribute('href') }).catch(() => {}); }
});

ui.permHooks = [];
ui.onResume = () => {
  Host.call('perm.status').then((p) => {
    st.perm = p;
    for (const f of ui.permHooks) { try { f(); } catch (e) { /* abaikan */ } }
    if (st.S && !st.S.messages.length && !(st.S.archive || []).length && !A.isRunning()) renderSession(st.S);
  }).catch(() => {});
};
ui.back = () => {
  if (drawerOn) { closeDrawer(); return true; }
  const top = sheets[sheets.length - 1];
  if (top) { top.close(); return true; }
  if (!$('slash').hidden) { hideSlash(); return true; }
  return false;
};
W.addEventListener('error', (e) => toast('Error UI: ' + (e.message || 'tidak diketahui'), 4000));
W.addEventListener('unhandledrejection', (e) => { console.error(e.reason); toast('Error: ' + ((e.reason && e.reason.message) || e.reason), 4000); });
})(window);
