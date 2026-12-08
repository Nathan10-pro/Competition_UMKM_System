# Arsitektur KaryaLoka

Dokumen ini menjelaskan arsitektur aktual platform **KaryaLoka** — platform UMKM lokal yang menggabungkan etalase marketplace, alat operasional merchant (Katalog & Stok, Kasir Mini Tunai/QRIS, Kalkulator HPP, Manajemen Pesanan), laporan dampak 7 hari, kolaborasi rantai pasok (P1), dan kurasi daerah (P1).

---

## 1. Ringkasan Stack Teknologi

| Lapisan | Teknologi Aktual di Repository |
|---|---|
| Frontend | HTML5, CSS Design Tokens (`tokens.css` → `base.css` → `components.css` → `pages.css` / `home.css`), Vanilla JavaScript (ES Modules), Inline SVG Charts |
| Identitas Visual | Tema Editorial Hangat (`#f7f1e6` kertas hangat, `#ecdfca` pasir, `#28251f` tinta, `#b74932` terakota, `#244b3d` hutan, `#efbd58` amber, tipografi *Fraunces* + *DM Sans*) |
| Backend API | Node.js + Express (ESM), validasi skema dengan Zod, Helmet CSP, CORS terkonfigurasi, rate limiting tanpa timer global |
| Autentikasi | Firebase Authentication (Client SDK + Firebase Admin `verifyIdToken(..., true)` untuk pemeriksaan pencabutan sesi tanpa mewajibkan verifikasi email saat daftar/masuk) |
| Persistensi | Cloud Firestore (Admin SDK di Node.js atau Firestore REST API v1 di Cloudflare Workers) + fallback otomatis In-Memory Store saat kredensial belum diisi |
| Deployment | Cloudflare Workers (`cloudflare/worker.mjs` + static assets di `dist/`) atau Node.js (`apps/api/src/index.js`) |

---

## 2. Diagram Arsitektur Sistem

```mermaid
flowchart LR
    Browser["Browser (HTML + Vanilla JS ESM)"] -->|Firebase ID Token| FirebaseAuth["Firebase Authentication"]
    Browser -->|HTTPS REST /api/*| Edge["Cloudflare Worker / Express API"]
    Edge -->|Verify ID Token & Revocation| FirebaseAdmin["Firebase Admin Auth"]
    Edge -->|Validasi Zod + RBAC| Modules["Domain Modules (products, orders, cashflow, collaboration, curation)"]
    Modules -->|Store Adapter| Store{"Mode Store"}
    Store -->|Node.js + Creds| FirestoreSDK["Firestore Admin SDK"]
    Store -->|Workers Runtime| FirestoreREST["Firestore REST API v1"]
    Store -->|Dev Fallback| Memory["In-Memory Map + Seed"]
    Edge -->|Static Assets| WebDist["apps/web (dist/)"]
```

---

## 3. Struktur Modul & Tanggung Jawab

```text
apps/
├── api/
│   ├── firebase/
│   │   ├── firestore.rules         # Mengunci akses langsung klien; seluruh akses lewat API
│   │   └── seed.js                 # Seeder contoh UMKM, produk, order, cashflow, kolaborasi
│   └── src/
│       ├── app.js                  # Express app, Helmet CSP, CORS, rate limit, router mounting
│       ├── index.js                # Entrypoint server Node.js
│       ├── lib/
│       │   ├── firebase.js         # Inisialisasi Firebase Admin
│       │   ├── firestore-rest.js   # Klien Firestore REST API v1 (kompatibel Cloudflare Workers)
│       │   └── store.js            # Adapter seragam: firestore / firestore-rest / memory
│       ├── middleware/
│       │   ├── auth.js             # authenticate, optionalAuth, requireRole, verifyFirebaseToken
│       │   └── error.js            # AppError & ZodError formatter
│       └── modules/
│           ├── auth/               # Registrasi profil terikat UID Firebase, login, /me, logout
│           ├── products/           # CRUD katalog, sanitasi HPP publik, validasi imageUrl, stok
│           ├── orders/             # Checkout Etalase & Kasir Mini, metode bayar, batal/retur
│           ├── cashflow/           # Ringkasan merchant, analitik 7 hari, sebaran sektor, impact
│           ├── collaboration/      # Daftar, ajukan kolaborasi (POST), mitra, ubah status (P1)
│           ├── merchants/          # Direktori toko & etalase toko publik (tanpa data privat)
│           └── curation/           # Daftar & verifikasi UMKM oleh kurator daerah (P1)
└── web/
    ├── assets/samples/             # Ilustrasi SVG contoh produk per kategori (kuliner, kriya, dll.)
    ├── product.html / store.html   # Halaman showcase produk & etalase toko (direktori + per toko)
    ├── js/
    │   ├── components/             # navbar.js, icons.js, ui.js (toast & modal)
    │   ├── features/               # auth/, market/, umkm/, reports/, collaboration/
    │   └── lib/                    # api.js, auth.js, firebase.js, sample-images.js
    └── styles/                     # tokens.css, base.css, components.css, pages.css, home.css
```

