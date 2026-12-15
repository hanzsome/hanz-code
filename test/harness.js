/* Harness tes: jalanin js/*.js di vm Node dengan host native palsu (fs, shell, http, kv)
 * dan server LLM palsu yang ngirim SSE ala Anthropic / OpenAI / Gemini. */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const http = require('http');
const cp = require('child_process');

const JS = path.join(__dirname, '..', 'app', 'src', 'main', 'assets', 'js');
const SKIP = new Set(['.git', 'node_modules', '.gradle', '__pycache__', '.hanz']);

/* sama persis dengan globToRegex di Kotlin */
function globToRegex(g) {
  let sb = '^';
  let i = 0;
  let inBrace = false;
  while (i < g.length) {
    const c = g[i];
    if (c === '*') {
      if (g[i + 1] === '*') {
        i++;
        if (g[i + 1] === '/') { i++; sb += '(?:.*/)?'; } else sb += '.*';
      } else sb += '[^/]*';
    } else if (c === '?') sb += '[^/]';
    else if (c === '{') { sb += '(?:'; inBrace = true; }
    else if (c === '}' && inBrace) { sb += ')'; inBrace = false; }
    else if (c === ',' && inBrace) sb += '|';
    else if ('.()+|^$\\@%'.includes(c)) sb += '\\' + c;
    else sb += c;
    i++;
  }
  return new RegExp(sb + '$');
}

function walk(root, visit, depth = 0) {
  if (depth > 25) return true;
  let kids;
  try { kids = fs.readdirSync(root, { withFileTypes: true }); } catch (e) { return true; }
  for (const k of kids) {
    const full = path.join(root, k.name);
    if (k.isDirectory()) { if (SKIP.has(k.name)) continue; if (!walk(full, (f, r) => visit(f, k.name + '/' + r), depth + 1)) return false; }
    else if (!visit(full, k.name)) return false;
  }
  return true;
}
const isBinary = (buf) => buf.subarray(0, 8000).includes(0);

