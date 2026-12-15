/* HANZ CODE — providers.js
 * Tiga keluarga API: Anthropic Messages, OpenAI Chat Completions (dan yang kompatibel), Gemini.
 * Format pesan internal mirip Anthropic:
 *   user:      [{type:'text'},{type:'image',mime,data},{type:'tool_result',tool_use_id,name,content,is_error}]
 *   assistant: [{type:'text'},{type:'tool_use',id,name,input,sig?},{type:'thinking',...}] */
(function (W) {
'use strict';
const HZ = (W.HZ = W.HZ || {});
const { U, Host, ApiError, AbortError } = HZ;

const PRESETS = {
  anthropic: { label: 'Anthropic (Claude)', type: 'anthropic', base: 'https://api.anthropic.com', model: 'claude-sonnet-5-5', models: ['claude-sonnet-5-5', 'claude-opus-5-5', 'claude-haiku-5-5', 'claude-fable-5-2'], maxTokens: 32000, ctx: 200000, key: 'sk-ant-...' },
  openai: { label: 'OpenAI', type: 'openai', base: 'https://api.openai.com/v1', model: 'gpt-5', models: ['gpt-5', 'gpt-5-mini', 'gpt-4.1', 'gpt-4o'], maxTokens: 16384, ctx: 128000, key: 'sk-...' },
  gemini: { label: 'Google Gemini', type: 'gemini', base: 'https://generativelanguage.googleapis.com', model: 'gemini-2.5-pro', models: ['gemini-2.5-pro', 'gemini-2.5-flash', 'gemini-3-pro-preview'], maxTokens: 16384, ctx: 400000, key: 'AIza...' },
  openrouter: { label: 'OpenRouter', type: 'openai', base: 'https://openrouter.ai/api/v1', model: 'anthropic/claude-sonnet-5.5', models: ['anthropic/claude-sonnet-5.5', 'anthropic/claude-opus-5.5', 'openai/gpt-5', 'google/gemini-2.5-pro', 'deepseek/deepseek-chat'], maxTokens: 16384, ctx: 200000, key: 'sk-or-...' },
  deepseek: { label: 'DeepSeek', type: 'openai', base: 'https://api.deepseek.com/v1', model: 'deepseek-chat', models: ['deepseek-chat', 'deepseek-reasoner'], maxTokens: 8192, ctx: 128000, key: 'sk-...' },
  groq: { label: 'Groq', type: 'openai', base: 'https://api.groq.com/openai/v1', model: 'llama-3.3-70b-versatile', models: ['llama-3.3-70b-versatile'], maxTokens: 8192, ctx: 128000, key: 'gsk_...' },
  ollama: { label: 'Ollama / LM Studio (lokal)', type: 'openai', base: 'http://127.0.0.1:11434/v1', model: 'qwen2.5-coder:7b', models: [], maxTokens: 4096, ctx: 32000, key: '(boleh kosong)' },
  custom: { label: 'Custom (OpenAI-compatible)', type: 'openai', base: '', model: '', models: [], maxTokens: 8192, ctx: 128000, key: 'API key' },
};

function newProvider(preset) {
  const p = PRESETS[preset] || PRESETS.custom;
  return {
    id: U.uid('p_'), name: p.label, preset: preset in PRESETS ? preset : 'custom', type: p.type, baseUrl: p.base, apiKey: '',
    model: p.model, temperature: '', topP: '', maxTokens: p.maxTokens, ctx: p.ctx, system: '', effort: '', thinking: 'auto',
  };
}

function apiUrl(base, path) {
  base = String(base || '').replace(/\/+$/, '');
  const m = path.match(/^\/(v1beta|v1)\//);
  if (m && base.endsWith('/' + m[1])) path = path.slice(m[1].length + 1);
  return base + path;
}

/* gabung pesan berurutan dengan role sama; tool_result selalu di depan */
function normalize(messages) {
  const out = [];
  for (const m of messages) {
    const content = (m.content || []).filter(Boolean);
    if (!content.length) continue;
    const last = out[out.length - 1];
    if (last && last.role === m.role) last.content = last.content.concat(content);
    else out.push({ role: m.role, content: content.slice() });
  }
  for (const m of out) {
    if (m.role === 'user') m.content.sort((a, b) => (b.type === 'tool_result') - (a.type === 'tool_result'));
  }
  return out;
}

/* ======================= ANTHROPIC ======================= */
const NEW5 = /(opus|sonnet|haiku|fable|mythos)-5\b/;
const NO_SAMPLING = /(opus|sonnet|haiku|fable|mythos)-5\b|opus-4-[78]/;

function toAnthropic(messages, cfg) {
  const msgs = normalize(messages).map((m) => ({
    role: m.role,
    content: m.content.map((b) => {
      switch (b.type) {
        case 'text': return b.text ? { type: 'text', text: b.text } : null;
        case 'image': return { type: 'image', source: { type: 'base64', media_type: b.mime, data: b.data } };
        case 'tool_use': return { type: 'tool_use', id: b.id, name: b.name, input: b.input || {} };
        case 'tool_result': {
          const r = { type: 'tool_result', tool_use_id: b.tool_use_id, content: b.content || '(kosong)' };
          if (b.is_error) r.is_error = true;
          return r;
        }
        case 'thinking': return b.model === cfg.model && b.signature ? { type: 'thinking', thinking: b.thinking || '', signature: b.signature } : null;
        case 'redacted_thinking': return b.model === cfg.model && b.data ? { type: 'redacted_thinking', data: b.data } : null;
        default: return null;
      }
    }).filter(Boolean),
  })).filter((m) => m.content.length);
  const last = msgs[msgs.length - 1];
  if (last) last.content[last.content.length - 1].cache_control = { type: 'ephemeral' };
  return msgs;
}

function anthropicReq(cfg, req) {
  const d = cfg._drop || {};
  const body = {
    model: cfg.model,
    max_tokens: Number(cfg.maxTokens) || 32000,
    stream: true,
    system: [{ type: 'text', text: req.system, cache_control: { type: 'ephemeral' } }],
    messages: toAnthropic(req.messages, cfg),
  };
  if (req.tools && req.tools.length) body.tools = req.tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.schema }));
  if (!NO_SAMPLING.test(cfg.model) && !d.sampling) {
    if (U.isNum(cfg.temperature)) body.temperature = Number(cfg.temperature);
    else if (U.isNum(cfg.topP)) body.top_p = Number(cfg.topP);
  }
  if (cfg.thinking !== 'off' && !d.thinking) {
    if (NEW5.test(cfg.model)) body.thinking = { type: 'adaptive', display: 'summarized' };
    else if (cfg.thinking === 'on' && /(opus|sonnet)-4-[6-9]/.test(cfg.model)) body.thinking = { type: 'adaptive' };
  }
  if (cfg.effort && !d.effort) body.output_config = { effort: cfg.effort };
  return {
    url: apiUrl(cfg.baseUrl || 'https://api.anthropic.com', '/v1/messages'),
    headers: { 'content-type': 'application/json', 'x-api-key': cfg.apiKey || '', 'anthropic-version': '2023-06-01', accept: 'text/event-stream', 'accept-encoding': 'identity' },
    body: JSON.stringify(body),
  };
}

