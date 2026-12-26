# Kedai KotaKu

Website katalog dan pemesanan untuk Kedai KotaKu, Wonosobo. Pengunjung dapat melihat menu makanan dan minuman, memilih varian serta opsi pesanan, mengelola keranjang, lalu membayar melalui Midtrans Snap.

## Tahap Pengerjaan

- [x] Tahap 1 — API Worker + D1 dan dashboard admin (implementasi dan uji lokal)
- [x] Tahap 2 — Notifikasi Telegram admin-only (implementasi dan uji lokal; bot/akun Cloudflare belum dikonfigurasi)
- [ ] Tahap 3 — Integrasi Midtrans Snap di sandbox
- [ ] Tahap 4 — Toggle pembayaran otomatis dan uji alur end-to-end
- [ ] Tahap 5 — Laporan dan ekspor PDF/XLSX

## Fitur

- Katalog menu makanan dan minuman berdasarkan kategori
- Pilihan varian, saus, tingkat penyajian, dan topping
- Keranjang pesanan dengan jumlah item dan catatan per item
- Pemesanan melalui Midtrans Snap dengan pembaruan status via webhook dan verifikasi server-side
- Dashboard admin untuk order, menu, ketersediaan, dan buka/tutup pesanan
- Checkout menampilkan metode pembayaran yang aktif pada akun Midtrans
- Informasi lokasi, jam buka, dan peta kedai
- Tampilan responsif untuk perangkat seluler dan desktop

## Teknologi

- React 19
- Vite 8
- Tailwind CSS 4
- React Icons
- Cloudflare Workers dan D1 untuk API pemesanan (Tahap 1)
- Login admin dengan cookie sesi bertanda tangan dan pembatasan percobaan

## Menjalankan Proyek

Prasyarat: Node.js 20.19+ atau 22.12+, akun Cloudflare untuk menguji Worker/D1.

```bash
npm install
npm run dev
```

Vite akan menampilkan URL lokal aplikasi di terminal, biasanya `http://localhost:5173`.

## Pemesanan dan mode lokal

Dalam produksi, Worker menyimpan pesanan ke D1 dan menghitung ulang harga serta jumlah dari katalog D1. Checkout menyediakan Midtrans Snap dengan daftar metode yang aktif pada akun, atau pembayaran tunai di tempat. Pembayaran tunai perlu ditandai lunas oleh admin melalui tombol Telegram setelah uang diterima. Jika API atau Midtrans gagal, pesanan tidak dibuat dan pelanggan mendapat pesan error untuk mencoba lagi.

Stok menu saat ini adalah penanda tersedia/habis, bukan hitungan unit. Status pembayaran diperbarui melalui webhook Midtrans; setelah callback sukses dari Snap, Worker juga memeriksa status transaksi langsung ke API Midtrans sebelum menandai pesanan lunas.

### Midtrans Snap dan biaya layanan Rp1.000

Di `/admin` > tab **Pengaturan**, pilih **Midtrans Snap** untuk mengaktifkan pembayaran online. Snap menampilkan metode yang tersedia dan aktif pada akun Midtrans, termasuk QRIS jika diaktifkan. Pelanggan juga dapat memilih pembayaran tunai di tempat, yang harus ditandai lunas oleh admin di Telegram setelah uang diterima. QRIS manual tidak tersedia di checkout. Untuk Sandbox/Production, Worker memerlukan Client Key dan Server Key dari environment Midtrans yang sama; Server Key hanya disimpan sebagai secret. Midtrans juga harus dapat mengakses endpoint webhook publik HTTPS. Jika callback pembayaran sukses diterima browser, Worker memverifikasi status transaksi ke API Midtrans menggunakan Server Key sebelum memperbarui order dan mengirim notifikasi Telegram.

Pesanan baru menambahkan **biaya layanan Rp1.000** ke total. Biaya dihitung server-side, disimpan pada kolom `platform_fee`, dan dihitung sebagai pendapatan platform hanya ketika status pesanan berubah menjadi **LUNAS** atau **SELESAI**. Nilai pada pesanan lama tidak diubah. Dashboard admin menampilkan:

- jumlah pesanan;
- penjualan terbayar hari ini;
- akumulasi fee platform hari ini.

Ringkasan admin berasal dari data D1 lokal, bukan Google, sehingga tidak membebani kuota Google atau membutuhkan akun Google tambahan. Jika nantinya ingin menyinkronkan rekap ke Google Sheets, tambahkan sinkronisasi hanya untuk ringkasan harian agar volume penulisan tetap rendah.

### Login dashboard admin tanpa Cloudflare Access