function makeSandbox(opts = {}) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hz-'));
  const kvDir = path.join(tmp, 'kv');
  fs.mkdirSync(kvDir);
  const ws = path.join(tmp, 'ws');
  fs.mkdirSync(ws);
  const sandbox = { console, setTimeout, clearTimeout, setInterval, clearInterval, setImmediate, Date, Math, URL, TextEncoder, TextDecoder };
  sandbox.window = sandbox;
  const conns = {};
  const procs = {};
  const log = [];
  const ev = (id, t, d) => sandbox.__hn.ev(id, t, d);

  const H = {
    env: async () => ({ sdk: 34, release: '14', model: 'TestPhone', manufacturer: 'Acme', storage: tmp, termuxInstalled: !!opts.termux, termuxHome: '/data/data/com.termux/files/home', workspace: ws }),
    'kv.get': async (a) => { const f = path.join(kvDir, a.key + '.json'); return { v: fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : null }; },
    'kv.set': async (a) => { fs.writeFileSync(path.join(kvDir, a.key + '.json'), a.v); return { ok: true }; },
    'kv.del': async (a) => { try { fs.unlinkSync(path.join(kvDir, a.key + '.json')); } catch (e) { /* */ } return { ok: true }; },
    'fs.read': async (a) => {
      const st = fs.statSync(a.path);
      if (st.isDirectory()) throw new Error('Ini folder: ' + a.path);
      const buf = fs.readFileSync(a.path);
      if (isBinary(buf)) return { binary: true, size: st.size };
      return { text: buf.toString('utf8'), size: st.size, mtime: st.mtimeMs };
    },
    'fs.write': async (a) => { fs.mkdirSync(path.dirname(a.path), { recursive: true }); fs.writeFileSync(a.path, a.text); return { ok: true, bytes: Buffer.byteLength(a.text) }; },
    'fs.stat': async (a) => { try { const s = fs.statSync(a.path); return { exists: true, dir: s.isDirectory(), size: s.size, mtime: s.mtimeMs }; } catch (e) { return { exists: false, dir: false, size: 0, mtime: 0 }; } },
    'fs.mkdirs': async (a) => { fs.mkdirSync(a.path, { recursive: true }); return { ok: true }; },
    'fs.rm': async (a) => { fs.rmSync(a.path, { recursive: !!a.recursive, force: true }); return { ok: true }; },
    'fs.mv': async (a) => { fs.mkdirSync(path.dirname(a.to), { recursive: true }); fs.renameSync(a.from, a.to); return { ok: true }; },
    'fs.list': async (a) => {
      const items = [];
      const max = a.max || 400;
      let truncated = false;
      const rec = (dir, rel, d) => {
        const kids = fs.readdirSync(dir, { withFileTypes: true }).sort((x, y) => (y.isDirectory() - x.isDirectory()) || x.name.toLowerCase().localeCompare(y.name.toLowerCase()));
        for (const k of kids) {
          if (items.length >= max) { truncated = true; return; }
          const r = rel ? rel + '/' + k.name : k.name;
          const s = fs.statSync(path.join(dir, k.name));
          items.push({ p: r, d: k.isDirectory(), s: s.size, t: s.mtimeMs });
          if (k.isDirectory() && d < a.depth && !SKIP.has(k.name)) rec(path.join(dir, k.name), r, d + 1);
        }
      };
      rec(a.path, '', 1);
      return { items, truncated };
    },
    'fs.glob': async (a) => {
      const re = globToRegex(a.pattern);
      const hits = [];
      walk(a.root, (f, rel) => { if (re.test(rel)) hits.push({ rel, t: fs.statSync(f).mtimeMs }); return true; });
      hits.sort((x, y) => y.t - x.t);
      const max = a.max || 200;
      return { items: hits.slice(0, max).map((h) => h.rel), truncated: hits.length > max };
    },
    'fs.grep': async (a) => {
      const re = new RegExp(a.pattern, a.ic ? 'i' : '');
      const gre = a.glob ? globToRegex(a.glob.includes('/') ? a.glob : '**/' + a.glob) : null;
      const items = [];
      const max = a.max || 100;
      let truncated = false;
      const one = (f, rel) => {
        if (gre && !gre.test(rel)) return true;
        const buf = fs.readFileSync(f);
        if (buf.length > 2e6 || isBinary(buf)) return true;
        const lines = buf.toString('utf8').split('\n');
        for (let i = 0; i < lines.length; i++) {
          if (re.test(lines[i])) {
            if (items.length >= max) { truncated = true; return false; }
            items.push({ p: rel, n: i + 1, l: lines[i].slice(0, 300) });
          }
        }
        return true;
      };
      if (fs.statSync(a.root).isFile()) one(a.root, path.basename(a.root)); else walk(a.root, one);
      return { items, truncated };
    },
    'shell.exec': (a, id) => new Promise((resolve) => {
      const p = cp.spawn('sh', ['-c', a.command], { cwd: a.cwd || undefined });
      procs[id] = p;
      let out = '';
      let timedOut = false;
      p.stdout.on('data', (d) => (out += d));
      p.stderr.on('data', (d) => (out += d));
      const t = setTimeout(() => { timedOut = true; p.kill('SIGKILL'); }, (a.timeout || 120) * 1000);
      p.on('close', (code) => { clearTimeout(t); delete procs[id]; resolve({ out, code: timedOut ? -1 : code, timedOut }); });
    }),
    'termux.exec': async () => { throw new Error('Termux belum diizinkan'); },
    http: (a, id) => new Promise((resolve, reject) => {
      const u = new URL(a.url);
      const req = http.request({ hostname: u.hostname, port: u.port, path: u.pathname + u.search, method: a.method || 'GET', headers: a.headers || {} }, (res) => {
        const hd = {};
        for (const k in res.headers) hd[k] = String(res.headers[k]);
        res.setEncoding('utf8');
        if (a.stream) {
          ev(id, 'head', { status: res.statusCode, headers: hd });
          res.on('data', (d) => ev(id, 'chunk', d));
          res.on('end', () => resolve({ status: res.statusCode }));
        } else {
          let b = '';
          res.on('data', (d) => (b += d));
          res.on('end', () => resolve({ status: res.statusCode, headers: hd, body: b }));
        }
        res.on('error', reject);
      });
      req.on('error', reject);
      conns[id] = req;
      if (a.body) req.write(a.body);
      req.end();
    }),
    device: async (a) => ({ ok: true, text: 'device:' + a.action }),
    preview: async (a) => { log.push(['preview', a.url]); return { ok: true }; },
    'service.start': async () => ({ ok: true }),
    'service.stop': async () => ({ ok: true }),
  };

  sandbox.HanzNative = {
    call(id, method, args) {
      setImmediate(async () => {
        try {
          if (!H[method]) throw new Error('method tidak dikenal: ' + method);
          const r = await H[method](JSON.parse(args), id);
          sandbox.__hn.res(id, r);
        } catch (e) { sandbox.__hn.err(id, e.message || String(e)); }
      });
    },
    cancel(id) {
      if (conns[id]) conns[id].destroy();
      if (procs[id]) procs[id].kill('SIGKILL');
    },
  };
  vm.createContext(sandbox);
  const load = (names) => {
    for (const n of names) vm.runInContext(fs.readFileSync(path.join(JS, n + '.js'), 'utf8'), sandbox, { filename: n + '.js' });
  };
  load(['util']);
  return { sandbox, tmp, ws, load, log, H };
}

