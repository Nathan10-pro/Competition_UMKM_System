# KaryaLoka Monorepo

Platform UMKM Lokal — Marketplace + Tools Operasional Merchant + Laporan Dampak.

## Fitur Utama

- **Marketplace** — Etalase produk UMKM lokal, keranjang, checkout
- **Hub UMKM** — Katalog & stok, Kasir Mini (POS tunai/QRIS simulasi), Kalkulator HPP
- **Laporan Dampak** — Ringkasan transaksi & dampak ekonomi lokal
- **Kolaborasi Rantai Pasok** (P1) — Kolaborasi antar UMKM
- **Admin** — Pengelolaan akun, moderasi, verifikasi toko, dan pembayaran transfer

## Stack

| Layer | Teknologi |
|-------|-----------|
| API | Node.js + Express (ESM) + Zod + Firebase Admin |
| Data | Firestore (opsional untuk development) + fallback in-memory |
| Web | HTML + CSS (Design Tokens) + Vanilla JS (ES Modules) |
| Auth | Firebase Authentication (email/password, reset password, refresh & pencabutan sesi) |

## Setup Lokal

### 1. Install

```bash
npm install
```

### 2. Firebase Authentication

1. Buat/pilih project Firebase, aktifkan **Authentication → Email/Password**, dan daftarkan domain web Anda di **Authorized domains**.
2. Salin konfigurasi Web app dari Firebase Console ke `apps/web/js/lib/firebase-config.js`.
3. Buat service account untuk backend. Simpan nilainya hanya di `apps/api/.env` (jangan commit file ini):

```bash
cp apps/api/.env.example apps/api/.env
```

```env
PORT=4000
CORS_ORIGIN=http://localhost:5173
FIREBASE_PROJECT_ID=project-id-yang-sama-dengan-konfigurasi-web
FIREBASE_CLIENT_EMAIL=...
FIREBASE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n"
```

Firebase Auth mengelola hashing password dan refresh token. Password baru minimal 10 karakter dengan huruf besar, huruf kecil, dan angka; atur juga **Password policy** di Firebase Console. Reset password memakai email action Firebase, dan pembuatan akun baru tidak memerlukan verifikasi email untuk langsung masuk.

API menerima Firebase ID token dan memeriksa pencabutan token. Profil/role disimpan di `users` pada Firestore; role `buyer` dan `merchant` dapat dipilih saat daftar. Backend memakai role dari profil Firestore untuk otorisasi—role di `localStorage` hanya untuk tampilan dan tidak memberi akses API.

#### Membuat akun admin

Pendaftaran publik hanya menyediakan role `buyer` dan `merchant` (ditampilkan sebagai Pembeli dan Penjual). Admin tidak bisa dipilih saat mendaftar; promosikan akun tepercaya secara manual:

1. Buat akun melalui halaman Daftar sebagai pembeli, lalu pastikan identitasnya di **Firebase Console → Authentication → Users**.
2. Salin UID akun tersebut, lalu di **Firestore Database** buat dokumen `users/{UID}` dengan field:

```text
id: "{UID}"                 (string)
name: "Nama Admin"          (string)
email: "admin@contoh.id"    (string, huruf kecil)
role: "admin"               (string)
status: "active"            (string)
```

Ubah role di dokumen profil `users/{UID}` menjadi `admin` secara manual hanya untuk akun tepercaya. Jangan menyimpan password di Firestore atau memberi fitur perubahan role di aplikasi. Pastikan project Firebase sama dengan konfigurasi Web dan API. Akun admin kemudian masuk melalui halaman login biasa; semua endpoint admin tetap memeriksa role dari Firestore.

Jika masih ada profil lama dengan role `curator`, ubah role profil tepercaya tersebut menjadi `admin` secara manual setelah memverifikasi pemilik akun.

`npm run seed` hanya mengisi data contoh Firestore, bukan membuat akun Firebase Authentication yang bisa dipakai untuk login. Buat akun Auth secara terpisah dan gunakan UID yang sama pada dokumen profil.

Keluar memanggil Firebase Admin untuk mencabut refresh token pengguna, sehingga sesi di perangkat lain juga perlu login ulang. Endpoint auth memiliki rate limit; Firebase Auth juga menerapkan pembatasan percobaan sign-in.

> Firebase Web API key adalah konfigurasi publik, bukan secret. Jangan masukkan service-account key ke aplikasi web atau repository. Untuk produksi, gunakan HTTPS, Firestore persisten, dan `CORS_ORIGIN` berisi origin frontend yang tepat (pisahkan beberapa origin dengan koma).
>
> Backend auth memerlukan ketiga kredensial Firebase Admin di atas. Tanpa kredensial, data API dapat memakai in-memory untuk development, tetapi endpoint auth tidak aktif. Jika API tidak berjalan di `localhost:4000`, sesuaikan `API_BASE` di `apps/web/js/lib/api.js`.

### Role dan moderasi

- Role akun tunggal adalah `admin`, `merchant` (label UI: Penjual), atau `buyer` (Pembeli).
- Penjual mengelola toko, produk, stok, kasir, pesanan masuk, rekening, dan kontak WhatsApp. Penjual tidak dapat checkout marketplace atau melihat katalog toko lain saat login.
- Pembeli dapat menjelajah, checkout, membayar, dan mengelola pesanan miliknya.
- Admin mengelola peringatan, suspend 7 hari, aktivasi kembali, dan verifikasi toko. Perubahan role dan penghapusan akun tetap manual.
- Akun tersuspend masih dapat login dan melihat pesanan lama, tetapi tidak dapat memulai transaksi atau aktivitas penjual baru. Pesanan yang sudah berjalan tetap dapat diproses.

