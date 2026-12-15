'use strict';
/* Smoke test UI: jalanin ui1.js + ui2.js di atas DOM palsu mungil.
 * Tujuannya nangkep ReferenceError/TypeError & alur dasar (bukan tampilan visual). */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { makeSandbox, startLLM } = require('./harness');

const rm = (n) => { if (n.parent) { const i = n.parent.children.indexOf(n); if (i >= 0) n.parent.children.splice(i, 1); n.parent = null; } };
class T_ { constructor(t) { this.nodeType = 3; this.data = String(t); this.parent = null; } get textContent() { return this.data; } remove() { rm(this); } }
function matches(n, sel) {
  if (n.nodeType !== 1) return false;
  const re = /(^[a-z0-9]+)|(\.[\w-]+)|(\[[\w-]+\])|(#[\w-]+)/gi;
  let m;
  let ok = true;
  while ((m = re.exec(sel))) {
    const t = m[0];
    if (t[0] === '.') ok = ok && n._cls.has(t.slice(1));
    else if (t[0] === '[') ok = ok && t.slice(1, -1) in n.attrs;
    else if (t[0] === '#') ok = ok && n.attrs.id === t.slice(1);
    else ok = ok && n.tag === t.toLowerCase();
  }
  return ok;
}
class E_ {
  constructor(tag) {
    this.nodeType = 1; this.tag = tag; this.attrs = {}; this.children = []; this.parent = null; this.listeners = {};
    this.style = {}; this._cls = new Set(); this._html = null; this._v = ''; this.checked = false;
    this.scrollTop = 0; this.scrollHeight = 100; this.clientHeight = 50; this.scrollLeft = 0; this.scrollWidth = 0;
  }
  get className() { return [...this._cls].join(' '); }
  set className(v) { this._cls = new Set(String(v).split(/\s+/).filter(Boolean)); }
  get classList() {
    const s = this;
    return { add: (...c) => c.forEach((x) => s._cls.add(x)), remove: (...c) => c.forEach((x) => s._cls.delete(x)), contains: (c) => s._cls.has(c) };
  }
  setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'class') this.className = v; if (k === 'value') this._v = String(v); if (k === 'checked') this.checked = true; }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  append(...ns) { for (const x of ns) { if (x == null || Array.isArray(x) || (typeof x === 'object' && !x.nodeType)) throw new Error('append() dikasih bukan Node/string: ' + (Array.isArray(x) ? 'Array' : x)); const n = typeof x === 'string' ? new T_(x) : x; rm(n); n.parent = this; this.children.push(n); } }
  remove() { rm(this); }
  get firstChild() { return this.children[0] || null; }
  get lastChild() { return this.children[this.children.length - 1] || null; }
  set innerHTML(v) { this.children.forEach((c) => (c.parent = null)); this.children = []; this._html = String(v); }
  get innerHTML() { return this._html == null ? '' : this._html; }
  set textContent(v) { this.children.forEach((c) => (c.parent = null)); this.children = []; this._html = null; if (String(v) !== '') this.append(String(v)); }
  get textContent() { return this._html != null && !this.children.length ? this._html.replace(/<[^>]+>/g, '') : this.children.map((c) => c.textContent).join(''); }
  get value() {
    if (this.tag === 'select') {
      if (this._sv !== undefined) return this._sv;
      const o = this.children.find((c) => c.nodeType === 1 && 'selected' in c.attrs) || this.children.find((c) => c.nodeType === 1);
      return o ? o.attrs.value || '' : '';
    }
    return this._v;
  }
  set value(v) { if (this.tag === 'select') this._sv = String(v); else this._v = String(v); }
  get hidden() { return 'hidden' in this.attrs; }
  set hidden(b) { if (b) this.attrs.hidden = ''; else delete this.attrs.hidden; }
  get open() { return 'open' in this.attrs; }
  set open(b) { if (b) this.attrs.open = ''; else delete this.attrs.open; }
  addEventListener(t, f) { (this.listeners[t] = this.listeners[t] || []).push(f); }
  fire(t, ev) { ev = Object.assign({ target: this, preventDefault() {} }, ev); (this.listeners[t] || []).forEach((f) => f(ev)); if (typeof this['on' + t] === 'function') this['on' + t](ev); }
  click() { this.fire('click'); }
  focus() {}
  closest(sel) { let n = this; while (n && n.nodeType === 1) { if (matches(n, sel)) return n; n = n.parent; } return null; }
  querySelector(sel) { return findAll(this, (n) => matches(n, sel))[0] || null; }
}
function findAll(root, pred, out) {
  out = out || [];
  for (const c of root.children) { if (c.nodeType === 1) { if (pred(c)) out.push(c); findAll(c, pred, out); } }
  return out;
}
function makeDom(sandbox) {
  const html = fs.readFileSync(path.join(__dirname, '..', 'app', 'src', 'main', 'assets', 'index.html'), 'utf8');
  const ids = {};
  for (const m of html.matchAll(/<(\w+)([^>]*)>/g)) {
    const idm = m[2].match(/\sid="([^"]+)"/);
    if (idm) { const e = new E_(m[1]); e.attrs.id = idm[1]; if (/\shidden(\s|$)/.test(m[2])) e.hidden = true; ids[idm[1]] = e; }
  }
  const body = new E_('body');
  sandbox.document = { createElement: (t) => new E_(t), createTextNode: (t) => new T_(t), getElementById: (id) => ids[id] || null, body, hidden: false };
  sandbox.addEventListener = () => {};
  return { byId: (id) => ids[id], body };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(cond, ms, what) {
  const t0 = Date.now();
  while (Date.now() - t0 < (ms || 4000)) { if (cond()) return; await sleep(15); }
  throw new Error('timeout nunggu: ' + (what || cond));
}
const text = (n) => n.textContent;
const byText = (root, t, tag) => findAll(root, (n) => (!tag || n.tag === tag) && text(n).trim() === t)[0];