function anthropicParse(cfg, h) {
  const blocks = [];
  let stop = null;
  const usage = { in: 0, out: 0 };
  const onEvent = (ev, data) => {
    if (ev === 'ping') return;
    let j;
    try { j = JSON.parse(data); } catch (e) { return; }
    switch (j.type) {
      case 'message_start': {
        const u = (j.message && j.message.usage) || {};
        usage.in = (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0);
        break;
      }
      case 'content_block_start': {
        const cb = j.content_block || {};
        let b;
        if (cb.type === 'text') b = { type: 'text', text: cb.text || '' };
        else if (cb.type === 'tool_use') { b = { type: 'tool_use', id: cb.id, name: cb.name, input: {}, _j: '' }; if (h.onTool) h.onTool(cb.name); }
        else if (cb.type === 'thinking') b = { type: 'thinking', thinking: cb.thinking || '', signature: cb.signature || '', model: cfg.model };
        else if (cb.type === 'redacted_thinking') b = { type: 'redacted_thinking', data: cb.data, model: cfg.model };
        else b = { type: cb.type || 'unknown' };
        blocks[j.index] = b;
        break;
      }
      case 'content_block_delta': {
        const b = blocks[j.index];
        const d = j.delta || {};
        if (!b) break;
        if (d.type === 'text_delta') { b.text += d.text || ''; if (h.onText) h.onText(d.text || ''); }
        else if (d.type === 'input_json_delta') b._j += d.partial_json || '';
        else if (d.type === 'thinking_delta') { b.thinking += d.thinking || ''; if (h.onThink) h.onThink(d.thinking || ''); }
        else if (d.type === 'signature_delta') b.signature = (b.signature || '') + (d.signature || '');
        break;
      }
      case 'message_delta':
        if (j.delta && j.delta.stop_reason) stop = j.delta.stop_reason;
        if (j.usage && j.usage.output_tokens != null) usage.out = j.usage.output_tokens;
        break;
      case 'error': {
        const e = j.error || {};
        throw new ApiError(0, e.message || 'Error dari stream', 0, e.type || '');
      }
      default: break;
    }
  };
  const finish = () => {
    const content = [];
    for (const b of blocks) {
      if (!b) continue;
      if (b.type === 'tool_use') {
        if (b._j !== undefined) {
          try { b.input = b._j ? JSON.parse(b._j) : {}; } catch (e) { b.input = {}; b.bad = true; }
          if (b.input === null || typeof b.input !== 'object') { b.input = {}; b.bad = true; }
          delete b._j;
        }
        content.push(b);
      } else if (b.type === 'text') { if (b.text) content.push(b); }
      else if (b.type === 'thinking') { if (b.signature) content.push(b); }
      else if (b.type === 'redacted_thinking') content.push(b);
    }
    return { content, stop: stop || 'end_turn', usage };
  };
  return { onEvent, finish };
}

