/* HANZ CODE — tools.js
 * Alat yang bisa dipakai agent + sistem izin. Logika pintar ada di sini (JS),
 * sisi native cuma nyediain primitif (fs.*, shell.exec, termux.exec, http, device). */
(function (W) {
'use strict';
const HZ = (W.HZ = W.HZ || {});
const { U, Host, AbortError } = HZ;

const UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36';
const TOOLS = {};
const S_ = (d, extra) => Object.assign({ type: 'string', description: d }, extra || {});
const N_ = (d) => ({ type: 'number', description: d });
const B_ = (d) => ({ type: 'boolean', description: d });

function def(name, kind, description, props, req, run) {
  TOOLS[name] = { name, kind, description, schema: { type: 'object', properties: props, required: req }, run };
}
HZ.termuxOk = null; // null = belum dicek, true/false = hasil terakhir

/* tunggu promise UI, tapi lepas (null) kalau user menekan stop */
const raceAbort = (p, signal) => new Promise((res, rej) => {
  const off = signal.on(() => res(null));
  Promise.resolve(p).then((v) => { off(); res(v); }, (e) => { off(); rej(e); });
});

/* ---------- helper ---------- */
const countOcc = (hay, needle) => {
  let n = 0;
  let i = 0;
  while ((i = hay.indexOf(needle, i)) >= 0) { n++; i += needle.length; }
  return n;
};

function decodeEntities(s) {
  const map = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '…', mdash: '—', ndash: '–', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', copy: '©' };
  return s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') {
      const c = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      try { return String.fromCodePoint(c); } catch (x) { return m; }
    }
    const v = map[e.toLowerCase()];
    return v !== undefined ? v : m;
  });
}