let pass = 0;
let fail = 0;
let closeAllHook = null;
async function step(name, fn) {
  try {
    if (typeof closeAllHook === 'function') await closeAllHook(); await fn(); pass++; console.log('  ok   ' + name); } catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + String(e.stack || e).split('\n').slice(0, 6).join('\n       ')); }
}

(async () => {
  const e = makeSandbox();
  const sb = e.sandbox;
  const dom = makeDom(sb);
  e.H['perm.status'] = async () => ({ storage: true, notif: true, termux: false, battery: false });
  e.load(['md', 'providers', 'tools', 'agent', 'ui1', 'ui2']);
  const HZ = sb.HZ;
  const ui = HZ.ui;
  const layer = dom.byId('layer');
  const msgs = dom.byId('msgs');
  const sheetTitle = () => (layer.children.length ? text(layer.children[layer.children.length - 1].children[0].children[0].children[0]) : '');
  const closeAll = async () => { while (ui.back()) await sleep(5); await sleep(200); };
  closeAllHook = closeAll;
  const cwd = () => ui.st.S.cwd;

  await step('boot: sesi baru + layar sambutan + form provider otomatis', async () => {
    await waitFor(() => ui.st.S, 2000, 'boot');
    assert.ok(findAll(msgs, (n) => n.className === 'hello').length === 1, 'welcome');
    assert.strictEqual(text(dom.byId('bMode')), 'Auto-edit');
    await waitFor(() => layer.children.length === 1, 2000, 'form provider');
    assert.strictEqual(sheetTitle(), 'Tambah provider AI');
    assert.ok(ui.back() === true);
    await sleep(200);
    assert.strictEqual(layer.children.length, 0);
  });

  const reqs = [];
  const { srv, port } = await startLLM([
    () => ({ kind: 'openai', blocks: [{ type: 'text', text: 'Oke, **gue** bikin file.' }, { type: 'tool_use', id: 'u1', name: 'write_file', input: { path: 'ui.txt', content: 'halo\n' } }] }),
    () => ({ kind: 'openai', blocks: [{ type: 'text', text: 'Beres, filenya `ui.txt`.' }] }),
    () => ({ kind: 'openai', blocks: [{ type: 'text', text: 'z'.repeat(800) }], delay: 20, slice: 10 }),
  ], reqs);
  const settings = ui.st.settings;
  settings.providers.push({ id: 'p1', name: 'Mock', preset: 'custom', type: 'openai', baseUrl: 'http://127.0.0.1:' + port + '/v1', apiKey: 'k', model: 'm', maxTokens: 1000, ctx: 100000, temperature: '', topP: '', system: '', effort: '', thinking: 'auto' });
  settings.defaultProvider = 'p1';

  await step('kirim pesan, minta izin (mode tanya), izinkan, selesai', async () => {
    ui.st.S.mode = 'ask';
    ui.updateMeta();
    assert.strictEqual(text(dom.byId('bMode')), 'Tanya');
    assert.strictEqual(text(dom.byId('tSub')), 'm');
    ui.setInput('bikin file ui');
    dom.byId('bSend').click();
    await waitFor(() => layer.children.length === 1, 4000, 'sheet izin');
    assert.strictEqual(sheetTitle(), 'Agent minta izin');
    assert.ok(dom.byId('bSend').className.includes('stop'), 'tombol jadi stop');
    const allow = byText(layer, 'Izinkan', 'button');
    assert.ok(allow, 'tombol Izinkan');
    allow.click();
    await waitFor(() => !HZ.agent.isRunning(), 5000, 'run selesai');
    await sleep(50);
    assert.strictEqual(fs.readFileSync(path.join(cwd(), 'ui.txt'), 'utf8'), 'halo\n');
    assert.strictEqual(dom.byId('bSend').className, 'send');
    assert.strictEqual(findAll(msgs, (n) => n.className === 'user').length, 1);
    const cards = findAll(msgs, (n) => n.className === 'seg tool st-ok');
    assert.strictEqual(cards.length, 1, 'kartu tool st-ok');
    assert.ok(text(cards[0]).includes('Menulis'));
    assert.ok(findAll(msgs, (n) => n.className === 'md').some((n) => n.innerHTML.includes('<code>ui.txt</code>')), 'teks akhir ter-render markdown');
    assert.ok(text(dom.byId('tok')).includes('in '), 'token tampil');
    assert.strictEqual(text(dom.byId('tTitle')), 'bikin file ui');
    await waitFor(() => layer.children.length === 0, 1000, 'sheet izin tertutup');
  });

  await step('slash: /help, /mode, /cost, /cd salah, /export', async () => {
    const run = async (t) => { ui.setInput(t); dom.byId('bSend').click(); await sleep(60); };
    const notices = () => findAll(msgs, (n) => n._cls.has('notice'));
    await run('/help');
    assert.ok(text(notices().pop()).includes('/compact'));
    await run('/mode plan');
    assert.strictEqual(text(dom.byId('bMode')), 'Rencana');
    await run('/mode ask');
    await run('/cost');
    assert.ok(/Token chat ini/.test(text(notices().pop())));
    await run('/cd /nggak/ada/ini');
    assert.ok(/Bukan folder/.test(text(notices().pop())));
    await run('/export');
    assert.ok(/Chat disimpan/.test(text(notices().pop())));
    assert.ok(fs.existsSync(path.join(cwd(), '.hanz', 'exports', 'bikin_file_ui.md')));
    await run('/ngawur');
    assert.ok(/nggak dikenal/.test(text(dom.byId('toast'))));
  });

  await step('pengaturan + form provider (edit & simpan)', async () => {
    ui.openSettings();
    await sleep(30);
    assert.strictEqual(sheetTitle(), 'Pengaturan');
    assert.ok(findAll(layer, (n) => n._cls.has('sec')).some((n) => text(n) === 'provider ai'));
    const card = findAll(layer, (n) => n._cls.has('prov'))[0];
    assert.ok(text(card).includes('Mock') && text(card).includes('DEFAULT'));
    card.click();
    await sleep(30);
    assert.strictEqual(sheetTitle(), 'Atur provider AI');
    findAll(layer, (n) => n.tag === 'input' && n.attrs.placeholder === 'nama model')[0].value = 'm2';
    byText(layer, 'Simpan', 'button').click();
    await waitFor(() => settings.providers[0].model === 'm2', 1000, 'provider tersimpan');
    await sleep(220);
    assert.strictEqual(sheetTitle(), 'Pengaturan');
    await closeAll();
  });

  await step('file manager: daftar, buka file, simpan perubahan', async () => {
    ui.openFiles();
    await waitFor(() => findAll(layer, (n) => n._cls.has('fr')).length > 0, 2000, 'daftar file');
    const row = findAll(layer, (n) => n._cls.has('fr') && text(n).includes('ui.txt'))[0];
    assert.ok(row, 'ui.txt ada di daftar');
    row.click();
    await waitFor(() => findAll(layer, (n) => n.tag === 'textarea').length === 1, 2000, 'editor');
    const ta = findAll(layer, (n) => n.tag === 'textarea')[0];
    assert.strictEqual(ta.textContent, 'halo\n');
    ta.value = 'diubah\n';
    byText(layer, 'Simpan', 'button').click();
    await sleep(60);
    assert.strictEqual(fs.readFileSync(path.join(cwd(), 'ui.txt'), 'utf8'), 'diubah\n');
    await closeAll();
  });

  await step('drawer riwayat: buka sesi lama & chat baru', async () => {
    dom.byId('bMenu').click();
    const items = findAll(dom.byId('drawer'), (n) => n._cls.has('dr-i'));
    assert.strictEqual(items.length, 1);
    assert.ok(text(items[0]).includes('bikin file ui'));
    const oldId = ui.st.S.id;
    ui.newChat();
    assert.ok(findAll(msgs, (n) => n.className === 'hello').length === 1);
    findAll(items[0], (n) => n._cls.has('b'))[0].click();
    await waitFor(() => ui.st.S.id === oldId, 1000, 'buka sesi');
    assert.strictEqual(findAll(msgs, (n) => n.className === 'user').length, 1);
    assert.strictEqual(findAll(msgs, (n) => n.className === 'seg tool st-ok').length, 1, 'kartu tool dirender dari riwayat');
    assert.ok(!dom.byId('drawer').classList.contains('on'), 'drawer tertutup');
  });

  await step('stop di tengah jalan', async () => {
    ui.st.S.mode = 'auto';
    ui.setInput('tulis panjang');
    dom.byId('bSend').click();
    await waitFor(() => HZ.agent.isRunning(), 1000, 'mulai');
    await sleep(120);
    dom.byId('bSend').click();
    await waitFor(() => !HZ.agent.isRunning(), 3000, 'berhenti');
    await sleep(30);
    assert.strictEqual(dom.byId('bSend').className, 'send');
    assert.ok(findAll(msgs, (n) => n._cls.has('notice')).some((n) => /Dihentikan/.test(text(n))));
    assert.strictEqual(findAll(msgs, (n) => n._cls.has('live')).length, 0, 'segmen live dibersihkan');
  });

  srv.close();
  console.log('\n' + pass + ' lulus, ' + fail + ' gagal');
  process.exit(fail ? 1 : 0);
})().catch((err) => { console.error(err); process.exit(1); });
