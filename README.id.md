# BEV untuk Herdr

**IDE kecil di dalam [Herdr](https://herdr.dev): agent AI, editor, Source Control dan simulator HP, dalam satu
workspace gelap dengan satu aksen lime.**

[English](README.md)

![BEV](preview.png)

BEV adalah layout Herdr. Space Anda berjajar di timeline sidebar, dan tiap space menampilkan AI yang bekerja di
dalamnya sebagai pet pixel. Area kerja berisi terminal, editor, panel Source Control mirip VS Code, panel
FILES dengan menu klik kanan ala IDE, serta iOS Simulator atau Android emulator.

## Fitur

- **Timeline space:**
  - Tiap space menampilkan AI-nya sebagai pet: crab untuk Claude Code, robot untuk Codex, penguin untuk
    OpenCode, astronot untuk Antigravity, herald untuk Hermes, dan domba untuk yang lain. Pet mengetik saat
    agent bekerja, melambai saat butuh Anda, bersorak saat selesai, dan tidur saat idle.
  - Pill status ("● 1 typing", "● 1 needs you") dan titik timeline yang berdenyut saat agent bekerja.
  - Tab tiap space bercabang di bawahnya (├─ └─), dengan pet AI-nya atau ikon programnya (shell, npm, editor…) dan apa yang sedang dikerjakan tab itu
    ("typing", "needs you", "done"). Klik tab untuk pindah ke sana, klik dua kali untuk mengganti namanya,
    klik kanan untuk menunya. Tombol **+** di sebelah nama space membuka tab baru di space itu, dan **▾ / ▸**
    melipat tab-tabnya (small) atau menampilkannya (expand). Tidak ada tab bar terpisah.
- **Editor** (⌘⇧E):
  - Tab file, syntax highlighting (TypeScript, JavaScript, Dart, Swift, Kotlin, Python, Rust,
    Go, HTML/Svelte/Vue, CSS, JSON, YAML, Markdown, shell dan lainnya), ⌘S untuk simpan, dan peringatan kalau file berubah di disk.
  - **Preview Markdown:** file `.md` punya **Code / Split / Preview** di bar editor. Split menampilkan hasil
    render di samping kodenya dan ikut berubah saat Anda mengetik.
  - **Format** dengan Prettier milik project, atau `dart format` untuk Flutter, manual (⌥⇧F) atau tiap kali
    simpan.
- **Files:**
  - **Mode AI:** saat tab yang fokus menjalankan agent AI, FILES menampilkan file yang diubahnya, bukan pohon folder:
    terbaru di atas, kapan terakhir ditulis, dan tanda "editing" yang berkedip saat sedang ditulis. Klik untuk
    melihat diff-nya secara langsung. **Changed / All** kembali ke pohon folder. Di luar git, yang tampil adalah
    file yang ditulis 2 jam terakhir.
  - Klik file untuk membukanya di editor.
  - Klik kanan untuk New File, Rename, Move to Trash, Reveal in Finder, Open Terminal Here dan Copy Path.
  - **Cut**, **Copy** dan **Paste** dari menu yang sama (item yang di-cut tampil redup sampai di-paste; salinan di
    samping nama yang sudah ada jadi "nama copy.ext"), atau **seret** file/folder ke folder lain untuk memindahkannya.
  - Di project Flutter ada juga **Open iOS in Xcode** dan **Open Android in Android Studio**.
- **Source Control:**
  - Pindah atau buat branch, lihat perubahan staged dan unstaged, serta stage atau unstage per file.
  - Commit / Commit & Push / Amend.
  - **Publish Branch** untuk branch yang belum ada di remote: tombol utama berubah jadi Publish Branch saat
    tidak ada yang perlu di-commit, dan juga ada di menu ▾ dan bar judul (`push -u origin <branch>`).
  - Discard dengan konfirmasi (file baru masuk Trash).
  - Graph commit dengan pill branch, yang ukurannya bisa diubah.
- **Simulator** (⌘⇧S): pilih, nyalakan dan pakai iOS simulator atau Android emulator langsung di panel.
- **All sessions:** klik judul "Bem Workspaces" untuk membuka lagi session Claude Code, Codex atau Gemini dari
  project itu.
- **Judul sendiri:** klik kanan judul untuk mengganti namanya dan baris di bawahnya. Enter menyimpan, Esc batal.
- **Tampilan:** abu-abu gelap netral dengan satu aksen lime (warna lime dan status dari Twicklr), Menlo untuk kode dan Geist untuk
  antarmuka.

## Pasang

Minta agent di Herdr:

> Read ~/.config/herdr-app/AGENTS.md, then add this layout: https://github.com/BEM28/herdr-bev

Atau manual:

```sh
git clone https://github.com/BEM28/herdr-bev
cd herdr-bev
cp layouts/bev.json layouts/bev.svg ~/.config/herdr-app/layouts/
cp themes/bev.json ~/.config/herdr-app/themes/
cp -R mods/* ~/.config/herdr-app/mods/
herdr-app do layout.switch --name bev
```

Lalu gabungkan [`keys.json`](keys.json) ke `~/.config/herdr-app/keys.json`, tanpa menimpa shortcut yang sudah
Anda pakai. Jika folder mod dengan nama yang sama sudah ada, jangan ditimpa.

Untuk kembali ke layout lain, tekan ⌘⇧L atau pilih di Settings › Look.

## Contoh

### Edit project Flutter dan jalankan di simulator

1. Buka terminal di project Anda (misalnya `~/code/my_app`), lalu tekan **⌘⇧E**. Editor terbuka dengan FILES di
   sebelahnya.
2. Klik `lib/main.dart` di FILES. Ubah sesuatu, tekan **⌥⇧F** untuk menjalankan `dart format`, lalu **⌘S**.
3. Tekan **⌘⇧S** dan pilih **iPhone** di daftar perangkat (akan menyala sendiri kalau mati). Lalu di terminal:

   ```sh
   flutter run
   ```

   Aplikasinya tampil di panel. Tap, geser dan ketik dengan mouse dan keyboard.
4. Butuh Xcode untuk signing? Klik kanan file mana saja di FILES, lalu pilih **Open iOS in Xcode**.

### Format TypeScript tiap kali simpan

Buka file `.ts` di editor, lalu klik `format on save: off` di baris status bawah. Setelah itu, setiap **⌘S**
menjalankan Prettier milik project dengan `.prettierrc` project lebih dulu. Itu salinan di `node_modules/.bin`,
atau `npx prettier@3` kalau project tidak punya.

### Mulai branch fitur

1. Klik **SOURCE CONTROL** di bar atas, lalu nama branch di sebelah judulnya (⎇ main ▾).
2. Ketik `feature/login`, pilih **Create new branch "feature/login"**, lalu tekan **Enter**.
3. Untuk mengambil branch teman, pilih di bagian **REMOTE BRANCHES**. BEV membuat branch lokal yang mengikuti
   branch itu.

Kalau ada perubahan yang belum di-commit dan akan tertimpa, git menolak dan panel menampilkan alasannya. Tidak
ada yang hilang.

### Commit dan push

1. Di **SOURCE CONTROL**, arahkan kursor ke file di CHANGES lalu klik **+** untuk stage, atau klik **+** di judul
   CHANGES untuk stage semuanya.
2. Ketik pesan lalu tekan **Enter** untuk commit, atau buka menu **▾** untuk **Commit & Push**. Branch baru
   otomatis mendapat upstream (`push -u origin HEAD`).

### Buang percobaan dengan aman

Arahkan kursor ke file di CHANGES lalu klik **↺**, atau pakai **Discard All Changes** di judulnya. BEV selalu
bertanya dulu. File yang diubah kembali ke versi terakhir yang di-stage atau di-commit, perubahan yang sudah
di-stage tetap aman, dan file baru dipindah ke Trash macOS, tidak dihapus permanen.

### Pantau apa yang dikerjakan agent

Jalankan Claude Code di satu space dan Codex di space lain. Sidebar menampilkan crab dan robot. Saat salah
satunya berhenti untuk bertanya, titik timeline-nya jadi amber, pet-nya melambai dan muncul "● 1 needs you".
Klik space itu untuk langsung ke sana.

## Shortcut

| Shortcut | Di mana | Fungsi |
|---|---|---|
| ⌘⇧E | BEV | Buka editor untuk folder terminal yang aktif |
| ⌘⇧S | BEV | Buka/tutup panel simulator |
| ⌘S | Editor | Simpan (format dulu kalau "format on save" menyala) |
| ⌥⇧F | Editor | Format file |
| ⌘W | Editor | Tutup file (bertanya dulu kalau belum disimpan) |

## Kebutuhan

- macOS dan Herdr 0.1.21 atau lebih baru.
- `git`.
- Untuk format: Node (Prettier) dan/atau Flutter (`dart format`).
- Untuk simulator: Xcode untuk iOS dan/atau Android SDK dengan image emulator yang sesuai chip Mac Anda.
- Untuk All sessions: Python 3.

## Yang dijalankan

- **Program:**
  - `git` (Source Control)
  - `npx prettier@3` dan `dart format` (format)
  - `open` dan `pbcopy` (menu FILES)
  - `xcrun simctl` dan `adb` (simulator)
  - `python3` (daftar session)
- **Jaringan:**
  - `npx prettier@3` diunduh dari npm saat pertama kali format di project tanpa Prettier sendiri.
  - Panel simulator mengunduh `serve-sim` dari npm saat pertama kali menampilkan iOS simulator.
- **Telemetry:** tidak ada. BEV tidak mengirim apa pun ke mana pun dan tidak mengecek update.

## Cara dibuat

[RECIPE.md](RECIPE.md) menjelaskan setiap bagian (ukuran, warna, mod dan perilaku), supaya agent bisa membangun
ulang BEV dari nol.

## Kredit

BEV dibangun di atas [Pixel HQ](https://github.com/bnhan2710/pixel-hq) (MIT), [Herdr Sim](https://github.com/wobsoriano/herdr-sim)
(MIT) dan mod bawaan Herdr (Apache-2.0). Tampilannya mengikuti design system Twicklr. Lihat [NOTICE.md](NOTICE.md).

## Lisensi

MIT, lihat [LICENSE](LICENSE). Bagian dari project lain tetap memakai lisensinya masing-masing, tercantum di
[NOTICE.md](NOTICE.md).
