# Kedai KotaKu

Website katalog dan pemesanan untuk Kedai KotaKu, Wonosobo. Pengunjung dapat melihat menu makanan dan minuman, memilih varian serta opsi pesanan, mengelola keranjang, lalu mengirim pesanan melalui WhatsApp.

## Tahap Pengerjaan

- [x] Tahap 1 — Pemesanan manual, API Worker + D1, dashboard admin, dan fallback WhatsApp (implementasi dan uji lokal; konfigurasi akun/QRIS staging belum dilakukan)
- [x] Tahap 2 — Notifikasi Telegram admin-only (implementasi dan uji lokal; bot/akun Cloudflare belum dikonfigurasi)
- [ ] Tahap 3 — Integrasi Duitku di sandbox
- [ ] Tahap 4 — Toggle pembayaran otomatis dan uji alur end-to-end
- [ ] Tahap 5 — Laporan dan ekspor PDF/XLSX

## Fitur

- Katalog menu makanan dan minuman berdasarkan kategori
- Pilihan varian, saus, tingkat penyajian, dan topping
- Keranjang pesanan dengan jumlah item dan catatan per item
- Pemesanan QRIS manual yang tercatat dengan status
- Dashboard admin untuk order, menu, ketersediaan, dan buka/tutup pesanan
- Fallback WhatsApp jika API/database tidak tersedia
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

Dalam produksi, Worker menyimpan pesanan manual ke D1. Harga dan jumlah dihitung ulang di server dari katalog D1; data katalog lokal hanya dipakai untuk menampilkan menu dan menyusun pesan WhatsApp darurat. Jika API gagal, form menawarkan WhatsApp, menampilkan QRIS manual, dan menyebut total sebagai perkiraan untuk dikonfirmasi kasir. Pesanan darurat tersebut tidak tercatat di sistem.

Stok menu saat ini adalah penanda tersedia/habis, bukan hitungan unit. Kasir mengonfirmasi pembayaran manual setelah memeriksa bukti melalui WhatsApp.

### Mengganti gambar QRIS manual

Ada dua cara untuk mengganti QRIS yang tampil setelah pesanan atau pada fallback WhatsApp:

1. **Melalui dashboard admin**
   - Buka `/admin`.
   - Masuk ke tab **Pengaturan**.
   - Isi field **URL gambar QRIS statis** dengan URL gambar HTTPS yang resmi, atau dengan path aset lokal seperti `/qris-manual.jpeg`.
   - Klik **Simpan pengaturan**.

2. **Mengganti aset langsung di proyek**
   - Simpan gambar QRIS sebagai file publik, misalnya `public/qris-manual.jpeg`.
   - Pastikan URL di Pengaturan admin adalah `/qris-manual.jpeg`.
   - Jalankan `npm run build` agar aset ikut masuk ke folder `dist`.

Gambar harus berupa QRIS milik kedai yang resmi dan dapat dipindai. Jangan gunakan contoh gambar jika belum mengganti dengan QRIS yang sudah aktif. URL dapat berupa HTTPS (direkomendasikan) atau path lokal yang dimulai dengan `/`.

### Toggle QRIS dan fee Rp500

Di `/admin` > tab **Pengaturan**, pilih salah satu metode pembayaran:

- **QRIS manual:** menampilkan QRIS statis dan meminta pembeli mengirim bukti pembayaran melalui WhatsApp.
- **QRIS otomatis:** disimpan sebagai pengaturan, tetapi pembayaran belum diproses sampai provider QRIS dinamis dikonfigurasi. Mengaktifkannya sebelum integrasi provider akan menolak pembuatan pesanan baru.

Setiap pesanan menambahkan **biaya layanan Rp500** ke total. Fee dihitung server-side, disimpan pada kolom `platform_fee`, dan dihitung sebagai pendapatan platform hanya ketika status pesanan berubah menjadi **LUNAS** atau **SELESAI**. Dashboard admin menampilkan:

- jumlah pesanan;
- penjualan terbayar hari ini;
- akumulasi fee platform hari ini.

Ringkasan admin berasal dari data D1 lokal, bukan Google, sehingga tidak membebani kuota Google atau membutuhkan akun Google tambahan. Jika nantinya ingin menyinkronkan rekap ke Google Sheets, tambahkan sinkronisasi hanya untuk ringkasan harian agar volume penulisan tetap rendah.

### Login dashboard admin tanpa Cloudflare Access

Dashboard menggunakan login aplikasi sendiri, jadi tidak perlu mengaktifkan Cloudflare Zero Trust atau menambahkan kartu untuk Access.

1. Di dashboard Cloudflare, buka **Workers & Pages** → Worker **kedai-kotaku** → **Settings** → **Variables and Secrets**.
2. Tambahkan ketiga nilai berikut sebagai **secrets**:
   - `ADMIN_USERNAME`: nama pengguna admin;
   - `ADMIN_PASSWORD`: kata sandi panjang (minimal 16 karakter);
   - `ADMIN_SESSION_SECRET`: secret acak minimal 32 karakter, berbeda dari kata sandi.
3. Simpan perubahan dan deploy ulang Worker.
4. Buka `https://domain-website-anda/admin`, lalu masuk menggunakan username dan password tadi.

Cookie login ditandatangani, `HttpOnly`, `SameSite=Strict`, dan berakhir otomatis setelah 12 jam. Endpoint login membatasi percobaan berdasarkan alamat IP. Jangan simpan kredensial di source code, commit, atau variabel frontend.

Untuk pengembangan lokal, salin `.dev.vars.example` menjadi `.dev.vars`, isi tiga nilai login lokal yang berbeda, lalu jalankan `npm run dev:worker`. File `.dev.vars` tidak boleh di-commit.

### Menyiapkan Cloudflare untuk pengembangan

1. Salin `.dev.vars.example` menjadi `.dev.vars`, isi konfigurasi lokal yang diperlukan, lalu jangan commit `.dev.vars`.
2. Buat database D1 dengan nama `kedai-kotaku`; masukkan ID database ke `wrangler.jsonc`.
3. Terapkan migration lokal dengan `npm run db:migrate:local`, lalu jalankan `npm run build` dan `npm run dev:worker`.
4. Untuk login lokal, isi `ADMIN_USERNAME`, `ADMIN_PASSWORD`, dan `ADMIN_SESSION_SECRET` di `.dev.vars`. Di produksi, tambahkan ketiganya sebagai Worker secrets. API memvalidasi sesi admin di server.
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

Setelah deployment pertama, terapkan migration ke D1 produksi dengan `npm run db:migrate:remote` sebelum menggunakan login admin.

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