Dashboard memakai autentikasi aplikasi di Worker, bukan Cloudflare Access. Akun Developer, Owner, dan Operasional disimpan di D1 dengan hash password PBKDF2; tidak ada password plaintext di database. Developer memiliki akses penuh dan menyiapkan akun Owner. Owner melihat ringkasan omzet dan fee serta mengelola pengaturan. Akun Operasional bersama dapat melihat detail pesanan dan mengubah status, tetapi tidak dapat melihat ringkasan omzet, fee per pesanan, menu, atau pengaturan.

1. Di dashboard Cloudflare, buka **Workers & Pages** → Worker **kedai-kotaku** → **Settings** → **Variables and Secrets**.
2. Untuk Developer pertama, tambahkan `ADMIN_USERNAME` dan `ADMIN_PASSWORD` sebagai **secrets**. Username tidak boleh kosong atau `operasional`; password harus 16–200 karakter.
3. Tambahkan `ADMIN_SESSION_SECRET` sebagai **secret** acak minimal 32 karakter dan berbeda dari password Developer. Nilai ini tetap diperlukan untuk menandatangani cookie sesi.
4. Pastikan binding D1 bernama `DB` tersedia dan buat backup database sebelum migrasi.
5. Deploy Worker versi baru, lalu jalankan `npm run db:migrate:remote`. Migration `0012` mengubah akun Owner lama menjadi Developer dengan username dan password yang sama; akun Operasional tetap dipertahankan.
6. Login kembali memakai kredensial admin lama sebagai Developer. Pada database baru, login bootstrap membuat Developer pertama.
7. Developer membuat username dan password Owner di tab **Pengaturan**. Owner kemudian dapat mengganti passwordnya dan membuat/mengganti password akun Operasional bersama. Username Operasional adalah `operasional`.
8. Setelah Developer berhasil dibuat, hapus secret bootstrap `ADMIN_USERNAME` dan `ADMIN_PASSWORD` dari Worker. Akun yang tersimpan di D1 tetap digunakan. Jangan hapus `ADMIN_SESSION_SECRET`.

Tombol **Omzet Owner** pada sesi Operasional mengakhiri sesi bersama dan meminta login Owner secara terpisah. API juga memeriksa role di server; menyembunyikan tombol saja tidak menjadi pembatas akses. Semua pegawai yang memakai akun bersama tercatat sebagai `operasional`, bukan nama orangnya; ganti password bersama jika pegawai tidak lagi berwenang. Cookie login `HttpOnly`, `SameSite=Strict`, ditandatangani, dan berakhir otomatis setelah 12 jam. Mengganti password mencabut sesi lama. Jangan simpan kredensial di source code, commit, atau variabel frontend.

Jika database D1 di-reset sebelum Developer pertama dibuat, bootstrap harus disiapkan kembali melalui Worker secrets. Setelah bootstrap, kredensial yang dipakai untuk login tersimpan sebagai hash di D1.

Untuk pengembangan lokal, Worker membaca `.dev.vars` melalui Wrangler; `.env.local` hanya untuk Vite dan tidak mengatur environment Worker. Jalankan `npm run dev:worker` (bukan hanya `npm run dev`) agar API Worker aktif. Salin `.dev.vars.example` menjadi `.dev.vars`, lalu isi nilai bootstrap Developer dan secret:

- Bootstrap Developer pertama: `ADMIN_USERNAME`, `ADMIN_PASSWORD`; setelah akun tersimpan, keduanya boleh dihapus dari `.dev.vars`.
- Wajib terus tersedia: `ADMIN_SESSION_SECRET` (acak, minimal 32 karakter, berbeda dari password).
- Wajib untuk pembuatan pesanan: `ORDER_RATE_LIMIT_SECRET`.
- Untuk Midtrans Sandbox: `MIDTRANS_CLIENT_KEY`, `MIDTRANS_SERVER_KEY`, dan `MIDTRANS_IS_PRODUCTION=false`. Client Key berasal dari Sandbox > Settings > Access Keys; gunakan pasangan key Production dan `true` hanya saat benar-benar beralih ke Production.
- Hanya jika memakai Telegram: `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`.