/* ======================= OPENAI-COMPATIBLE ======================= */
function toOpenAI(messages, system) {
  const out = [{ role: 'system', content: system }];
  for (const m of normalize(messages)) {
    if (m.role === 'user') {
      for (const r of m.content.filter((b) => b.type === 'tool_result')) {
        out.push({ role: 'tool', tool_call_id: r.tool_use_id, content: r.content || '(kosong)' });
      }
      const parts = m.content.filter((b) => b.type === 'text' || b.type === 'image');
      if (parts.length) {
        if (parts.every((p) => p.type === 'text')) out.push({ role: 'user', content: parts.map((p) => p.text).join('\n') });
        else out.push({ role: 'user', content: parts.map((p) => (p.type === 'text' ? { type: 'text', text: p.text } : { type: 'image_url', image_url: { url: 'data:' + p.mime + ';base64,' + p.data } })) });
      }
    } else {
      const text = m.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
      const calls = m.content.filter((b) => b.type === 'tool_use').map((b) => ({ id: b.id, type: 'function', function: { name: b.name, arguments: JSON.stringify(b.input || {}) } }));
      if (!text && !calls.length) continue;
      const msg = { role: 'assistant', content: text || (calls.length ? null : '') };
      if (calls.length) msg.tool_calls = calls;
      out.push(msg);
    }
  }
  return out;
}

function openaiReq(cfg, req) {
  const d = cfg._drop || {};
  const host = String(cfg.baseUrl || 'https://api.openai.com/v1').toLowerCase();
  const official = /api\.openai\.com/.test(host);
  const body = { model: cfg.model, messages: toOpenAI(req.messages, req.system), stream: true };
  const mt = Number(cfg.maxTokens) || 8192;
  if (official !== !!d.flipMct) body.max_completion_tokens = mt;
  else body.max_tokens = mt;
  if (req.tools && req.tools.length) body.tools = req.tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.schema } }));
  if (!d.sampling) {
    if (U.isNum(cfg.temperature)) body.temperature = Number(cfg.temperature);
    if (U.isNum(cfg.topP)) body.top_p = Number(cfg.topP);
  }
  if (!d.stream_options && /openai\.com|openrouter|deepseek|groq|x\.ai|together|mistral/.test(host)) body.stream_options = { include_usage: true };
  const headers = { 'content-type': 'application/json', accept: 'text/event-stream', 'accept-encoding': 'identity' };
  if (cfg.apiKey) headers.authorization = 'Bearer ' + cfg.apiKey;
  if (/openrouter/.test(host)) { headers['x-title'] = 'HANZ CODE'; headers['http-referer'] = 'https://hanz.code.app'; }
  return { url: apiUrl(cfg.baseUrl || 'https://api.openai.com/v1', '/chat/completions'), headers, body: JSON.stringify(body) };
}