### Transfer marketplace

Checkout satu keranjang dipecah menjadi pesanan terpisah per penjual. Penjual mengatur rekening dan nomor WhatsApp di tab **Pembayaran** pada Hub UMKM; perubahan berlaku untuk pesanan baru. Pembeli transfer langsung, lalu mengirim bukti secara manual melalui chat WhatsApp. Penjual mencocokkan dana dan mengonfirmasi pesanan di dashboard. Stok fisik berkurang dan cashflow dicatat setelah konfirmasi; kedaluwarsa atau pembatalan pembeli melepaskan stok hold 24 jam.

Tidak ada gambar bukti yang diunggah atau disimpan oleh aplikasi. WhatsApp adalah kanal eksternal: pembeli harus melampirkan bukti sendiri dan penjual tetap wajib memeriksa dana masuk sebelum mengonfirmasi.

### Kasir Mini

Kasir Mini hanya bisa dipakai merchant yang sudah login dan membuat transaksi melalui `POST /api/orders/pos`. Tunai langsung dikonfirmasi; QRIS saat ini hanya simulasi dengan konfirmasi manual merchant, belum terhubung ke payment gateway.

Stok, Order berstatus `paid`/`completed`, dan cashflow kategori `penjualan_pos` ditulis dalam satu commit atomik. Jika stok berubah sebelum commit, transaksi ditolak agar produk tidak terjual dua kali. POS juga menghormati stok marketplace yang sedang di-hold.

### Deploy frontend dan API ke Cloudflare

Cloudflare Workers menyajikan file web statis dan menjalankan Express API dari Worker yang sama. Firebase Authentication dan Firestore tetap digunakan sebagai layanan Firebase.

1. Install dependency, login, dan deploy dari root repository:

```bash
npm install
npx wrangler login
npm run deploy:cloudflare
```

2. Deploy awal memberi URL `https://karyaloka.<akun>.workers.dev`. Tambahkan URL itu sebagai variable `CORS_ORIGIN` lewat Cloudflare Dashboard → **Workers & Pages → karyaloka → Settings → Variables and Secrets**.
3. Tambahkan kredensial Admin sebagai **Worker secrets** dan konfigurasi Web sebagai **Worker variables** lewat dashboard yang sama. Build `npm run build:cloudflare` menyiapkan file statis dan `wrangler.jsonc` menghubungkannya dengan Worker:

```text
FIREBASE_PROJECT_ID
FIREBASE_CLIENT_EMAIL
FIREBASE_PRIVATE_KEY
FIREBASE_WEB_API_KEY
FIREBASE_AUTH_DOMAIN
FIREBASE_WEB_APP_ID
```

Set `CORS_ORIGIN` sebagai variable biasa ke origin Worker yang tepat, misalnya `https://karyaloka.<akun>.workers.dev`. `FIREBASE_PRIVATE_KEY` dan `FIREBASE_CLIENT_EMAIL` adalah rahasia Admin: jangan masukkan ke file frontend, Git, atau chat. Firebase Web API key adalah konfigurasi publik.

4. Tambahkan host Worker (tanpa `https://`) ke Firebase Authentication → **Settings → Authorized domains**.
5. Redeploy lalu tes `/health` dan `/api/products`.

Worker memakai Node.js compatibility untuk Express dan Firebase Authentication Admin; akses Firestore menggunakan REST API karena runtime Workers tidak mendukung modul `node:http2` yang dibutuhkan gRPC Firestore. Jalankan `npm run build:cloudflare`, `npm run test:cloudflare`, dan `npm run dev:cloudflare` untuk memeriksa sebelum deploy. Firebase Admin harus terkonfigurasi penuh agar data tersimpan di Firestore; tanpa itu, aplikasi jatuh ke store in-memory yang tidak persisten. Cloudflare Workers Free memiliki batas kuota harian; periksa halaman pricing Cloudflare sebelum penggunaan produksi.

### 3. Seed Data (opsional)

```bash
npm run seed
```

Seed berisi data contoh marketplace:
- 6 UMKM lokal
- 15 produk
- 12 transaksi
- 5 kolaborasi (stub)

Seed bukan akun Firebase Authentication dan menghapus data Firestore sebelumnya. Jalankan hanya pada project development. Seed tidak membuat akun admin. Untuk menguji login, buat akun di halaman Daftar; untuk akses admin, promosikan UID akun yang dipercaya secara manual sesuai petunjuk di atas.

### 4. Jalankan

```bash
npm run dev
```

- API → http://localhost:4000
- Web → http://localhost:5173

## Arsitektur

```
apps/
├── api/          # Backend (Express + modules)
│   └── src/
│       ├── lib/store.js      # Adapter Firestore / in-memory
│       ├── middleware/       # auth + error
│       └── modules/          # auth, products, orders, cashflow, ...
└── web/          # Frontend vanilla
    ├── styles/   # tokens → base → components → pages
    └── js/
        ├── lib/          # api.js + auth.js + Firebase client config
        ├── components/   # navbar, icons, ui
        └── features/     # per halaman
```

Semua akses data lewat API. Firestore rules mengunci akses publik langsung.

## Scripts

| Command | Keterangan |
|---------|------------|
| `npm run dev` | API + Web bersamaan |
| `npm run dev:api` | Hanya API |
| `npm run dev:web` | Hanya static server web |
| `npm run seed` | Seed data ke store |
