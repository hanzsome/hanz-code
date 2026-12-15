/* HANZ CODE — ui2.js
 * Form provider AI, pengaturan, file manager, dan boot aplikasi. */
(function (W) {
'use strict';
const HZ = (W.HZ = W.HZ || {});
const { U, Host } = HZ;
const A = HZ.agent;
const P = HZ.providers;
const ui = HZ.ui;
const { el, ic, toast, openSheet, confirmDlg, st, $ } = ui;

const fld = (label, control, hint) => el('label', { class: 'fld' }, el('span', { text: label }), control, hint ? el('small', { text: hint }) : null);
const sec = (t) => el('div', { class: 'sec', text: t });
const inputEl = (v, o) => el('input', Object.assign({ type: 'text', value: v == null ? '' : String(v), autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false' }, o || {}));
const opts = (list, cur) => list.map((x) => el('option', { value: x[0], text: x[1], selected: x[0] === cur }));
const save = () => { A.store.saveSettings(st.settings); ui.updateMeta(); };
let settingsRefresh = null;
const PR = (k) => P.PRESETS[k] || P.PRESETS.custom;

function promptDlg(title, ph, val) {
  return new Promise((resolve) => {
    let v = null;
    openSheet(title, (body, api) => {
      const i = inputEl(val || '', { placeholder: ph });
      body.append(i, el('div', { class: 'btns' },
        el('button', { class: 'btn amber', text: 'OK', onclick: () => { v = i.value.trim(); api.close(); } }),
        el('button', { class: 'btn ghost', text: 'Batal', onclick: () => api.close() })));
      setTimeout(() => i.focus(), 150);
    }, { onClose: () => resolve(v) });
  });
}

/* ======================= PROVIDER ======================= */
function openProviderForm(p, isNew) {
  const s = st.settings;
  const d = Object.assign({}, p || P.newProvider(s.providers.length ? 'openai' : 'anthropic'));
  openSheet(isNew ? 'Tambah provider AI' : 'Atur provider AI', (body, api) => {
    const preset = el('select', {}, Object.keys(P.PRESETS).map((k) => el('option', { value: k, text: P.PRESETS[k].label, selected: d.preset === k })));
    const name = inputEl(d.name, { placeholder: 'Nama provider' });
    const base = inputEl(d.baseUrl, { type: 'url', placeholder: 'https://api.anthropic.com' });
    const key = inputEl(d.apiKey, { type: 'password', placeholder: PR(d.preset).key });
    const model = inputEl(d.model, { list: 'modelList', placeholder: 'nama model' });
    const dl = el('datalist', { id: 'modelList' });
    const temp = inputEl(d.temperature, { type: 'number', step: '0.1', placeholder: 'default' });
    const topp = inputEl(d.topP, { type: 'number', step: '0.05', placeholder: 'default' });
    const maxt = inputEl(d.maxTokens, { type: 'number' });
    const ctx = inputEl(d.ctx, { type: 'number' });
    const effort = el('select', {}, opts([['', 'default'], ['low', 'low'], ['medium', 'medium'], ['high', 'high'], ['xhigh', 'xhigh'], ['max', 'max']], d.effort || ''));
    const think = el('select', {}, opts([['auto', 'Otomatis'], ['on', 'Aktif (model 4.6+)'], ['off', 'Matikan']], d.thinking || 'auto'));
    const sys = el('textarea', { class: 'f', placeholder: 'You are a helpful AI assistant… (opsional)', text: d.system || '' });
    const def = el('input', { type: 'checkbox', checked: s.defaultProvider === d.id || !s.providers.length });
    const res = el('div', { class: 'res', hidden: true });
    const ant = el('div', {}, fld('Effort (Claude)', effort, 'Seberapa dalam agent berpikir. Kosongkan = default model.'), fld('Thinking (Claude)', think, 'Otomatis: ringkasan pikiran tampil di model 5.x.'));
    const warn = el('small', { class: 'muted', text: 'Model Claude 5.x tidak menerima temperature/top_p custom (otomatis dilewati). Kosongkan saja.' });
    const fillList = (models) => { dl.innerHTML = ''; for (const m of models || []) dl.append(el('option', { value: m })); };
    const sync = () => { const pr = PR(preset.value); ant.hidden = pr.type !== 'anthropic'; warn.hidden = pr.type !== 'anthropic'; };
    fillList(PR(d.preset).models);
    sync();
    preset.onchange = () => {
      const pr = PR(preset.value);
      if (!name.value || Object.keys(P.PRESETS).some((k) => P.PRESETS[k].label === name.value)) name.value = pr.label;
      base.value = pr.base; model.value = pr.model; maxt.value = pr.maxTokens; ctx.value = pr.ctx; key.placeholder = pr.key;
      fillList(pr.models); sync();
    };
    const collect = () => {
      const pr = PR(preset.value);
      return Object.assign({}, d, {
        name: name.value.trim() || pr.label, preset: preset.value, type: pr.type, baseUrl: base.value.trim().replace(/\/+$/, ''), apiKey: key.value.trim(),
        model: model.value.trim(), temperature: temp.value.trim(), topP: topp.value.trim(), maxTokens: Number(maxt.value) || pr.maxTokens, ctx: Number(ctx.value) || pr.ctx,
        system: sys.value, effort: effort.value, thinking: think.value,
      });
    };
    const show = (ok, t) => { res.hidden = false; res.className = 'res ' + (ok ? 'ok' : 'bad'); res.textContent = t; };
    const eye = el('button', { class: 'btn ghost', text: 'Lihat', style: 'padding:11px 12px', onclick: () => { key.type = key.type === 'password' ? 'text' : 'password'; } });
    const btnModels = el('button', { class: 'btn', text: 'Ambil daftar model', onclick: async () => {
      btnModels.disabled = true;
      try {
        const list = await P.listModels(collect());
        fillList(list.map((m) => m.id));
        show(true, list.length + ' model ditemukan. Ketuk kolom Nama Model buat milih.');
      } catch (e) { show(false, 'Gagal ambil model: ' + P.errText(e)); }
      btnModels.disabled = false;
    } });
    const btnTest = el('button', { class: 'btn', text: 'Tes koneksi', onclick: async () => {
      btnTest.disabled = true;
      show(true, 'Menguji…');
      try { show(true, 'Tersambung. Balasan model: ' + (await P.testProvider(collect()))); } catch (e) { show(false, P.errText(e)); }
      btnTest.disabled = false;
    } });
    body.append(
      el('div', { class: 'g2' }, fld('Nama', name), fld('Provider', preset)),
      fld('Base URL', base, 'Biarkan default atau pakai endpoint custom/proxy.'),
      fld('API Key', el('div', { class: 'row' }, el('div', { class: 'grow' }, key), eye), 'Disimpan lokal di HP, nggak dikirim ke mana-mana selain ke provider ini.'),
      fld('Nama Model', model), dl,
      el('div', { class: 'g3' }, fld('Temperature', temp), fld('Max Tokens', maxt), fld('Top P', topp)), warn,
      fld('Batas konteks (token)', ctx, 'Dipakai buat auto-ringkas. Isi sesuai model, atau lebih kecil biar hemat.'),
      ant,
      fld('System Prompt (opsional)', sys, 'Ditambahkan ke prompt agent. Aturan tool & keamanan agent tetap jalan.'),
      el('label', { class: 'chk' }, def, el('span', { text: 'Jadikan provider default' })),
      el('div', { class: 'btnrow' }, btnModels, btnTest), res,
      el('div', { class: 'btns' },
        el('button', { class: 'btn amber', text: 'Simpan', onclick: async () => {
          const c = collect();
          if (!c.baseUrl) { toast('Isi Base URL dulu'); return; }
          if (!c.model) { toast('Isi nama model dulu'); return; }
          const i = s.providers.findIndex((x) => x.id === c.id);
          if (i >= 0) s.providers[i] = c; else s.providers.push(c);
          if (def.checked || !s.defaultProvider) s.defaultProvider = c.id;
          await A.store.saveSettings(s);
          ui.updateMeta();
          if (st.S && !st.S.messages.length) ui.renderSession(st.S);
          if (settingsRefresh) settingsRefresh();
          api.close();
          toast('Provider disimpan');
        } }),
        isNew ? null : el('button', { class: 'btn danger', text: 'Hapus provider', onclick: async () => {
          if (!(await confirmDlg('Hapus provider?', d.name, 'Hapus', true))) return;
          s.providers = s.providers.filter((x) => x.id !== d.id);
          if (s.defaultProvider === d.id) s.defaultProvider = s.providers[0] ? s.providers[0].id : null;
          await A.store.saveSettings(s);
          ui.updateMeta();
          if (settingsRefresh) settingsRefresh();
          api.close();
        } }))
    );
  }, { full: true });
}
ui.openProviderForm = openProviderForm;

/* ======================= PENGATURAN ======================= */
const TERMUX_CMDS = 'pkg update -y && pkg install -y nodejs python git ffmpeg\nmkdir -p ~/.termux && echo "allow-external-apps=true" >> ~/.termux/termux.properties\ntermux-setup-storage\ntermux-reload-settings';

function openSettings() {
  const s = st.settings;
  openSheet('Pengaturan', (body) => {
    const build = () => {
      body.innerHTML = '';
      const pm = st.perm || {};
      const prov = s.providers.map((p) => el('button', { class: 'card prov', style: 'width:100%', onclick: () => openProviderForm(p, false) },
        el('div', { class: 'b' }, el('b', { text: p.name }), el('span', { text: p.model + ' · ' + p.baseUrl })),
        s.defaultProvider === p.id ? el('span', { class: 'badge', text: 'DEFAULT' }) : null));
      const row = (ok, text, name, extra) => el('div', { class: 'kv' }, el('span', { class: 'dot' + (ok ? ' ok' : '') }), el('span', { class: 'grow', text }),
        ok || !name ? extra || null : el('button', { class: 'btn', text: 'Aktifkan', onclick: () => Host.call('perm.request', { name }) }));
      const tres = el('div', { class: 'res', hidden: true });
      const termux = HZ.env && HZ.env.termuxInstalled;
      body.append(
        sec('provider ai'), ...prov,
        el('button', { class: 'btn', text: '+ Tambah provider', onclick: () => openProviderForm(null, true) }),
        sec('izin & akses'),
        el('div', { class: 'card' },
          row(pm.storage !== false, 'Akses semua file (nulis ke /sdcard)', 'storage'),
          row(pm.notif !== false, 'Notifikasi saat agent selesai', 'notif'),
          row(!!pm.battery, 'Abaikan hemat baterai (biar jalan di latar)', 'battery'),
          termux ? row(!!pm.termux, 'Jalanin perintah di Termux', 'termux', el('button', { class: 'btn', text: 'Info app', onclick: () => Host.call('perm.request', { name: 'appsettings' }) })) : row(false, 'Termux belum terpasang (shell terbatas)', null)),
        sec('termux'),
        el('div', { class: 'card' },
          el('p', { class: 'muted', style: 'margin:0 0 6px;font-size:13.5px', text: 'Biar agent bisa jalanin node, python, git, ffmpeg: tempel ini di Termux, lalu tutup-buka Termux.' }),
          el('pre', { class: 'sh', text: TERMUX_CMDS }),
          el('div', { class: 'btnrow' },
            el('button', { class: 'btn', text: 'Salin perintah', onclick: () => Host.call('device', { action: 'clipboard_set', text: TERMUX_CMDS }).then(() => toast('Disalin')) }),
            el('button', { class: 'btn', text: 'Tes Termux', onclick: async () => {
              tres.hidden = false; tres.className = 'res'; tres.textContent = 'Menguji…';
              try {
                const r = await Host.call('termux.exec', { command: 'echo termux-ok; node -v 2>&1; python3 -V 2>&1; git --version 2>&1; ffmpeg -version 2>&1 | head -1', cwd: s.workspace, timeout: 25 });
                HZ.termuxOk = true;
                tres.className = 'res ok'; tres.textContent = String(r.out || '') + (r.err ? '\n' + r.err : '');
              } catch (e) { HZ.termuxOk = null; tres.className = 'res bad'; tres.textContent = e.message; }
            } })), tres),
        sec('perilaku agent'),
        fld('Mode izin default', (() => { const x = el('select', {}, opts([['ask', 'Tanya dulu (semua tulis & perintah)'], ['auto-edit', 'Auto-edit (tulis file auto, perintah tanya)'], ['auto', 'Otonom (jalan sendiri, yang berisiko tanya)'], ['plan', 'Rencana (hanya baca)']], s.mode)); x.onchange = () => { s.mode = x.value; save(); }; return x; })()),
        fld('Shell buat perintah', (() => { const x = el('select', {}, opts([['auto', 'Otomatis (Termux kalau ada)'], ['termux', 'Selalu Termux'], ['android', 'Shell Android bawaan']], s.shell)); x.onchange = () => { s.shell = x.value; HZ.termuxOk = null; save(); }; return x; })()),
        fld('Batas langkah per tugas', (() => { const x = inputEl(s.maxSteps, { type: 'number' }); x.onchange = () => { s.maxSteps = U.clamp(Number(x.value) || 60, 5, 300); save(); }; return x; })()),
        el('label', { class: 'chk' }, (() => { const x = el('input', { type: 'checkbox', checked: !!s.compact }); x.onchange = () => { s.compact = x.checked; save(); }; return x; })(), el('span', { text: 'Auto-ringkas konteks kalau hampir penuh' })),
        el('button', { class: 'btn', text: 'Reset izin "selalu izinkan"', onclick: () => { s.allow = { bash: [], tools: {} }; save(); toast('Izin direset'); } }),
        sec('folder kerja default'),
        fld('Dipakai buat chat baru', (() => { const x = inputEl(s.workspace); x.onchange = () => { const v = U.normPath(x.value.trim() || s.workspace); s.workspace = v.startsWith('/') ? v : s.workspace; x.value = s.workspace; HZ.env.workspace = s.workspace; save(); }; return x; })(), 'Harus path absolut, mis. /storage/emulated/0/HanzAgent'),
        sec('instruksi kustom'),
        fld('Selalu diikuti agent', (() => { const x = el('textarea', { class: 'f', placeholder: 'mis. Selalu jawab singkat. Pakai tab. Komentar kode Bahasa Indonesia.', text: s.instructions || '' }); x.onchange = () => { s.instructions = x.value; save(); }; return x; })()),
        sec('data'),
        el('button', { class: 'btn danger', text: 'Hapus semua riwayat chat', onclick: async () => {
          if (!(await confirmDlg('Hapus semua chat?', 'Riwayat chat dihapus permanen. Pengaturan & provider tetap.', 'Hapus semua', true))) return;
          for (const x of A.store.index.slice()) await A.store.remove(x.id);
          ui.newChat();
          toast('Riwayat dihapus');
        } }),
        el('p', { class: 'muted', style: 'font-size:12.5px;margin-top:16px', text: 'HANZ CODE ' + ((HZ.env && HZ.env.version) || '') + ' · API key disimpan lokal di HP.' })
      );
    };
    settingsRefresh = build;
    build();
  }, { full: true, onClose: () => { settingsRefresh = null; } });
}
ui.openSettings = openSettings;
ui.permHooks.push(() => { if (settingsRefresh) settingsRefresh(); });

/* ======================= FILE MANAGER ======================= */
async function openFile(p) {
  let stt;
  try { stt = await Host.call('fs.stat', { path: p }); } catch (e) { toast(e.message); return; }
  const rel = U.relTo(p, st.S.cwd);
  openSheet(U.baseName(p), (body, api) => {
    body.append(el('div', { class: 'muted mono', style: 'font-size:12px;margin-bottom:8px;word-break:break-all', text: p + ' · ' + U.fmtSize(stt.size) }));
    const btns = el('div', { class: 'btnrow' });
    const holder = el('div');
    body.append(btns, holder);
    const mention = el('button', { class: 'btn', text: 'Sebut di chat', onclick: () => { ui.closeAllSheets(); ui.setInput(($('inp').value ? $('inp').value + ' ' : '') + '@' + rel + ' '); } });
    const del = el('button', { class: 'btn danger', text: 'Hapus', onclick: async () => {
      if (!(await confirmDlg('Hapus file?', p, 'Hapus', true))) return;
      await Host.call('fs.rm', { path: p, recursive: false });
      api.close(); toast('Dihapus'); if (ui.refreshFiles) ui.refreshFiles();
    } });
    btns.append(mention);
    if (stt.size > 400000) { holder.append(el('div', { class: 'res', text: 'File terlalu besar buat diedit di sini.' })); btns.append(del); return; }
    Host.call('fs.read', { path: p }).then((r) => {
      if (r.binary) { holder.append(el('div', { class: 'res', text: 'File biner, nggak bisa ditampilkan.' })); btns.append(del); return; }
      const ta = el('textarea', { class: 'f code-ed', spellcheck: 'false', text: r.text });
      holder.append(ta);
      btns.append(el('button', { class: 'btn amber', text: 'Simpan', onclick: async () => { await Host.call('fs.write', { path: p, text: ta.value }); toast('Tersimpan'); } }));
      if (/\.html?$/i.test(p)) btns.append(el('button', { class: 'btn', text: 'Preview', onclick: () => Host.call('preview', { url: 'file://' + p }) }));
      btns.append(del);
    }).catch((e) => holder.append(el('div', { class: 'res bad', text: e.message })));
  }, { full: true });
}

function openFiles(startDir) {
  let dir = startDir || st.S.cwd;
  openSheet('File', (body) => {
    const crumbs = el('div', { class: 'crumbs' });
    const bar = el('div', { class: 'btnrow' });
    const list = el('div');
    body.append(crumbs, bar, list);
    const row = (icon, name, size, fn, isDir) => el('button', { class: 'fr' + (isDir ? ' d' : ''), onclick: fn }, el('span', { html: ic(icon, 18) }), el('span', { class: 'n', text: name }), el('span', { class: 's', text: size }));
    const go = async (p) => {
      dir = p;
      crumbs.innerHTML = '';
      const segs = p.split('/').filter(Boolean);
      crumbs.append(el('button', { text: '/', onclick: () => go('/') }));
      segs.forEach((sg, i) => crumbs.append(el('button', { text: sg + (i < segs.length - 1 ? ' /' : ''), onclick: () => go('/' + segs.slice(0, i + 1).join('/')) })));
      crumbs.scrollLeft = crumbs.scrollWidth;
      list.innerHTML = '';
      let r;
      try { r = await Host.call('fs.list', { path: p, depth: 1, max: 600 }); }
      catch (e) { list.append(el('div', { class: 'res bad', text: 'Gagal buka folder: ' + e.message + '. Cek izin "Akses semua file".' })); return; }
      if (p !== '/') list.append(row('back', '..', '', () => go(U.normPath(p + '/..') || '/'), true));
      if (!r.items.length) list.append(el('div', { class: 'muted', style: 'padding:14px', text: 'Folder kosong.' }));
      const base = p.replace(/\/$/, '');
      for (const it of r.items) list.append(row(it.d ? 'folder' : 'file', it.p, it.d ? '' : U.fmtSize(it.s), () => (it.d ? go(base + '/' + it.p) : openFile(base + '/' + it.p)), it.d));
    };
    ui.refreshFiles = () => go(dir);
    bar.append(
      el('button', { class: 'btn amber', text: 'Jadikan folder kerja', onclick: () => { st.S.cwd = dir; ui.updateMeta(); A.store.saveSoon(st.S); toast('Folder kerja: ' + U.baseName(dir)); } }),
      el('button', { class: 'btn', text: 'Folder baru', onclick: async () => { const n = await promptDlg('Folder baru', 'nama-folder'); if (n) { await Host.call('fs.mkdirs', { path: dir + '/' + n }); go(dir); } } }),
      el('button', { class: 'btn', text: 'File baru', onclick: async () => { const n = await promptDlg('File baru', 'nama-file.txt'); if (n) { await Host.call('fs.write', { path: dir + '/' + n, text: '' }); await go(dir); openFile(dir.replace(/\/$/, '') + '/' + n); } } }));
    go(dir);
  }, { full: true, onClose: () => { ui.refreshFiles = null; } });
}
ui.openFiles = openFiles;

/* ======================= BOOT ======================= */
async function boot() {
  if (!Host.has()) { document.body.innerHTML = '<div class="nonative">Buka lewat aplikasi HANZ CODE (Android).</div>'; return; }
  try {
    HZ.env = await Host.call('env');
    st.settings = await A.store.loadSettings();
    HZ.env.workspace = st.settings.workspace;
    await A.store.loadIndex();
    st.perm = await Host.call('perm.status').catch(() => ({}));
    let S = null;
    if (A.store.index.length) { try { S = await A.store.loadSession(A.store.index[0].id); } catch (e) { S = null; } }
    st.S = S || A.store.newSession(st.settings.workspace, null);
    ui.renderSession(st.S);
    Host.call('fs.mkdirs', { path: st.settings.workspace }).catch(() => {});
    if (!st.settings.providers.length) setTimeout(() => openProviderForm(null, true), 350);
  } catch (e) {
    document.body.innerHTML = '<div class="nonative">Gagal start: ' + U.esc(e.message) + '</div>';
  }
}
boot();
})(window);
