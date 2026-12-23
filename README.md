# Kedai KotaKu

Website katalog dan pemesanan untuk Kedai KotaKu, Wonosobo. Pengunjung dapat melihat menu makanan dan minuman, memilih varian serta opsi pesanan, mengelola keranjang, lalu mengirim pesanan melalui WhatsApp.

## Tahap Pengerjaan

- [x] Tahap 1 — Pemesanan manual, API Worker + D1, dashboard admin, dan fallback WhatsApp (implementasi dan uji lokal; konfigurasi akun/QRIS staging belum dilakukan)
- [x] Tahap 2 — Notifikasi Telegram dan peran admin/dapur/owner (implementasi dan uji lokal; bot/akun Cloudflare belum dikonfigurasi)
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
- Cloudflare Access untuk melindungi dashboard/API admin

## Menjalankan Proyek

Prasyarat: Node.js 20.19+ atau 22.12+, akun Cloudflare untuk menguji Worker/D1.

```bash
npm install
npm run dev
```

Vite akan menampilkan URL lokal aplikasi di terminal, biasanya `http://localhost:5173`.

## Pemesanan dan mode lokal

Dalam produksi, Worker menyimpan pesanan manual ke D1. Harga dan jumlah dihitung ulang di server dari katalog D1; data katalog lokal hanya dipakai untuk menampilkan menu dan menyusun pesan WhatsApp darurat. Jika API gagal, form menawarkan WhatsApp dan menyebut total sebagai perkiraan untuk dikonfirmasi kasir. Pesanan darurat tersebut tidak tercatat dan tidak membuat QRIS.

Stok menu saat ini adalah penanda tersedia/habis, bukan hitungan unit. Kasir mengonfirmasi pembayaran manual setelah memeriksa bukti melalui WhatsApp.

### Menyiapkan Cloudflare untuk pengembangan

1. Salin `.dev.vars.example` menjadi `.dev.vars`, isi konfigurasi lokal yang diperlukan, lalu jangan commit `.dev.vars`.
2. Buat database D1 dengan nama `kedai-kotaku`; masukkan ID database ke `wrangler.jsonc`.
3. Terapkan migration lokal dengan `npm run db:migrate:local`, lalu jalankan `npm run build` dan `npm run dev:worker`.
4. Untuk akun Cloudflare, buat aplikasi Cloudflare Access dengan email allowlist untuk `/admin*` dan `/api/admin*`. Isi `ACCESS_TEAM_DOMAIN`, `ACCESS_AUD`, dan `ADMIN_EMAILS` sebagai Worker vars. API memverifikasi JWT Access di server.
5. Atur secret `ORDER_RATE_LIMIT_SECRET` sebagai Worker secret (dan sebagai nilai lokal di `.dev.vars`). Atur URL gambar QRIS milik kedai dari Pengaturan admin. URL boleh dikosongkan sampai QRIS siap.
6. Untuk notifikasi Telegram, buat bot melalui BotFather. Simpan `TELEGRAM_BOT_TOKEN` dan `TELEGRAM_WEBHOOK_SECRET` sebagai Worker secrets (atau di `.dev.vars` lokal). Secret webhook harus berupa 1–256 karakter dari huruf, angka, `_`, atau `-`.
7. Terapkan seluruh D1 migration, buka `/admin` melalui Cloudflare Access, lalu kirim `/start` ke bot secara privat atau di grup untuk melihat Chat ID. Masukkan Chat ID ke peran admin, dapur, dan owner; satu chat dapat memiliki lebih dari satu peran. Klik **Pasang / perbarui webhook** dari URL HTTPS.
8. Owner menerima ringkasan harian pukul 00.00 WIB melalui Cron Trigger. Admin menerima pesanan baru dan pembaruan status. Dapur hanya menerima order yang lunas (tanpa nama, nomor telepon, atau alamat pelanggan) dan dapat menandai selesai dari tombol Telegram. Hanya Chat ID peran yang tersimpan di D1 yang dapat menggunakan tombol; pada grup, semua anggotanya memiliki izin role tersebut.
9. Untuk deployment staging, isi binding database dan Access vars yang benar. Deployment ke domain produksi tidak dilakukan oleh workflow lokal ini.

Contoh perintah untuk membuat database dan mengisi secret (perintah remote hanya dijalankan oleh pemilik akun):

```bash
npx wrangler d1 create kedai-kotaku
npx wrangler secret put ORDER_RATE_LIMIT_SECRET
npx wrangler secret put TELEGRAM_BOT_TOKEN
npx wrangler secret put TELEGRAM_WEBHOOK_SECRET
```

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