function openaiParse(cfg, h) {
  let text = '';
  let fin = '';
  let usage = { in: 0, out: 0 };
  const calls = {};
  let last = -1;
  const onEvent = (ev, data) => {
    if (data === '[DONE]') return;
    let j;
    try { j = JSON.parse(data); } catch (e) { return; }
    if (j.error) throw new ApiError(0, j.error.message || JSON.stringify(j.error), 0, j.error.type || '');
    if (j.usage) usage = { in: j.usage.prompt_tokens || 0, out: j.usage.completion_tokens || 0 };
    const ch = j.choices && j.choices[0];
    if (!ch) return;
    const d = ch.delta || {};
    const think = d.reasoning_content || d.reasoning;
    if (typeof think === 'string' && think && h.onThink) h.onThink(think);
    if (typeof d.content === 'string' && d.content) { text += d.content; if (h.onText) h.onText(d.content); }
    if (Array.isArray(d.tool_calls)) {
      for (const tc of d.tool_calls) {
        const idx = tc.index != null ? tc.index : (tc.id ? Object.keys(calls).length : Math.max(last, 0));
        last = idx;
        const c = calls[idx] || (calls[idx] = { id: '', name: '', args: '' });
        if (tc.id) c.id = tc.id;
        if (tc.function) {
          if (tc.function.name && !c.name) { c.name = tc.function.name; if (h.onTool) h.onTool(c.name); }
          if (tc.function.arguments) c.args += tc.function.arguments;
        }
      }
    }
    if (ch.finish_reason) fin = ch.finish_reason;
  };
  const finish = () => {
    const content = [];
    if (text) content.push({ type: 'text', text });
    for (const k of Object.keys(calls).map(Number).sort((a, b) => a - b)) {
      const c = calls[k];
      if (!c.name) continue;
      let input = {};
      let bad = false;
      try { input = c.args.trim() ? JSON.parse(c.args) : {}; } catch (e) { bad = true; }
      if (input === null || typeof input !== 'object' || Array.isArray(input)) { input = {}; bad = true; }
      const b = { type: 'tool_use', id: c.id || U.uid('call_'), name: c.name, input };
      if (bad) b.bad = true;
      content.push(b);
    }
    return { content, stop: fin === 'length' ? 'max_tokens' : fin || 'end_turn', usage };
  };
  return { onEvent, finish };
}

/* ======================= GEMINI ======================= */
function gemSchema(s) {
  if (Array.isArray(s)) return s.map(gemSchema);
  if (!s || typeof s !== 'object') return s;
  const o = {};
  for (const k of Object.keys(s)) {
    if (k === 'additionalProperties' || k === '$schema' || k === 'default') continue;
    if (k === 'type' && typeof s[k] === 'string') o[k] = s[k].toUpperCase();
    else if (k === 'properties') { o[k] = {}; for (const p of Object.keys(s[k])) o[k][p] = gemSchema(s[k][p]); }
    else o[k] = gemSchema(s[k]);
  }
  return o;
}