---

## 4. Skema Koleksi Firestore

| Koleksi | Field Utama | Catatan |
|---|---|---|
| `users` | `id` (UID Firebase), `name`, `email`, `role` (`buyer` \| `merchant` \| `curator`), `createdAt`, `updatedAt` | Tidak pernah menyimpan password; role `curator` hanya diberikan manual dari backend/Firestore |
| `merchants` | `id`, `userId`, `businessName`, `city`, `category`, `description`, `verified` | Profil usaha milik merchant |
| `products` | `id`, `merchantId`, `name`, `description`, `price`, `hpp`, `stock`, `minStockAlert`, `category`, `imageUrl`, `unit` | `hpp` disaring dari respons publik dan hanya dikirim ke merchant pemilik |
| `orders` | `id`, `buyerId`, `merchantId`, `merchantIds`, `items[]` (menyimpan `hpp`), `total`, `status`, `paymentMethod` (`cash` \| `qris` \| `transfer`), `channel` (`marketplace` \| `pos`), `stockRestored`, `cashflowReversed`, `cancelledAt`, `cancelReason` | Mendukung multi-merchant item dan rollback idempoten saat dibatalkan |
| `cashflows` | `id`, `merchantId`, `type` (`income` \| `expense`), `category`, `amount`, `hppTotal`, `paymentMethod`, `channel`, `orderId`, `productId`, `voided`, `voidedAt`, `voidReason`, `description`, `createdAt` | Entri `voided: true` tetap tampil di riwayat sebagai arsip, tetapi dikeluarkan dari agregasi |
| `collaborations` | `id`, `title`, `description`, `type` (`bundle` \| `supply` \| `event` \| `procurement`), `initiatorId`, `partnerIds[]`, `status` (`proposed` \| `active` \| `completed` \| `cancelled`), `targetNote` | Fitur P1 untuk sinergi rantai pasok antar UMKM |

---

## 5. Daftar Endpoint REST API

### Auth (`/api/auth`)
- `POST /api/auth/register` — Membuat profil `buyer` atau `merchant` berdasarkan Firebase ID Token terverifikasi (menolak `curator` publik).
- `POST /api/auth/login` — Verifikasi token Firebase dan mengambil profil pengguna.
- `GET /api/auth/me` — Mengambil profil pengguna aktif.
- `POST /api/auth/logout` — Mencabut refresh token pengguna lewat Firebase Admin.

### Produk (`/api/products`)
- `GET /api/products` — Daftar produk publik (`merchantId`, `category`, `q`, `limit`); menyertakan `hpp` hanya jika peminta adalah merchant pemilik dengan `merchantId` miliknya.
- `GET /api/products/:id` — Detail produk.
- `POST /api/products` — Buat produk (role `merchant`), termasuk validasi `imageUrl`.
- `PATCH /api/products/:id` — Perbarui produk, harga jual, HPP, atau foto (role `merchant` pemilik).
- `DELETE /api/products/:id` — Hapus produk (role `merchant` pemilik).
- `POST /api/products/:id/stock` — Penyesuaian stok (`delta`).