/* ---------- pembuat SSE palsu ---------- */
const chunk = (s, n) => { const o = []; for (let i = 0; i < s.length; i += n) o.push(s.slice(i, i + n)); return o.length ? o : ['']; };

function anthropicSSE(blocks, stop, usage) {
  usage = usage || { in: 100, out: 20 };
  const ev = [];
  const e = (name, obj) => ev.push('event: ' + name + '\ndata: ' + JSON.stringify(obj) + '\n\n');
  e('message_start', { type: 'message_start', message: { id: 'msg_1', type: 'message', role: 'assistant', content: [], usage: { input_tokens: usage.in, output_tokens: 1 } } });
  ev.push('event: ping\ndata: {"type": "ping"}\n\n');
  blocks.forEach((b, i) => {
    if (b.type === 'text') {
      e('content_block_start', { type: 'content_block_start', index: i, content_block: { type: 'text', text: '' } });
      chunk(b.text, 5).forEach((t) => e('content_block_delta', { type: 'content_block_delta', index: i, delta: { type: 'text_delta', text: t } }));
    } else if (b.type === 'thinking') {
      e('content_block_start', { type: 'content_block_start', index: i, content_block: { type: 'thinking', thinking: '', signature: '' } });
      chunk(b.thinking, 6).forEach((t) => e('content_block_delta', { type: 'content_block_delta', index: i, delta: { type: 'thinking_delta', thinking: t } }));
      e('content_block_delta', { type: 'content_block_delta', index: i, delta: { type: 'signature_delta', signature: b.signature } });
    } else if (b.type === 'tool_use') {
      e('content_block_start', { type: 'content_block_start', index: i, content_block: { type: 'tool_use', id: b.id, name: b.name, input: {} } });
      const js = b.rawJson !== undefined ? b.rawJson : JSON.stringify(b.input);
      chunk(js, 9).forEach((t) => e('content_block_delta', { type: 'content_block_delta', index: i, delta: { type: 'input_json_delta', partial_json: t } }));
    }
    e('content_block_stop', { type: 'content_block_stop', index: i });
  });
  e('message_delta', { type: 'message_delta', delta: { stop_reason: stop || (blocks.some((b) => b.type === 'tool_use') ? 'tool_use' : 'end_turn'), stop_sequence: null }, usage: { output_tokens: usage.out } });
  e('message_stop', { type: 'message_stop' });
  return ev.join('');
}

