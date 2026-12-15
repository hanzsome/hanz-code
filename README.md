# HANZ CODE

Agent coding ala Claude Code / Antigravity, tapi jalan di Android. Lu kasih tugas lewat chat, agent nulis file,
jalanin perintah, baca error, dan benerin sampai kelar. Semua data lokal di HP; API key cuma dikirim ke provider yang lu pilih.

## Fitur
- Multi-provider: Anthropic Claude, OpenAI, Gemini, OpenRouter, DeepSeek, Groq, Ollama/LM Studio, atau endpoint OpenAI-compatible apa pun.
- Streaming, tampilan "rail" per langkah agent, pikiran model (Claude 5.x), prompt caching Anthropic, retry otomatis, auto-ringkas konteks.
- Tool: baca/tulis/edit file, list/glob/grep, bash (Termux atau shell Android), web fetch + search, todo, tanya user, kontrol perangkat, preview HTML.
- Izin 4 mode: Tanya, Auto-edit, Otonom, Rencana (hanya baca). Perintah berisiko (rm -rf, force-push, curl|sh, dll.) selalu minta konfirmasi kecuali lu pilih Tolak.
- Sesi tersimpan, file manager + editor, lampirkan gambar, undo perubahan file (/undo), HANZ.md (instruksi proyek), slash command (/help).
- Jalan di latar (foreground service) + notifikasi saat selesai.

## Build APK (paling gampang, dari HP)
1. Bikin repo GitHub baru, upload semua isi folder ini (atau `git push` dari Termux).
2. Buka tab **Actions** -> workflow **Build APK** jalan otomatis (atau klik *Run workflow*).
3. Selesai (±5-8 menit) -> tab **Releases** -> unduh `HanzCode.apk` -> install.

Build lokal: Android Studio (JDK 17) buka folder ini, atau `gradle assembleDebug` (Gradle 8.10+).
Keystore ada di `keystore/hanz.p12` supaya update APK nggak perlu uninstall. Untuk dipakai pribadi saja; kalau mau dipublikasi, ganti dengan keystore sendiri.

## Pertama kali dipakai
1. Buka app -> isi **Provider AI** (API key + model). Tombol *Ambil daftar model* dan *Tes koneksi* ada di form.
2. Pengaturan -> **Izin & akses** -> aktifkan *Akses semua file* (biar agent bisa nulis ke `/sdcard/HanzAgent`), notifikasi, dan abaikan hemat baterai.
3. Biar agent punya node/python/git/ffmpeg: di Termux jalankan
   ```
   pkg update -y && pkg install -y nodejs python git ffmpeg
   mkdir -p ~/.termux && echo "allow-external-apps=true" >> ~/.termux/termux.properties
   termux-setup-storage
   termux-reload-settings
   ```
   lalu tutup-buka Termux, kasih izin *Run commands in Termux* ke HANZ CODE, dan tekan **Tes Termux** di Pengaturan.

## Struktur
```
app/src/main/java/id/hanz/code/   Kotlin: MainActivity (WebView), Bridge (fs/shell/http/kv/device), TermuxRunner, AgentService, PreviewActivity
app/src/main/assets/              UI + otak agent (HTML/CSS/JS murni, tanpa library)
  js/util.js  jembatan Host + SSE      js/providers.js  Anthropic/OpenAI/Gemini
  js/tools.js tool + izin              js/agent.js      prompt, loop, kompaksi, sesi
  js/md.js    markdown aman            js/ui1.js, ui2.js tampilan
test/                             tes Node: node test/core.test.js && node test/ui.smoke.js && python3 test/static_check.py
.github/workflows/build-apk.yml   build APK otomatis
```

## Catatan
- Claude 5.x nggak menerima `temperature`/`top_p` custom; app otomatis melewatinya. Kalau server nolak parameter lain, app buang parameternya lalu coba lagi.
- Shell Android bawaan itu terbatas (tanpa node/python/git). Pakai Termux buat kerja beneran.
- `npm install` di /sdcard butuh `--no-bin-links`; git butuh `git config --global --add safe.directory '*'` (agent sudah tahu).