### Pesanan (`/api/orders`)
- `POST /api/orders` — Buat pesanan dari Etalase (`channel: 'marketplace'`) atau Kasir Mini (`channel: 'pos'`, `paymentMethod: 'cash' | 'qris'`). Mengurangi stok & mencatat cashflow pemasukan otomatis.
- `GET /api/orders` — Daftar pesanan milik pembeli atau pesanan masuk untuk merchant.
- `GET /api/orders/:id` — Detail pesanan (pembeli pemilik, merchant terkait, atau kurator).
- `PATCH /api/orders/:id/status` — Pembaruan status pesanan (`pending`, `confirmed`, `processing`, `shipped`, `completed`, `cancelled`). Merchant terkait dapat mengubah semua status; pembeli pemilik dapat membatalkan pesanan yang masih `pending`.

### Cashflow & Laporan Dampak (`/api/cashflow`)
- `GET /api/cashflow/impact` — Ringkasan dampak publik: `totalRevenue`, `totalExpense`, `totalProfit`, `activeUmkms`, `totalOrders`, `avgMarginPct`, `totalProducts`, `dailySeries` (7 hari WIB terakhir), dan `sectorBreakdown`.
- `GET /api/cashflow` — Daftar riwayat cashflow milik merchant (`type`, `from`, `to`).
- `GET /api/cashflow/summary` — Ringkasan keuangan merchant: `income`, `expense`, `balance`, `voidedCount`, `dailySeries` (7 hari), `paymentBreakdown` (`cash`, `qris`, `transfer`), dan `sectorBreakdown`.
- `POST /api/cashflow` — Catat pemasukan/pengeluaran manual.
- `DELETE /api/cashflow/:id` — Hapus entri cashflow milik merchant.

### Kolaborasi P1 (`/api/collaboration`)
- `GET /api/collaboration` — Daftar kolaborasi dengan data inisiator & partner yang diperkaya (`scope=all|mine`, `type`, `status`).
- `GET /api/collaboration/partners` — Daftar calon UMKM mitra selain diri sendiri (role `merchant` / `curator`).
- `GET /api/collaboration/:id` — Detail kolaborasi.
- `POST /api/collaboration` — Buat ajakan kolaborasi baru dengan status awal `proposed` (role `merchant`).
- `PATCH /api/collaboration/:id/status` — Ubah status kolaborasi (`proposed`, `active`, `completed`, `cancelled`) oleh inisiator, partner terkait, atau kurator.

### Toko & Etalase Publik (`/api/merchants`)
- `GET /api/merchants` — Direktori toko publik dengan statistik (`productCount`, `inStockCount`, `totalStock`, `categories`); filter `q`, `category`, `city`.
- `GET /api/merchants/:id` — Etalase satu toko: profil publik, daftar produk (stok tampil, `hpp` disaring), dan kolaborasi aktif toko tersebut.

### Kurasi Daerah P1 (`/api/curation`)
- `GET /api/curation/merchants` — Daftar seluruh UMKM untuk kurator (`curator`).
- `PATCH /api/curation/merchants/:id/verify` — Verifikasi / cabut verifikasi UMKM (`curator`).

---

## 6. Alur Bisnis Utama

### A. Kasir Mini (Tunai / QRIS) & Etalase Checkout
1. Pengguna memilih produk dan metode pembayaran (`cash` untuk Tunai atau `qris` untuk QRIS; di Kasir Mini disertai pratinjau kode QR dan total tagihan).
2. `POST /api/orders` memvalidasi ketersediaan stok, menyimpan snapshot `price` dan `hpp` pada setiap item order, mengurangi `stock`, lalu membuat entri `cashflows` bertipe `income` dengan `hppTotal`, `paymentMethod`, `channel`, dan `voided: false`.

