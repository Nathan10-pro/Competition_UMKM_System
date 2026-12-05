# KaryaLoka Monorepo

Platform UMKM Lokal — Marketplace + Tools Operasional Merchant + Laporan Dampak.

## Fitur Utama

- **Marketplace** — Etalase produk UMKM lokal, keranjang, checkout
- **Hub UMKM** — Katalog & stok, Kasir Mini (POS), Kalkulator HPP
- **Laporan Dampak** — Ringkasan transaksi & dampak ekonomi lokal
- **Kolaborasi Rantai Pasok** (P1) — Kolaborasi antar UMKM
- **Kurasi Daerah** (P1) — Kurator daerah

## Stack

| Layer | Teknologi |
|-------|-----------|
| API | Node.js + Express (ESM) + Zod + Firebase Admin |
| Data | Firestore (opsional untuk development) + fallback in-memory |
| Web | HTML + CSS (Design Tokens) + Vanilla JS (ES Modules) |
| Auth | Firebase Authentication (email/password, verifikasi, reset, refresh & pencabutan sesi) |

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

Firebase Auth mengelola hashing password dan refresh token. Password baru minimal 10 karakter dengan huruf besar, huruf kecil, dan angka; atur juga **Password policy** di Firebase Console. Email verification dan reset password memakai email action Firebase.

API hanya menerima Firebase ID token, memeriksa pencabutan token, dan mewajibkan email terverifikasi untuk endpoint privat. Profil/role disimpan di `users` pada Firestore; role `buyer` dan `merchant` dapat dipilih saat daftar. Berikan role `curator` secara manual dari backend/Firestore kepada UID yang dipercaya—jangan pernah menyediakan pilihan curator untuk pendaftaran publik.

Keluar memanggil Firebase Admin untuk mencabut refresh token pengguna, sehingga sesi di perangkat lain juga perlu login ulang. Endpoint auth memiliki rate limit; Firebase Auth juga menerapkan pembatasan percobaan sign-in.

> Firebase Web API key adalah konfigurasi publik, bukan secret. Jangan masukkan service-account key ke aplikasi web atau repository. Untuk produksi, gunakan HTTPS, Firestore persisten, dan `CORS_ORIGIN` berisi origin frontend yang tepat (pisahkan beberapa origin dengan koma).
>
> Backend auth memerlukan ketiga kredensial Firebase Admin di atas. Tanpa kredensial, data API dapat memakai in-memory untuk development, tetapi endpoint auth tidak aktif. Jika API tidak berjalan di `localhost:4000`, sesuaikan `API_BASE` di `apps/web/js/lib/api.js`.

### Deploy agar aplikasi tampil sebagai website

Repository GitHub hanya menampilkan README; untuk membuka aplikasinya melalui URL, deploy layanan web. Konfigurasi [render.yaml](./render.yaml) menjalankan frontend dan API bersama-sama di Render:

1. Commit dan push project ke GitHub, lalu buat akun Render dan pilih **New → Blueprint** untuk repository ini.
2. Isi environment variables yang diminta dari Firebase Console dan service account. `FIREBASE_PROJECT_ID` harus sama untuk Firebase Web dan Admin; set `CORS_ORIGIN` ke URL Render aplikasi, misalnya `https://karyaloka-app.onrender.com`.
3. Tambahkan domain `karyaloka-app.onrender.com` ke Firebase Authentication → **Authorized domains**, lalu deploy Blueprint.
4. Buka URL Render tersebut. `/` menyajikan aplikasi web dan `/api` menyajikan backend.

Render free dapat menidurkan layanan yang tidak aktif. Kredensial Admin tetap hanya di environment variables Render; konfigurasi Web Firebase yang dipakai layanan ini adalah konfigurasi publik.

### 3. Seed Data (opsional)

```bash
npm run seed
```

Seed berisi data contoh marketplace:
- 6 UMKM lokal
- 15 produk
- 12 transaksi
- 5 kolaborasi (stub)

Seed bukan akun Firebase Authentication dan menghapus data Firestore sebelumnya. Jalankan hanya pada project development. Untuk menguji login, buat akun di halaman Daftar; untuk akses curator, promosikan UID akun yang dipercaya secara manual.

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
