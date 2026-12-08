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

API menerima Firebase ID token, memeriksa pencabutan token, dan tidak mewajibkan verifikasi email saat daftar atau login. Profil/role disimpan di `users` pada Firestore; role `buyer` dan `merchant` dapat dipilih saat daftar. Berikan role `curator` secara manual dari backend/Firestore kepada UID yang dipercaya—jangan pernah menyediakan pilihan curator untuk pendaftaran publik.

Keluar memanggil Firebase Admin untuk mencabut refresh token pengguna, sehingga sesi di perangkat lain juga perlu login ulang. Endpoint auth memiliki rate limit; Firebase Auth juga menerapkan pembatasan percobaan sign-in.

> Firebase Web API key adalah konfigurasi publik, bukan secret. Jangan masukkan service-account key ke aplikasi web atau repository. Untuk produksi, gunakan HTTPS, Firestore persisten, dan `CORS_ORIGIN` berisi origin frontend yang tepat (pisahkan beberapa origin dengan koma).
>
> Backend auth memerlukan ketiga kredensial Firebase Admin di atas. Tanpa kredensial, data API dapat memakai in-memory untuk development, tetapi endpoint auth tidak aktif. Jika API tidak berjalan di `localhost:4000`, sesuaikan `API_BASE` di `apps/web/js/lib/api.js`.

### Deploy frontend dan API ke Cloudflare

Cloudflare Workers menyajikan file web statis dan menjalankan Express API dari Worker yang sama. Firebase Authentication dan Firestore tetap digunakan sebagai layanan Firebase.

1. Install dependency, login, dan deploy dari root repository:

```bash
npm install
npx wrangler login
npm run deploy:cloudflare
```

2. Deploy awal memberi URL `https://karyaloka.<akun>.workers.dev`. Tambahkan URL itu sebagai variable `CORS_ORIGIN` lewat Cloudflare Dashboard → **Workers & Pages → karyaloka → Settings → Variables and Secrets**.
3. Tambahkan Firebase credentials sebagai **Worker secrets** lewat dashboard yang sama. Build `npm run build:cloudflare` menyiapkan file statis dan `wrangler.jsonc` menghubungkannya dengan Worker:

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
