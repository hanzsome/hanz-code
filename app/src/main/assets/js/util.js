/* HANZ CODE — util.js
 * Helper umum, jembatan ke native (Host), Abort, parser SSE, helper path. */
(function (W) {
'use strict';
const HZ = (W.HZ = W.HZ || {});
const U = (HZ.U = {});

U.uid = (p) => (p || '') + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
U.sleep = (ms) => new Promise((r) => setTimeout(r, ms));
U.clamp = (n, a, b) => Math.min(b, Math.max(a, n));
U.isNum = (v) => v !== '' && v != null && !isNaN(Number(v));
U.shq = (s) => "'" + String(s).replace(/'/g, "'\\''") + "'";
U.esc = (s) =>
  String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

U.clip = (s, max) => {
  s = s == null ? '' : String(s);
  max = max || 30000;
  if (s.length <= max) return s;
  const head = Math.floor(max * 0.65);
  const tail = max - head;
  return s.slice(0, head) + '\n…[' + (s.length - max) + ' karakter dipotong]…\n' + s.slice(-tail);
};
U.fmtTok = (n) => (n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(1) + 'k' : String(n || 0));
U.fmtSize = (n) => (n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : n >= 1024 ? (n / 1024).toFixed(1) + ' KB' : (n || 0) + ' B');
U.ago = (t) => {
  const s = Math.max(1, Math.floor((Date.now() - t) / 1000));
  if (s < 60) return 'baru saja';
  const m = Math.floor(s / 60);
  if (m < 60) return m + ' mnt lalu';
  const h = Math.floor(m / 60);
  if (h < 24) return h + ' jam lalu';
  return Math.floor(h / 24) + ' hari lalu';
};

/* ---------- path ---------- */
U.normPath = (p) => {
  const abs = p.startsWith('/');
  const out = [];
  for (const seg of p.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') { out.pop(); continue; }
    out.push(seg);
  }
  return (abs ? '/' : '') + out.join('/');
};
U.resolvePath = (p, cwd) => {
  p = String(p == null ? '' : p).trim();
  const home = (HZ.env && HZ.env.workspace) || cwd || '/';
  if (p === '~') p = home;
  else if (p.startsWith('~/')) p = home + p.slice(1);
  if (!p || p === '.') return U.normPath(cwd || '/');
  return U.normPath(p.startsWith('/') ? p : (cwd || '/') + '/' + p);
};
U.isInside = (p, dir) => {
  dir = U.normPath(dir).replace(/\/$/, '');
  return p === dir || p.startsWith(dir + '/');
};
U.relTo = (p, dir) => {
  dir = U.normPath(dir).replace(/\/$/, '');
  if (p === dir) return '.';
  return p.startsWith(dir + '/') ? p.slice(dir.length + 1) : p;
};
U.baseName = (p) => String(p).replace(/\/+$/, '').split('/').pop() || '/';

/* perkiraan token: teks ~3.6 char/token, gambar ~1.5k token */
U.estTokens = (messages, system, tools) => {
  let n = (system || '').length + JSON.stringify(tools || []).length;
  for (const m of messages) {
    for (const b of m.content) {
      if (b.type === 'text') n += b.text.length;
      else if (b.type === 'tool_use') n += JSON.stringify(b.input || {}).length + b.name.length + 20;
      else if (b.type === 'tool_result') n += String(b.content || '').length + 20;
      else if (b.type === 'image') n += 5400;
    }
  }
  return Math.ceil(n / 3.6);
};

/* ---------- error & abort ---------- */
class AbortError extends Error { constructor(m) { super(m || 'Dihentikan'); this.name = 'AbortError'; } }
class ApiError extends Error {
  constructor(status, msg, retryAfter, kind) {
    super(msg);
    this.name = 'ApiError';
    this.status = status;
    this.retryAfter = retryAfter || 0;
    this.kind = kind || '';
  }
}
class Abort {
  constructor() { this.aborted = false; this.cbs = []; }
  on(cb) {
    if (this.aborted) { try { cb(); } catch (e) { /* abaikan */ } return () => {}; }
    this.cbs.push(cb);
    return () => { const i = this.cbs.indexOf(cb); if (i >= 0) this.cbs.splice(i, 1); };
  }
  abort() {
    if (this.aborted) return;
    this.aborted = true;
    for (const cb of this.cbs.splice(0)) { try { cb(); } catch (e) { /* abaikan */ } }
  }
}
HZ.AbortError = AbortError;
HZ.ApiError = ApiError;
HZ.Abort = Abort;

/* ---------- Host: jembatan JS <-> Kotlin ---------- */
const Host = (HZ.Host = {
  seq: 0,
  pend: new Map(),
  has() { return !!(W.HanzNative && W.HanzNative.call); },
  start(method, args, onEv) {
    const id = 'c' + ++Host.seq;
    let res, rej;
    const done = new Promise((a, b) => { res = a; rej = b; });
    Host.pend.set(id, { res, rej, onEv });
    try { W.HanzNative.call(id, method, JSON.stringify(args || {})); }
    catch (e) { Host.pend.delete(id); rej(e); }
    return { id, done };
  },
  call(method, args) { return Host.start(method, args).done; },
  cancel(id) { try { W.HanzNative.cancel(id); } catch (e) { /* abaikan */ } },
});
W.__hn = {
  res(id, v) { const p = Host.pend.get(id); if (p) { Host.pend.delete(id); p.res(v); } },
  err(id, m) { const p = Host.pend.get(id); if (p) { Host.pend.delete(id); p.rej(new Error(m)); } },
  ev(id, t, d) { const p = Host.pend.get(id); if (p && p.onEv) { try { p.onEv(t, d); } catch (e) { console.error(e); } } },
  back() { return !!(HZ.ui && HZ.ui.back && HZ.ui.back()); },
  resume() { if (HZ.ui && HZ.ui.onResume) HZ.ui.onResume(); },
  shared(t) { if (HZ.ui && HZ.ui.onShared) HZ.ui.onShared(t); },
};

/* ---------- SSE ---------- */
HZ.sse = (onEvent) => {
  let buf = '';
  function emit(block) {
    let ev = 'message';
    const data = [];
    for (const line of block.split(/\r?\n/)) {
      if (!line || line[0] === ':') continue;
      const c = line.indexOf(':');
      const f = c < 0 ? line : line.slice(0, c);
      let v = c < 0 ? '' : line.slice(c + 1);
      if (v[0] === ' ') v = v.slice(1);
      if (f === 'event') ev = v;
      else if (f === 'data') data.push(v);
    }
    if (data.length) onEvent(ev, data.join('\n'));
  }
  return {
    push(chunk) {
      buf += chunk;
      for (;;) {
        const m = /\r?\n\r?\n/.exec(buf);
        if (!m) break;
        const block = buf.slice(0, m.index);
        buf = buf.slice(m.index + m[0].length);
        emit(block);
      }
    },
    flush() { const b = buf; buf = ''; if (b.trim()) emit(b); },
  };
};
})(window);