function htmlToText(h) {
  h = h.replace(/<(script|style|noscript|svg|head)[\s\S]*?<\/\1>/gi, ' ').replace(/<!--[\s\S]*?-->/g, ' ');
  h = h.replace(/<\/(p|div|h[1-6]|li|tr|pre|section|article|ul|ol|table)>|<br\s*\/?>/gi, '\n');
  h = h.replace(/<li[^>]*>/gi, '• ').replace(/<h([1-6])[^>]*>/gi, (m, n) => '\n' + '#'.repeat(+n) + ' ');
  h = h.replace(/<a\s[^>]*href="([^"#][^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, (m, href, t) => {
    const txt = t.replace(/<[^>]+>/g, '').trim();
    return txt ? '[' + txt + '](' + href + ')' : '';
  });
  h = decodeEntities(h.replace(/<[^>]+>/g, ''));
  return h.replace(/[ \t\f\v]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

async function pushUndo(S, p, st) {
  S.undo = S.undo || [];
  const e = { p, existed: !!(st && st.exists && !st.dir) };
  if (e.existed) {
    if (st.size > 400000) e.noRestore = true;
    else {
      try {
        const r = await Host.call('fs.read', { path: p });
        if (r.binary) e.noRestore = true; else e.text = r.text;
      } catch (x) { e.noRestore = true; }
    }
  }
  S.undo.push(e);
  if (S.undo.length > 40) S.undo.shift();
}

async function undoLast(S) {
  const e = S.undo && S.undo.pop();
  if (!e) return 'Nggak ada perubahan yang bisa di-undo.';
  if (e.noRestore) return 'Perubahan terakhir (' + e.p + ') nggak bisa dibatalkan (file besar/biner).';
  if (e.existed) await Host.call('fs.write', { path: e.p, text: e.text });
  else await Host.call('fs.rm', { path: e.p, recursive: false });
  return 'Dibatalkan: ' + e.p;
}

async function runShell(c, cmd, cwd, timeout) {
  const mode = c.settings.shell || 'auto';
  const env = HZ.env || {};
  const useTermux = mode === 'termux' || (mode === 'auto' && HZ.termuxOk !== false && env.termuxInstalled);
  const exec = async (method) => {
    const r = Host.start(method, { command: cmd, cwd, timeout });
    const off = c.signal.on(() => Host.cancel(r.id));
    try { return await r.done; } finally { off(); }
  };
  if (useTermux) {
    try {
      const res = await exec('termux.exec');
      HZ.termuxOk = true;
      const err = res.err ? (res.out ? '\n' : '') + '[stderr]\n' + res.err : '';
      return { out: String(res.out || '') + err, code: res.code, via: 'termux' };
    } catch (e) {
      if (c.signal.aborted) throw new AbortError();
      if (mode === 'termux') throw e;
      HZ.termuxOk = false;
      c.ui.notice('Termux nggak bisa dipakai (' + e.message + '). Lanjut pakai shell Android biasa.', 'warn');
    }
  }
  const res = await exec('shell.exec');
  return { out: res.out, code: res.code, timedOut: res.timedOut, via: 'android' };
}

function fmtShell(r, timeout) {
  const out = String(r.out || '').replace(/\s+$/, '');
  const tail = [];
  if (r.timedOut || r.code === 124 || r.code === 137) tail.push('[timeout ' + timeout + ' dtk — proses dihentikan]');
  tail.push('[exit ' + r.code + (r.via ? ' • ' + r.via : '') + ']');
  return (out || '(tanpa output)') + '\n' + tail.join(' ');
}

/* ======================= TOOLS ======================= */
def('read_file', 'read',
  'Read a text file. Returns numbered lines (cat -n style). Use offset/limit for big files. Paths are absolute or relative to the working directory.',
  { path: S_('File path'), offset: N_('First line to read (1-based). Default 1'), limit: N_('Max lines. Default 2000') }, ['path'],
  async (a, c) => {
    const p = U.resolvePath(a.path, c.S.cwd);
    const r = await Host.call('fs.read', { path: p });
    if (r.binary) return 'File biner (' + U.fmtSize(r.size) + '): ' + p;
    const lines = r.text.split('\n');
    if (lines.length && lines[lines.length - 1] === '') lines.pop();
    const off = Math.max(1, Number(a.offset) || 1);
    const lim = U.clamp(Number(a.limit) || 2000, 1, 4000);
    if (!lines.length) return '(file kosong)';
    const slice = lines.slice(off - 1, off - 1 + lim);
    if (!slice.length) return 'Offset ' + off + ' melewati akhir file (' + lines.length + ' baris).';
    const out = slice.map((l, i) => String(off + i).padStart(6) + '\t' + (l.length > 2000 ? l.slice(0, 2000) + '…' : l)).join('\n');
    const rest = lines.length - (off - 1 + slice.length);
    return out + (rest > 0 ? '\n…[' + rest + ' baris lagi; pakai offset/limit]' : '');
  });

def('write_file', 'edit',
  'Create or overwrite a file with the COMPLETE content (no placeholders). Parent folders are created automatically. Prefer edit_file for small changes to existing files.',
  { path: S_('File path'), content: S_('Full file content') }, ['path', 'content'],
  async (a, c) => {
    if (typeof a.content !== 'string') throw new Error('content harus berupa string');
    const p = U.resolvePath(a.path, c.S.cwd);
    const st = await Host.call('fs.stat', { path: p });
    if (st.dir) throw new Error('Path ini folder: ' + p);
    await pushUndo(c.S, p, st);
    const w = await Host.call('fs.write', { path: p, text: a.content });
    return (st.exists ? 'Menimpa ' : 'Membuat ') + p + ' (' + a.content.split('\n').length + ' baris, ' + U.fmtSize(w.bytes || a.content.length) + ')';
  });

def('edit_file', 'edit',
  'Replace exact text in an existing file. old_string must match EXACTLY once (include enough surrounding lines to be unique) unless replace_all is true. Read the file first. If the file does not exist and old_string is empty, new_string becomes the new file.',
  { path: S_('File path'), old_string: S_('Exact text to replace (copy from read_file output, without line numbers)'), new_string: S_('Replacement text'), replace_all: B_('Replace every occurrence') }, ['path', 'old_string', 'new_string'],
  async (a, c) => {
    const p = U.resolvePath(a.path, c.S.cwd);
    if (typeof a.new_string !== 'string') throw new Error('new_string wajib string');
    const st = await Host.call('fs.stat', { path: p });
    if (st.dir) throw new Error('Path ini folder: ' + p);
    if (!st.exists) {
      if (a.old_string) throw new Error('File nggak ada: ' + p);
      await pushUndo(c.S, p, st);
      await Host.call('fs.write', { path: p, text: a.new_string });
      return 'File baru dibuat: ' + p;
    }
    if (!a.old_string) throw new Error('old_string kosong. Pakai write_file buat nimpa seluruh file.');
    if (a.old_string === a.new_string) throw new Error('old_string dan new_string sama persis.');
    const r = await Host.call('fs.read', { path: p });
    if (r.binary) throw new Error('File biner, nggak bisa diedit.');
    let text = r.text;
    let oldS = a.old_string;
    let newS = a.new_string;
    let n = countOcc(text, oldS);
    if (n === 0 && text.includes('\r\n') && !oldS.includes('\r\n')) {
      const o2 = oldS.replace(/\n/g, '\r\n');
      if (countOcc(text, o2) > 0) { oldS = o2; newS = newS.replace(/\n/g, '\r\n'); n = countOcc(text, oldS); }
    }
    if (n === 0) {
      const first = a.old_string.split('\n')[0].trim();
      let hint = '';
      if (first) {
        const idx = text.split('\n').findIndex((l) => l.includes(first));
        if (idx >= 0) hint = ' Baris pertama old_string ada di baris ' + (idx + 1) + ', tapi blok lengkapnya beda (cek spasi/indentasi).';
      }
      throw new Error('old_string nggak ketemu di ' + p + '.' + hint + ' Baca ulang file pakai read_file lalu salin teks persis.');
    }
    if (n > 1 && !a.replace_all) throw new Error('old_string cocok di ' + n + ' tempat. Tambah konteks biar unik, atau set replace_all=true.');
    await pushUndo(c.S, p, st);
    const out = a.replace_all ? text.split(oldS).join(newS) : text.replace(oldS, () => newS);
    await Host.call('fs.write', { path: p, text: out });
    return 'Edit berhasil: ' + p + ' (' + (a.replace_all ? n : 1) + ' penggantian)';
  });

def('list_dir', 'read',
  'List files and folders (depth 1-4). Does not descend into .git or node_modules. Sizes are shown for files.',
  { path: S_('Folder path. Default: working directory'), depth: N_('Depth 1-4. Default 1') }, [],
  async (a, c) => {
    const p = U.resolvePath(a.path || '.', c.S.cwd);
    const r = await Host.call('fs.list', { path: p, depth: U.clamp(Number(a.depth) || 1, 1, 4), max: 400 });
    if (!r.items.length) return p + '\n(folder kosong)';
    return p + '\n' + r.items.map((i) => (i.d ? i.p + '/' : i.p + '  (' + U.fmtSize(i.s) + ')')).join('\n') + (r.truncated ? '\n…[daftar dipotong]' : '');
  });

def('glob', 'read',
  "Find files by glob pattern, e.g. '**/*.js' or 'src/**/*.kt'. A pattern without '/' matches at any depth. Most recently modified first.",
  { pattern: S_('Glob pattern'), path: S_('Folder to search. Default: working directory') }, ['pattern'],
  async (a, c) => {
    const root = U.resolvePath(a.path || '.', c.S.cwd);
    const pat = String(a.pattern).includes('/') ? a.pattern : '**/' + a.pattern;
    const r = await Host.call('fs.glob', { root, pattern: pat, max: 200 });
    return r.items.length ? r.items.join('\n') + (r.truncated ? '\n…[dipotong]' : '') : 'Nggak ada file yang cocok.';
  });

def('grep', 'read',
  'Search file contents with a regular expression. Returns path:line: text. Skips .git, node_modules and binary files.',
  { pattern: S_('Regex to search for'), path: S_('File or folder. Default: working directory'), glob: S_("Only files matching this glob, e.g. '*.js'"), ignore_case: B_('Case-insensitive'), max_results: N_('Default 100') }, ['pattern'],
  async (a, c) => {
    const root = U.resolvePath(a.path || '.', c.S.cwd);
    const r = await Host.call('fs.grep', { root, pattern: a.pattern, glob: a.glob || '', ic: !!a.ignore_case, max: U.clamp(Number(a.max_results) || 100, 1, 500) });
    return r.items.length ? r.items.map((i) => i.p + ':' + i.n + ': ' + i.l).join('\n') + (r.truncated ? '\n…[dipotong]' : '') : 'Nggak ada hasil.';
  });

def('bash', 'exec',
  'Run a shell command. In Termux mode this is a real Linux userland (bash, coreutils, and whatever is installed via pkg: node, python, git, ffmpeg...). Otherwise it is the limited Android toolbox sh. Each call is a fresh shell (cd does not persist; pass cwd). Output is stdout+stderr, truncated. No interactive programs. Use background=true for servers/watchers (returns pid and log file). Prefer read_file/edit_file/grep/glob over cat/sed/grep/find.',
  { command: S_('Shell command'), cwd: S_('Working directory. Default: session working directory'), timeout: N_('Seconds, 1-900. Default 120'), background: B_('Run detached and return immediately') }, ['command'],
  async (a, c) => {
    const cwd = U.resolvePath(a.cwd || '.', c.S.cwd);
    const timeout = U.clamp(Number(a.timeout) || 120, 1, 900);
    let cmd = String(a.command);
    if (a.background) {
      const dir = cwd + '/.hanz';
      const log = dir + '/bg-' + Date.now().toString(36) + '.log';
      cmd = 'mkdir -p ' + U.shq(dir) + '; nohup sh -c ' + U.shq(cmd) + ' > ' + U.shq(log) + ' 2>&1 < /dev/null & echo "pid=$! log=' + log + '"';
    }
    const r = await runShell(c, cmd, cwd, timeout);
    return fmtShell(r, timeout);
  });

def('web_fetch', 'net',
  'Fetch a URL and return readable text (HTML is converted to plain text; JSON/text is returned raw).',
  { url: S_('http(s) URL'), max_chars: N_('Max characters returned. Default 20000') }, ['url'],
  async (a, c) => {
    let url = String(a.url).trim();
    if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
    const r = await Host.call('http', { url, method: 'GET', headers: { 'user-agent': UA, accept: 'text/html,application/json,text/plain,*/*;q=0.8', 'accept-language': 'id,en;q=0.8', 'accept-encoding': 'identity' }, timeout: 30 });
    const ct = String((r.headers && r.headers['content-type']) || '').toLowerCase();
    let body = String(r.body || '');
    if (/html|xml/.test(ct) || /^\s*<(!doctype|html)/i.test(body)) body = htmlToText(body);
    if (r.status >= 400) return 'HTTP ' + r.status + '\n' + U.clip(body, 3000);
    return 'HTTP ' + r.status + ' ' + url + '\n\n' + U.clip(body, U.clamp(Number(a.max_chars) || 20000, 500, 60000));
  });

def('web_search', 'net',
  'Search the web (DuckDuckGo) and return titles, URLs and snippets. Follow up with web_fetch to read a page.',
  { query: S_('Search query') }, ['query'],
  async (a) => {
    const q = String(a.query).trim();
    if (!q) throw new Error('query kosong');
    const r = await Host.call('http', { url: 'https://html.duckduckgo.com/html/', method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': UA, accept: 'text/html', 'accept-encoding': 'identity' }, body: 'q=' + encodeURIComponent(q) + '&kl=wt-wt', timeout: 30 });
    const html = String(r.body || '');
    const links = [...html.matchAll(/<a[^>]+class="result__a"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)];
    const snips = [...html.matchAll(/<a[^>]+class="result__snippet"[^>]*>([\s\S]*?)<\/a>/g)];
    if (!links.length) {
      if (/anomaly|captcha|unusual traffic|blocked/i.test(html)) throw new Error('DuckDuckGo lagi memblokir pencarian otomatis. Coba lagi nanti atau pakai web_fetch ke URL langsung.');
      return 'Nggak ada hasil untuk: ' + q;
    }
    const clean = (s) => decodeEntities(s.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
    return links.slice(0, 8).map((m, i) => {
      let href = decodeEntities(m[1]).replace(/^\/\//, 'https://');
      const u = href.match(/[?&]uddg=([^&]+)/);
      if (u) { try { href = decodeURIComponent(u[1]); } catch (e) { /* biarkan */ } }
      return (i + 1) + '. ' + clean(m[2]) + '\n   ' + href + (snips[i] ? '\n   ' + clean(snips[i][1]) : '');
    }).join('\n');
  });

def('todo_write', 'ui',
  'Create/update the task list for multi-step work. Send the FULL list every time. Keep exactly one item in_progress; mark items completed as soon as they are done.',
  {
    todos: { type: 'array', description: 'Full todo list', items: { type: 'object', properties: { content: S_('Task'), status: S_('pending | in_progress | completed', { enum: ['pending', 'in_progress', 'completed'] }) }, required: ['content', 'status'] } },
  }, ['todos'],
  async (a, c) => {
    const list = Array.isArray(a.todos) ? a.todos : [];
    c.S.todos = list.map((t) => ({ content: String((t && t.content) || ''), status: ['pending', 'in_progress', 'completed'].includes(t && t.status) ? t.status : 'pending' })).filter((t) => t.content);
    if (c.ui.todos) c.ui.todos(c.S.todos);
    return 'Todo diperbarui (' + c.S.todos.filter((t) => t.status === 'completed').length + '/' + c.S.todos.length + ' selesai).';
  });

def('ask_user', 'ui',
  'Ask the user a question when you are blocked or a decision really matters. Optionally give up to 6 short options. Returns their answer.',
  { question: S_('The question'), options: { type: 'array', description: 'Optional short answer choices', items: { type: 'string' } } }, ['question'],
  async (a, c) => {
    const ans = await raceAbort(c.ui.ask(String(a.question), Array.isArray(a.options) ? a.options.slice(0, 6).map(String) : []), c.signal);
    if (ans == null) throw new AbortError();
    return 'Jawaban user: ' + ans;
  });

def('android', 'device',
  'Interact with the Android device. Actions: info (model, Android version, battery, storage paths), list_apps (launchable apps + package names), launch_app (package), open_url (url), clipboard_get, clipboard_set (text), notify (title, text), toast (text), share (text).',
  {
    action: S_('Action', { enum: ['info', 'list_apps', 'launch_app', 'open_url', 'clipboard_get', 'clipboard_set', 'notify', 'toast', 'share'] }),
    package: S_('Package name for launch_app'), url: S_('URL for open_url'), text: S_('Text for clipboard_set / notify / toast / share'), title: S_('Title for notify'),
  }, ['action'],
  async (a) => {
    const r = await Host.call('device', a);
    return typeof r.text === 'string' ? r.text : JSON.stringify(r, null, 1);
  });

def('preview', 'view',
  'Open an HTML file (or an http URL such as a local dev server) in the in-app preview so the user can see the result.',
  { target: S_('HTML file path or http(s) URL') }, ['target'],
  async (a, c) => {
    let t = String(a.target).trim();
    if (!/^https?:\/\//i.test(t)) t = 'file://' + U.resolvePath(t, c.S.cwd);
    await Host.call('preview', { url: t });
    return 'Preview dibuka: ' + t;
  });

/* ======================= IZIN ======================= */
const DANGER = [
  /\brm\s+(-\w+\s+)*-\w*[rR]\w*\s+(-\w+\s+)*(\/|~|\$HOME|\/sdcard|\/storage|\/storage\/emulated\/0|\*)\/?\s*$/,
  /\brm\s+-\w*[rR]\w*\s+.*(\/storage\/emulated\/0|\/sdcard)\/?(\s|$)/,
  /\bmkfs\b|\bdd\s+if=|:\(\)\s*\{|\bchmod\s+-R\s+\d*7\d*\s+\/(\s|$)/,
  /\bgit\s+push\b.*(--force|\s-f\b)|\bgit\s+reset\s+--hard|\bgit\s+clean\s+-\w*f/,
  /\b(pm|cmd\s+package)\s+(uninstall|clear|disable)/,
  /\bcurl\b[^|;]*\|\s*(sudo\s+)?(ba|z)?sh\b|\bwget\b[^|;]*\|\s*(sudo\s+)?(ba|z)?sh\b/,
  /\bsudo\b|\bsu\s+-c\b|\breboot\b|\bshutdown\b/,
];
const SAFE_KINDS = ['read', 'net', 'ui', 'view'];
const SAFE_DEVICE = ['info', 'list_apps', 'toast', 'notify'];

function kindOf(use, d) {
  return d.kind === 'device' && SAFE_DEVICE.includes(use.input.action) ? 'read' : d.kind;
}
const isDanger = (use) => use.name === 'bash' && DANGER.some((re) => re.test(String(use.input.command || '')));

async function authorize(use, d, c) {
  const k = kindOf(use, d);
  if (SAFE_KINDS.includes(k)) return { ok: true };
  const S = c.S;
  const st = c.settings;
  const mode = S.mode || st.mode || 'ask';
  if (mode === 'plan') return { ok: false, msg: 'Mode Rencana aktif: hanya boleh baca. Susun rencana langkah-langkahnya; user yang akan pindah mode untuk mengeksekusi.' };
  const danger = isDanger(use);
  const allow = st.allow || (st.allow = { bash: [], tools: {} });
  if (mode === 'auto' && !danger) return { ok: true };
  if (k === 'edit' && mode === 'auto-edit' && U.isInside(U.resolvePath(use.input.path, S.cwd), S.cwd)) return { ok: true };
  const first = use.name === 'bash' ? String(use.input.command || '').trim().split(/\s+/)[0] || '' : '';
  const tkey = use.name + ':' + (use.input.action || '');
  if (!danger) {
    if (use.name === 'bash' && first && (allow.bash || []).includes(first)) return { ok: true };
    if (use.name !== 'bash' && allow.tools && allow.tools[tkey]) return { ok: true };
  }
  const r = await raceAbort(c.ui.confirm({ tool: use.name, kind: k, input: use.input, danger, cwd: S.cwd }), c.signal);
  if (r === 'deny' || r == null) return { ok: false, msg: 'User menolak aksi ini. Jangan ulangi persis sama; tanya user atau ganti pendekatan.' };
  if (r === 'always' && !danger) {
    if (use.name === 'bash' && first) { allow.bash = allow.bash || []; if (!allow.bash.includes(first)) allow.bash.push(first); }
    else { allow.tools = allow.tools || {}; allow.tools[tkey] = true; }
    if (c.saveSettings) c.saveSettings();
  }
  return { ok: true };
}

/* c: {S, settings, signal, ui, saveSettings} -> selalu mengembalikan tool_result, nggak pernah throw */
async function execTool(use, c) {
  const d = TOOLS[use.name];
  const res = { type: 'tool_result', tool_use_id: use.id, name: use.name, content: '', is_error: false };
  const t0 = Date.now();
  const done = (txt, err, state) => {
    res.content = U.clip(txt, 30000);
    res.is_error = !!err;
    c.ui.toolEnd(use, res, state || (err ? 'error' : 'ok'), Date.now() - t0);
    return res;
  };
  c.ui.toolStart(use);
  if (c.signal.aborted) return done('Dibatalkan oleh user.', true, 'denied');
  if (!d) return done('Tool nggak dikenal: ' + use.name + '. Tool yang ada: ' + Object.keys(TOOLS).join(', '), true);
  if (use.bad) return done('Argumen tool terpotong (kena batas output). Ulangi dengan isi lebih kecil; pecah file besar jadi beberapa langkah.', true);
  const miss = d.schema.required.filter((k) => use.input[k] === undefined || use.input[k] === null);
  if (miss.length) return done('Parameter wajib hilang: ' + miss.join(', '), true);
  let perm;
  try { perm = await authorize(use, d, c); } catch (e) { return done('Gagal minta izin: ' + e.message, true); }
  if (!perm.ok) return done(perm.msg, true, 'denied');
  try {
    const out = await d.run(use.input, c);
    return done(typeof out === 'string' ? out : JSON.stringify(out), false);
  } catch (e) {
    if (c.signal.aborted || e instanceof AbortError) return done('Dibatalkan oleh user.', true, 'denied');
    return done('Error: ' + ((e && e.message) || e), true);
  }
}

function toolList(S, settings) {
  const plan = (S.mode || settings.mode) === 'plan';
  return Object.values(TOOLS).filter((t) => !plan || SAFE_KINDS.includes(t.kind)).map((t) => ({ name: t.name, description: t.description, schema: t.schema }));
}

HZ.tools = { TOOLS, toolList, execTool, undoLast, htmlToText, isDanger, DANGER };
})(window);