function openaiSSE(blocks, finish, usage) {
  usage = usage || { in: 100, out: 20 };
  const out = [];
  const d = (o) => out.push('data: ' + JSON.stringify(o) + '\n\n');
  d({ choices: [{ index: 0, delta: { role: 'assistant', content: '' } }] });
  let ti = 0;
  for (const b of blocks) {
    if (b.type === 'text') chunk(b.text, 4).forEach((t) => d({ choices: [{ index: 0, delta: { content: t } }] }));
    else if (b.type === 'tool_use') {
      d({ choices: [{ index: 0, delta: { tool_calls: [{ index: ti, id: b.id, type: 'function', function: { name: b.name, arguments: '' } }] } }] });
      chunk(JSON.stringify(b.input), 9).forEach((p) => d({ choices: [{ index: 0, delta: { tool_calls: [{ index: ti, function: { arguments: p } }] } }] }));
      ti++;
    }
  }
  d({ choices: [{ index: 0, delta: {}, finish_reason: finish || (ti ? 'tool_calls' : 'stop') }] });
  d({ choices: [], usage: { prompt_tokens: usage.in, completion_tokens: usage.out } });
  out.push('data: [DONE]\n\n');
  return out.join('');
}

function geminiSSE(blocks, finish, usage) {
  usage = usage || { in: 100, out: 20 };
  const out = [];
  const d = (o) => out.push('data: ' + JSON.stringify(o) + '\r\n\r\n');
  for (const b of blocks) {
    if (b.type === 'text') chunk(b.text, 6).forEach((t) => d({ candidates: [{ content: { role: 'model', parts: [{ text: t }] } }] }));
    else if (b.type === 'tool_use') d({ candidates: [{ content: { role: 'model', parts: [{ functionCall: { name: b.name, args: b.input }, thoughtSignature: 'sig-' + b.id }] } }] });
  }
  d({ candidates: [{ content: { role: 'model', parts: [{ text: '' }] }, finishReason: finish || 'STOP' }], usageMetadata: { promptTokenCount: usage.in, candidatesTokenCount: usage.out } });
  return out.join('');
}

/* server palsu: script = array fungsi (req)=>spec; spec: {kind, blocks, stop, usage} atau {status, json} */
function startLLM(script, requests) {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      let body = '';
      req.on('data', (d) => (body += d));
      req.on('end', () => {
        let parsed = null;
        try { parsed = JSON.parse(body); } catch (e) { /* */ }
        const rec = { url: req.url, headers: req.headers, body: parsed };
        requests.push(rec);
        const fn = script.shift();
        if (!fn) { res.writeHead(500, { 'content-type': 'application/json' }); res.end('{"error":{"message":"script habis"}}'); return; }
        const spec = fn(rec);
        if (spec.status && spec.status >= 400) {
          res.writeHead(spec.status, Object.assign({ 'content-type': 'application/json' }, spec.headers || {}));
          res.end(JSON.stringify(spec.json || { error: { message: 'x' } }));
          return;
        }
        const text = spec.kind === 'openai' ? openaiSSE(spec.blocks, spec.stop, spec.usage) : spec.kind === 'gemini' ? geminiSSE(spec.blocks, spec.stop, spec.usage) : anthropicSSE(spec.blocks, spec.stop, spec.usage);
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        const parts = chunk(text, spec.slice || 13);
        let i = 0;
        const next = () => {
          if (res.destroyed) return;
          if (i >= parts.length) { res.end(); return; }
          res.write(parts[i++]);
          setTimeout(next, spec.delay || 0);
        };
        next();
      });
    });
    srv.listen(0, '127.0.0.1', () => resolve({ srv, port: srv.address().port }));
  });
}

module.exports = { makeSandbox, startLLM, anthropicSSE, openaiSSE, geminiSSE, globToRegex };
