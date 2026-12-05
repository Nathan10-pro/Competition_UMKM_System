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
| API | Node.js + Express (ESM) + Zod + bcryptjs + jsonwebtoken + firebase-admin |
| Data | Firestore (opsional) + fallback in-memory otomatis |
| Web | HTML + CSS (Design Tokens) + Vanilla JS (ES Modules) |
| Auth | JWT (role: `buyer` \| `merchant` \| `curator`) |

## Setup Lokal

### 1. Install

```bash
npm install
```

### 2. Environment API

```bash
cp apps/api/.env.example apps/api/.env
```

Isi minimal:

```env
PORT=4000
JWT_SECRET=ganti-dengan-secret-yang-kuat
CORS_ORIGIN=http://localhost:5173
```

Firebase (opsional — jika kosong, otomatis pakai in-memory):

```env
FIREBASE_PROJECT_ID=...
FIREBASE_CLIENT_EMAIL=...
FIREBASE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n"
```

### 3. Seed Data (opsional)

```bash
npm run seed
```

Seed berisi:
- 6 UMKM lokal
- 15 produk
- 12 transaksi
- 5 kolaborasi (stub)
- 3 akun uji

### 4. Jalankan

```bash
npm run dev
```

- API → http://localhost:4000
- Web → http://localhost:5173

## Akun Uji

| Role | Email | Password |
|------|-------|----------|
| Buyer | `buyer@karyaloka.test` | `password123` |
| Merchant | `merchant@karyaloka.test` | `password123` |
| Curator | `curator@karyaloka.test` | `password123` |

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
        ├── lib/          # api.js + auth.js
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
