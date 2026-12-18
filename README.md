# KaryaLoka

**Platform Operasional, Keuangan, Etalase, dan Kolaborasi UMKM Indonesia.**

KaryaLoka menyatukan marketplace produk lokal dengan perangkat operasional harian untuk pelaku UMKM — mulai dari manajemen stok & HPP, Kasir Mini (Tunai, Dynamic QRIS, dan Hutang/Piutang), pembukuan laba bersih, hingga kolaborasi rantai pasok dan moderasi ekosistem.

---

## Fitur Utama

| Modul | Ringkasan Kemampuan |
|-------|---------------------|
| **Etalase & Storefront** | Katalog publik produk UMKM, halaman profil toko (`store.html`), detail produk (`product.html`), pembatasan qty keranjang sesuai stok tersedia, dan split checkout otomatis per penjual. |
| **Hub UMKM & Kasir Mini (POS)** | Pengelolaan katalog & stok (peringatan stok menipis, upload gambar ke Firebase Storage), Kalkulator HPP, konfirmasi transfer masuk, pengaturan rekening/WhatsApp, serta Kasir Mini (**Tunai**, **Dynamic QRIS** 5 menit, dan **Hutang**). |
| **Dynamic QRIS & Rekonsiliasi** | Integrasi Midtrans (Sandbox/Production) & simulator lokal dengan masa berlaku 5 menit, webhook idempoten, cek status real-time, dan pembuatan ulang QRIS. |
| **Pembukuan & Laporan Dampak** | Pencatatan cashflow (operasional vs HPP/persediaan), perhitungan laba bersih konsisten (`revenue - cogs - operatingExpense`), pelacakan piutang hutang, grafik 7 hari, dan ringkasan dampak ekosistem. |
| **Kolaborasi Rantai Pasok** | Pengajuan dan pemantauan kolaborasi antar-UMKM (bundling, pasokan bahan baku, pengadaan bersama, dan pameran). |
| **Admin & Moderasi** | Dashboard admin untuk verifikasi toko penjual serta moderasi akun (peringatan, suspend 7 hari otomatis aktif kembali, dan reaktivasi manual). |

---

## Arsitektur & Tech Stack

| Layer | Teknologi |
|-------|-----------|
| **Backend API** | Node.js (ESM), Express, Zod, Firebase Admin SDK |
| **Persistensi Data** | Cloud Firestore (`firebase-admin` & REST API untuk Cloudflare Workers) + fallback in-memory |
| **Frontend** | HTML5, CSS3 (Design Tokens), Vanilla JavaScript (ES Modules) |
| **Autentikasi** | Firebase Authentication (Email/Password, reset password, pencabutan sesi) |
| **Pembayaran** | Midtrans Core API (Dynamic QRIS) |
| **Hosting & Edge** | Cloudflare Workers + Static Assets (`wrangler.jsonc`) + Cron Trigger |

Seluruh akses data melewati Express API; `firestore.rules` dan `storage.rules` mengunci akses publik langsung ke database.

---

## Struktur Monorepo

```text
.
├── apps/
│   ├── api/                        # Backend Express API
│   │   ├── firebase/               # Seed data, firestore.rules, storage.rules
│   │   └── src/
│   │       ├── app.js              # Konfigurasi Express, Helmet, CORS, Rate Limit, Routes
│   │       ├── index.js            # Entrypoint server lokal (port 4000)
│   │       ├── lib/                # store.js, store/*, firebase.js, firestore-rest.js
│   │       ├── middleware/         # auth.js (RBAC & status aktif), error.js, rate-limit.js
│   │       └── modules/            # admin, auth, cashflow, collaboration, curation,
│   │                               # merchants, orders, payments, products, reports
│   └── web/                        # Frontend Static Web (port 5173)
│       ├── assets/                 # Logo KaryaLoka & ilustrasi sampel kategori
│       ├── styles/                 # tokens.css, base.css, components.css, pages.css, dll.
│       └── js/
│           ├── components/         # navbar.js, icons.js, qris-modal.js, product-card.js, ui.js
│           ├── lib/                # api.js, auth.js, firebase.js, cities.js, stock-ui.js
│           └── features/           # admin, auth, collaboration, dashboard, market, orders, reports, umkm
├── cloudflare/
│   ├── worker.mjs                  # Adapter Cloudflare Worker (fetch + scheduled cron)
│   └── worker.test.mjs             # Integration test Worker
├── scripts/
│   └── build-cloudflare.cjs        # Build aset statis ke dist/ untuk Cloudflare
├── firebase.json
├── wrangler.jsonc
└── package.json
```