function toGemini(messages) {
  const out = [];
  const names = {};
  for (const m of normalize(messages)) {
    const parts = [];
    if (m.role === 'assistant') {
      for (const b of m.content) {
        if (b.type === 'text' && b.text) parts.push({ text: b.text });
        else if (b.type === 'tool_use') {
          names[b.id] = b.name;
          const p = { functionCall: { name: b.name, args: b.input || {} } };
          if (b.sig) p.thoughtSignature = b.sig;
          parts.push(p);
        }
      }
      if (parts.length) out.push({ role: 'model', parts });
    } else {
      for (const b of m.content) {
        if (b.type === 'tool_result') parts.push({ functionResponse: { name: b.name || names[b.tool_use_id] || 'tool', response: b.is_error ? { error: b.content } : { output: b.content } } });
        else if (b.type === 'text' && b.text) parts.push({ text: b.text });
        else if (b.type === 'image') parts.push({ inlineData: { mimeType: b.mime, data: b.data } });
      }
      if (parts.length) out.push({ role: 'user', parts });
    }
  }
  return out;
}

function geminiReq(cfg, req) {
  const d = cfg._drop || {};
  const model = String(cfg.model).replace(/^models\//, '');
  const body = {
    systemInstruction: { parts: [{ text: req.system }] },
    contents: toGemini(req.messages),
    generationConfig: { maxOutputTokens: Number(cfg.maxTokens) || 16384 },
  };
  if (req.tools && req.tools.length) body.tools = [{ functionDeclarations: req.tools.map((t) => ({ name: t.name, description: t.description, parameters: gemSchema(t.schema) })) }];
  if (!d.sampling) {
    if (U.isNum(cfg.temperature)) body.generationConfig.temperature = Number(cfg.temperature);
    if (U.isNum(cfg.topP)) body.generationConfig.topP = Number(cfg.topP);
  }
  return {
    url: apiUrl(cfg.baseUrl || 'https://generativelanguage.googleapis.com', '/v1beta/models/' + encodeURIComponent(model) + ':streamGenerateContent?alt=sse'),
    headers: { 'content-type': 'application/json', 'x-goog-api-key': cfg.apiKey || '', accept: 'text/event-stream', 'accept-encoding': 'identity' },
    body: JSON.stringify(body),
  };
}

function geminiParse(cfg, h) {
  const content = [];
  let cur = null;
  let stop = 'end_turn';
  const usage = { in: 0, out: 0 };
  const onEvent = (ev, data) => {
    let j;
    try { j = JSON.parse(data); } catch (e) { return; }
    if (j.error) throw new ApiError(Number(j.error.code) || 0, j.error.message || 'Error Gemini', 0, j.error.status || '');
    if (j.promptFeedback && j.promptFeedback.blockReason) throw new ApiError(400, 'Diblokir Gemini: ' + j.promptFeedback.blockReason);
    if (j.usageMetadata) {
      usage.in = j.usageMetadata.promptTokenCount || usage.in;
      usage.out = (j.usageMetadata.candidatesTokenCount || 0) + (j.usageMetadata.thoughtsTokenCount || 0);
    }
    const c = j.candidates && j.candidates[0];
    if (!c) return;
    for (const p of (c.content && c.content.parts) || []) {
      if (p.functionCall) {
        const b = { type: 'tool_use', id: U.uid('g_'), name: p.functionCall.name, input: p.functionCall.args || {} };
        if (p.thoughtSignature) b.sig = p.thoughtSignature;
        content.push(b);
        cur = null;
        if (h.onTool) h.onTool(b.name);
      } else if (typeof p.text === 'string' && p.text) {
        if (p.thought) { if (h.onThink) h.onThink(p.text); continue; }
        if (!cur) { cur = { type: 'text', text: '' }; content.push(cur); }
        cur.text += p.text;
        if (h.onText) h.onText(p.text);
      }
    }
    if (c.finishReason) stop = c.finishReason === 'MAX_TOKENS' ? 'max_tokens' : c.finishReason === 'STOP' ? 'end_turn' : 'other:' + c.finishReason;
  };
  const finish = () => ({ content: content.filter((b) => b.type !== 'text' || b.text), stop, usage });
  return { onEvent, finish };
}

const ADAPTERS = {
  anthropic: { build: anthropicReq, parser: anthropicParse },
  openai: { build: openaiReq, parser: openaiParse },
  gemini: { build: geminiReq, parser: geminiParse },
};

/* ======================= HTTP + retry ======================= */
function httpStream(req, onChunk, signal) {
  return new Promise((resolve, reject) => {
    let status = 0;
    let headers = {};
    let err = '';
    let fatal = null;
    const r = Host.start('http', { url: req.url, method: 'POST', headers: req.headers, body: req.body, stream: true, timeout: 600 }, (t, d) => {
      if (t === 'head') { status = d.status; headers = d.headers || {}; }
      else if (t === 'chunk') {
        if (status >= 400) err += d;
        else if (!fatal) { try { onChunk(d); } catch (e) { fatal = e; Host.cancel(r.id); } }
      }
    });
    const off = signal.on(() => Host.cancel(r.id));
    r.done.then(
      () => { off(); if (fatal) reject(fatal); else resolve({ status, headers, err }); },
      (e) => { off(); reject(fatal || e); }
    );
  });
}

function errMsg(text, status) {
  try {
    let j = JSON.parse(text);
    if (Array.isArray(j)) j = j[0];
    const e = j && (j.error || j);
    const m = e && (e.message || e.msg);
    if (m) return String(m);
    if (typeof e === 'string') return e;
  } catch (e) { /* bukan JSON */ }
  return String(text || 'HTTP ' + status).slice(0, 400);
}

function apiErr(res) {
  let kind = '';
  try {
    let j = JSON.parse(res.err);
    if (Array.isArray(j)) j = j[0];
    kind = (j && j.error && (j.error.type || j.error.status)) || '';
  } catch (e) { /* bukan JSON */ }
  const ra = Number(res.headers && res.headers['retry-after']);
  return new ApiError(res.status, errMsg(res.err, res.status), isNaN(ra) ? 0 : ra, String(kind));
}

const RETRY_STATUS = new Set([408, 409, 425, 429, 500, 502, 503, 504, 529]);
const RETRY_KIND = /overloaded|rate_limit|api_error|unavailable|resource_exhausted|internal/i;
const NET_ERR = /timeout|timed out|reset|refused|unreachable|resolve|socket|ssl|handshake|eof|closed|network|failed to connect|connection|stream|broken pipe/i;

function retryable(e) {
  if (e instanceof ApiError) return RETRY_STATUS.has(e.status) || RETRY_KIND.test(e.kind);
  return NET_ERR.test(String(e && e.message));
}

/* kalau server bilang parameter nggak didukung, buang lalu coba lagi */
function dropParams(cfg, msg) {
  const d = cfg._drop;
  msg = String(msg || '').toLowerCase();
  let changed = false;
  const rules = [
    ['sampling', /temperature|top_p|top_k|sampling/],
    ['thinking', /thinking|adaptive|budget_tokens/],
    ['effort', /effort|output_config/],
    ['stream_options', /stream_options|include_usage/],
    ['flipMct', /max_completion_tokens|max_tokens/],
  ];
  for (const [k, re] of rules) {
    if (!d[k] && re.test(msg)) { d[k] = true; changed = true; }
  }
  return changed;
}

const memo = {};
const sleepA = (ms, sig) => new Promise((res) => { const t = setTimeout(res, ms); sig.on(() => { clearTimeout(t); res(); }); });

/* req: {system, messages, tools:[{name,description,schema}]}
 * h: {signal, onText, onThink, onTool, onRetry, onReset} -> {content, stop, usage} */
async function callLLM(cfg0, req, h) {
  h = h || {};
  const signal = h.signal || new HZ.Abort();
  const ad = ADAPTERS[cfg0.type];
  if (!ad) throw new Error('Tipe provider tidak dikenal: ' + cfg0.type);
  if (!cfg0.model) throw new Error('Nama model belum diisi.');
  const local = /^https?:\/\/(127\.|localhost|192\.168\.|10\.|0\.0\.0\.0)/i.test(cfg0.baseUrl || '');
  if (!cfg0.apiKey && !local) throw new Error('API key belum diisi. Buka Pengaturan > Provider AI.');
  const key = [cfg0.type, cfg0.baseUrl, cfg0.model].join('|');
  const cfg = Object.assign({}, cfg0, { _drop: memo[key] || (memo[key] = {}) });
  for (let attempt = 1; ; attempt++) {
    const st = ad.parser(cfg, h);
    const sse = HZ.sse(st.onEvent);
    try {
      const res = await httpStream(ad.build(cfg, req), sse.push, signal);
      if (res.status >= 400) throw apiErr(res);
      sse.flush();
      if (signal.aborted) throw new AbortError();
      return st.finish();
    } catch (e) {
      if (signal.aborted || e instanceof AbortError) throw new AbortError();
      if (e instanceof ApiError && e.status === 400 && dropParams(cfg, e.message)) { if (h.onReset) h.onReset(); continue; }
      if (attempt < 5 && retryable(e)) {
        if (h.onRetry) h.onRetry(attempt, e.message);
        if (h.onReset) h.onReset();
        const wait = e.retryAfter ? Math.min(e.retryAfter * 1000, 60000) : Math.min(30000, 1000 * Math.pow(2, attempt - 1)) + Math.random() * 400;
        await sleepA(wait, signal);
        if (signal.aborted) throw new AbortError();
        continue;
      }
      throw e;
    }
  }
}

async function listModels(cfg) {
  const headers = { accept: 'application/json', 'accept-encoding': 'identity' };
  let url;
  if (cfg.type === 'anthropic') {
    url = apiUrl(cfg.baseUrl || 'https://api.anthropic.com', '/v1/models?limit=100');
    headers['x-api-key'] = cfg.apiKey || '';
    headers['anthropic-version'] = '2023-06-01';
  } else if (cfg.type === 'gemini') {
    url = apiUrl(cfg.baseUrl || 'https://generativelanguage.googleapis.com', '/v1beta/models?pageSize=200');
    headers['x-goog-api-key'] = cfg.apiKey || '';
  } else {
    url = apiUrl(cfg.baseUrl, '/models');
    if (cfg.apiKey) headers.authorization = 'Bearer ' + cfg.apiKey;
  }
  const r = await Host.call('http', { url, method: 'GET', headers, timeout: 30 });
  if (r.status >= 400) throw new Error('HTTP ' + r.status + ': ' + errMsg(r.body, r.status));
  const j = JSON.parse(r.body);
  let items;
  if (cfg.type === 'gemini') {
    items = (j.models || []).filter((m) => !m.supportedGenerationMethods || m.supportedGenerationMethods.includes('generateContent'))
      .map((m) => ({ id: String(m.name).replace(/^models\//, ''), name: m.displayName, ctx: m.inputTokenLimit, maxOut: m.outputTokenLimit }));
  } else {
    items = (j.data || j.models || []).map((m) => ({ id: m.id || m.name, name: m.display_name || m.name, ctx: m.max_input_tokens || m.context_length, maxOut: m.max_tokens || m.max_output_tokens }));
  }
  return items.filter((m) => m.id);
}

async function testProvider(cfg) {
  const r = await callLLM(Object.assign({}, cfg, { maxTokens: 1024 }), {
    system: 'Kamu asisten singkat.',
    messages: [{ role: 'user', content: [{ type: 'text', text: 'Balas dengan satu kata: OK' }] }],
    tools: [],
  }, { signal: new HZ.Abort() });
  const t = r.content.filter((b) => b.type === 'text').map((b) => b.text).join('').trim();
  return t || '(respons kosong, tapi koneksi berhasil)';
}

function errText(e) {
  if (!e) return 'Error tidak diketahui';
  const m = String(e.message || e);
  if (e instanceof ApiError) {
    if (e.status === 401 || e.status === 403) return 'API key ditolak / nggak punya akses (' + e.status + '). Cek key & provider di Pengaturan. ' + m;
    if (e.status === 404) return 'Model atau endpoint nggak ketemu (404). Cek nama model & Base URL. ' + m;
    if (e.status === 429) return 'Kena rate limit atau kuota habis (429). ' + m;
    if (e.status) return 'API error ' + e.status + ': ' + m;
  }
  return m;
}

HZ.providers = { PRESETS, newProvider, callLLM, listModels, testProvider, errText, apiUrl, normalize, toAnthropic, toOpenAI, toGemini, gemSchema };
})(window);