Variabel `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, dan `VITE_RESTAURANT_SLUG` tidak digunakan oleh aplikasi saat ini. Variabel lama `ACCESS_TEAM_DOMAIN`, `ACCESS_AUD`, dan `ADMIN_EMAILS` juga tidak mengaktifkan login admin Worker. File `.env.local` dan `.dev.vars` tidak boleh di-commit; jangan menaruh password atau secret di variabel frontend berawalan `VITE_`.

### Menyiapkan Cloudflare untuk pengembangan

1. Salin `.dev.vars.example` menjadi `.dev.vars`, isi konfigurasi lokal yang diperlukan, lalu jangan commit `.dev.vars`.
2. Buat database D1 dengan nama `kedai-kotaku`; masukkan ID database ke `wrangler.jsonc`.
3. Terapkan migration lokal dengan `npm run db:migrate:local`, lalu jalankan `npm run build` dan `npm run dev:worker`.
4. Isi `ADMIN_USERNAME`, `ADMIN_PASSWORD`, dan `ADMIN_SESSION_SECRET` di `.dev.vars` sebelum login Developer pertama. Di produksi, tambahkan ketiganya sebagai Worker secrets; hapus dua secret bootstrap setelah akun Developer dibuat. API memvalidasi role sesi di server.
5. Atur secret `ORDER_RATE_LIMIT_SECRET` sebagai Worker secret (dan sebagai nilai lokal di `.dev.vars`). Atur URL gambar QRIS milik kedai dari Pengaturan admin. URL boleh dikosongkan sampai QRIS siap.
6. Untuk notifikasi Telegram, buat bot melalui BotFather. Simpan `TELEGRAM_BOT_TOKEN` dan `TELEGRAM_WEBHOOK_SECRET` sebagai Worker secrets (atau di `.dev.vars` lokal). Secret webhook harus berupa 1–256 karakter dari huruf, angka, `_`, atau `-`.
7. Terapkan seluruh D1 migration, buka `/admin`, lalu kirim `/start` ke bot secara privat atau di grup untuk melihat Chat ID. Masukkan Chat ID admin di dashboard, simpan, lalu klik **Pasang / perbarui webhook** dari URL HTTPS.
8. Hanya chat admin yang tersimpan menerima notifikasi pesanan dan perubahan status. Chat admin terdaftar juga dapat menggunakan tombol Telegram untuk menandai pembayaran manual lunas. Tidak ada pesan ke dapur atau owner.
9. Untuk deployment staging, isi binding database dan Worker secrets yang benar. Deployment ke domain produksi tidak dilakukan oleh workflow lokal ini.

Contoh perintah untuk membuat database dan mengisi secret (perintah remote hanya dijalankan oleh pemilik akun):

```bash
npx wrangler d1 create kedai-kotaku
npx wrangler secret put ADMIN_USERNAME
npx wrangler secret put ADMIN_PASSWORD
npx wrangler secret put ADMIN_SESSION_SECRET
npx wrangler secret put ORDER_RATE_LIMIT_SECRET
npx wrangler secret put TELEGRAM_BOT_TOKEN
npx wrangler secret put TELEGRAM_WEBHOOK_SECRET
```

Deploy Worker versi baru terlebih dahulu, lalu terapkan migration yang belum berjalan ke D1 produksi dengan `npm run db:migrate:remote`. Setelah itu, login dengan akun admin lama sebagai Developer, lalu buat akun Owner dari tab Pengaturan.

Free Tier memiliki kuota dan dapat menolak operasi saat batas tercapai. Pantau kuota, buat backup data di luar D1 secara berkala, dan jangan mengandalkan layanan gratis sebagai SLA.

## Perintah

```bash
# Menjalankan server pengembangan
npm run dev

# Menjalankan Worker dan aset produksi lokal (jalankan build dan migration lokal dahulu)
npm run build
npm run db:migrate:local
npm run dev:worker

# Membuat build produksi ke direktori dist
npm run build

# Menjalankan pemeriksaan ESLint
npm run lint

# Menjalankan tes
npm test

# Menjalankan build produksi secara lokal
npm run preview
```

## Mengubah Konten

- Informasi kedai serta nomor WhatsApp utama dan cadangan: `src/data/Setting.js`
- Data makanan: `src/data/makanan.js`
- Data minuman: `src/data/minuman.js`
- Gambar hero, logo, dan poster menu: `src/assets/kotaku/`

Nomor WhatsApp pada `Setting.js` harus menggunakan format internasional tanpa karakter `+`, misalnya `6281234567890`.

## Struktur Proyek

```text
src/
  assets/kotaku/       Gambar aplikasi
  components/          Komponen antarmuka
  data/                Data menu dan konfigurasi kedai
  pages/               Halaman aplikasi
  styles/              Gaya global Tailwind
  App.jsx              Status keranjang dan aplikasi utama
  main.jsx             Entry point React
worker/
  index.js             API Worker, autentikasi admin, dan akses D1
  domain.js            Validasi order dan kalkulasi harga di server
  telegram.js          Validasi update dan format notifikasi Telegram
cloudflare/migrations/ Skema database D1
```
