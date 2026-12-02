# Kiln

Agen coding yang hidup di terminal. Kiln membaca kode, menjalankan perintah, mengedit file, dan memverifikasi hasilnya sendiri sampai tugasnya selesai. Tanpa dependency runtime: satu file JavaScript, UI terminal dibuat dari nol.

## Instalasi

Butuh Node.js 20 atau lebih baru.

Cara paling aman (dari source, tanpa npm registry):

```bash
git clone https://github.com/ZeroXinvictus/kiln.git
cd kiln
./install.sh
```

`install.sh` membangun Kiln dan membuat perintah `kiln` global. Lalu:

```bash
cd proyek-kamu
kiln
```

Alternatif lewat npm (langsung dari git, tanpa build tools):

```bash
npm install -g github:ZeroXinvictus/kiln
kiln
```

> Catatan: nama npm `kiln-ai` / `kilnagent` / dkk sedang dirampas pihak lain (bait package `0.0.0-stage`). Jangan `npm i -g kiln-ai-cli` atau sejenisnya. Pakai instalasi git di atas — selalu ke sumber resmi.

## Pemakaian

```bash
cd proyek-kamu
kiln
```

Saat pertama kali jalan, Kiln membuka wizard singkat: pilih provider, tempel API key, pilih model. Koneksi dites langsung, lalu konfigurasi disimpan di `~/.kiln/config.json` dengan izin hanya untuk pemilik. Kalau variabel lingkungan seperti `ANTHROPIC_API_KEY` sudah ada, wizard memakainya.

```bash
kiln "perbaiki test yang gagal"        sesi interaktif dengan tugas pertama
kiln run "jelaskan folder src"         sekali jalan, cetak jawaban, keluar
cat error.log | kiln run "cari akar masalahnya"
kiln run --json "ringkas repo ini"     keluaran JSON untuk skrip
kiln -c                                lanjutkan sesi terakhir di folder ini
kiln -r <id>                           lanjutkan sesi tertentu
kiln sessions                          daftar sesi tersimpan
kiln sessions delete <id> hapus satu sesi tersimpan
kiln sessions clear hapus semua sesi tersimpan
kiln provider key list lihat provider mana yang menyimpan key
kiln provider key clear <provider> hapus key yang tersimpan
kiln jobs daftar log job latar belakang
kiln docs buka panduan lokal
kiln setup                             ganti provider, key, atau model
```

## Di dalam sesi

| Input | Fungsi |
| --- | --- |
| `enter` | kirim |
| `\` lalu `enter`, `alt+enter`, `ctrl+j` | baris baru |
| `shift+tab` | ganti mode izin |
| `esc` | hentikan agen yang sedang bekerja, atau kosongkan input |
| `@path/file` | sisipkan isi file atau daftar folder ke pesan |
| `!perintah` | jalankan perintah shell sendiri, hasilnya ikut jadi konteks |
| `/` | menu perintah |
| `ctrl+c` dua kali | keluar |

Perintah slash: `/help` `/clear` `/model` `/provider` `/mode` `/compact` `/sessions` `/cost` `/tools` `/mcp` `/init` `/undo` `/diff` `/export` `/config` `/exit`.

## Mode izin

| Mode | Perilaku |
| --- | --- |
| `ask` | setiap edit file dan perintah shell diminta persetujuan. Perintah baca-saja seperti `ls`, `git status`, `grep` langsung jalan. |
| `edit` | edit file di dalam proyek otomatis, perintah shell tetap tanya |
| `plan` | hanya baca. Agen menyusun rencana tanpa mengubah apa pun |
| `auto` | semua otomatis. Sama dengan `--yolo` |

Di prompt izin, `a` (always) mengingat aturan untuk sesi itu. Aturan permanen ditulis di config:

```json
{
  "permissions": {
    "allow": ["bash:npm test*", "bash:git commit*", "edit:/home/aku/proyek/*"],
    "deny": ["bash:rm -rf*"]
  }
}
```

Aturan deny selalu menang, termasuk di mode `auto`. Mode non-interaktif (`kiln run`) menolak aksi yang butuh persetujuan kecuali ada `--yolo` atau aturan allow.

## Yang bisa dilakukan agen

- Tool: `read`, `edit` (dengan pencocokan toleran terhadap indentasi), `write`, `bash` (direktori kerja bertahan antar perintah), `job` (proses latar belakang seperti dev server), `grep` (ripgrep bila ada), `glob`, `ls`, `webfetch`, `websearch` (Bing dan Google), `ocr` (teks dari gambar/screenshot), `todo`, `ask`, `task`.
- Pemanggilan tool yang saling bebas berjalan paralel.
- `task` menjalankan sub-agen dengan konteks sendiri. Sub-agen `explore` bersifat baca-saja dan beberapa bisa jalan bersamaan.
- Konteks dikompresi otomatis saat mendekati 80 persen jendela model, atau manual lewat `/compact`.
- `/undo` mengembalikan semua file yang diubah pada giliran terakhir; `/undo N` mengembalikan N giliran.
- Sesi tersimpan otomatis dan bisa dilanjutkan.
- Instruksi proyek dibaca dari `KILN.md`, `AGENTS.md`, atau `CLAUDE.md` di folder kerja dan folder induknya, ditambah `~/.kiln/KILN.md` untuk preferensi global. `/init` meminta agen menulis `KILN.md` untuk proyekmu.

## Provider

Anthropic (API asli), OpenAI, OpenRouter, Google Gemini, DeepSeek, Groq, Ollama (lokal), dan endpoint kustom apa pun yang kompatibel dengan OpenAI. Ganti kapan saja dengan `/provider` dan `/model`, atau per jalan dengan `--provider` dan `--model`.

Variabel lingkungan: `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `OPENROUTER_API_KEY`, `GEMINI_API_KEY`, `DEEPSEEK_API_KEY`, `GROQ_API_KEY`, serta `KILN_BASE_URL` dan `KILN_MODEL` untuk menimpa endpoint dan model.

## MCP

```bash
kiln mcp add files npx -y @modelcontextprotocol/server-filesystem /path
kiln mcp add remote --url https://example.com/mcp
kiln mcp list
kiln mcp remove files
```

Server stdio dan HTTP didukung. Tool-nya muncul sebagai `mcp__<server>__<tool>` dan selalu meminta persetujuan di mode `ask`. Server MCP hanya dibaca dari config pengguna, tidak pernah dari folder proyek.

## Tool web dan OCR

Kiln membawa tool `websearch` (mesin Bing/Google) dan `ocr` (mengambil teks dari gambar atau screenshot) yang berjalan lewat endpoint `apixzz.my-website.eu.cc`. Keduanya tidak butuh key. Untuk mengganti host, ubah konstanta `APILX_BASE` di `src/tools/apilx.ts`.

## Struktur kode

```
src/
  cli.ts            entry dan argumen
  app.ts            REPL, sesi, giliran agen
  commands.ts       perintah slash
  core/             loop agen, izin, sesi, kompaksi, MCP, shell, setup
  providers/        Anthropic dan OpenAI-compatible, streaming SSE, retry
  tools/            semua tool
  ui/               tema, editor input, markdown streaming, diff, spinner
```

Pengembangan: `npm run dev` (watch), `npm run typecheck`.