### B. Alur Batal / Retur Pesanan (`cancelled`)
1. Merchant terkait (atau pembeli pemilik ketika status masih `pending`) mengirim `PATCH /api/orders/:id/status` dengan `{ status: 'cancelled', reason }`.
2. Jika pesanan sudah berstatus `cancelled`:
   - Permintaan `cancelled` ulang bersifat **idempoten** (langsung mengembalikan data order tanpa menggandakan stok).
   - Perubahan dari `cancelled` ke status lain ditolak dengan HTTP `400`.
3. Pada pembatalan pertama kali:
   - **Stok produk** dikembalikan (`stock + item.quantity`) dengan penjaga flag `stockRestored`.
   - **Entri cashflow pemasukan** yang memiliki `orderId` pesanan tersebut ditandai `voided: true` (`voidedAt`, `voidReason`) dengan penjaga flag `cashflowReversed`.
   - Agregasi laporan (`getSummary`, `getImpactSummary`, `dailySeries`, `sectorBreakdown`) otomatis mengabaikan order `cancelled` dan cashflow `voided: true`.

### C. Kalkulator HPP → Terapkan ke Produk
1. Di tab **Kalkulator HPP** (`apps/web/umkm.html`), merchant memilih produk target, mengisi biaya bahan baku, tenaga kerja, overhead, jumlah unit, serta margin keuntungan (`15%–60%`).
2. Tombol **Terapkan ke Produk** memanggil `PATCH /api/products/:id` untuk memperbarui `hpp` dan `price` produk secara langsung, lalu menyegarkan katalog dan Kasir Mini.

### D. Strategi Foto Produk (Versi Firebase)
Karena aplikasi menggunakan Firebase Authentication + Firestore (tanpa layanan upload biner terpisah), pengelolaan foto produk menggunakan pendekatan ringan dan aman:
1. Merchant dapat menempelkan **URL gambar eksternal (`https://...`)** atau menekan tombol **"Gunakan Gambar Contoh"** yang memilih ilustrasi SVG lokal sesuai kategori (`/assets/samples/kuliner.svg`, `kriya.svg`, `fesyen.svg`, `agro.svg`, `kecantikan.svg`, `umum.svg`).
2. Validasi Zod di `products.schema.js` hanya menerima URL `http:`/`https:` yang valid atau path `/assets/samples/...`, serta menolak skema berbahaya seperti `javascript:` atau `data:`.
3. Header Helmet CSP mengizinkan `img-src 'self' data: https:`.
4. `market.html` dan `index.html` merender foto dengan fallback ikon kategori otomatis jika gambar gagal dimuat.

---

## 7. Keamanan & Kontrol Akses

- **Firestore Rules (`apps/api/firebase/firestore.rules`)**: Memblokir seluruh pembacaan dan penulisan langsung dari klien (`allow read, write: if false`).
- **Autentikasi Server-Side**: Token ID Firebase diverifikasi dengan `checkRevoked = true` tanpa mewajibkan `email_verified === true` sehingga akun baru dapat langsung masuk dan menggunakan fitur sesuai rolenya.
- **Sanitasi Data Privat**: Field `hpp`, `hppCost`, `costPrice`, `ownerEmail`, dan `ownerPhone` dihapus dari respons katalog publik.
- **Perlindungan XSS**: Seluruh render HTML dinamis di frontend melakukan escaping karakter khusus dan memvalidasi URL gambar lewat `resolveProductImageUrl`.
- **Rate Limiting & CORS**: Pembatasan request global (`300 / 15 menit`) dan khusus `/api/auth` (`30 / 15 menit`) menggunakan store tanpa timer agar kompatibel penuh dengan Cloudflare Workers.

---

## 8. Pengembangan Lokal, Pengujian, & Deployment

- **Jalankan lokal (API + Web)**: `npm run dev` (API di `:4000`, Web di `:5173`)
- **Seed data contoh**: `npm run seed`
- **Uji unit backend**: `npm test -w apps/api`
- **Build aset Cloudflare (`dist/`)**: `npm run build:cloudflare`
- **Uji runtime Cloudflare Worker**: `npm run test:cloudflare`
- **Deploy ke Cloudflare Workers**: `npm run deploy:cloudflare`
