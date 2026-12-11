# Laporan Progres dan Kesiapan KaryaLoka

**Tanggal snapshot:** 10 Desember 2026
**Branch:** `nathano`
**Commit terbaru yang diverifikasi:** `84d9057` — `fix: enforce stock limits and align profit reporting`
**Cakupan:** P0 Auth/RBAC, etalase/cart/checkout, katalog dan stok, Kasir Mini, kalkulator HPP, Laporan Dampak; ditambah status verifikasi dan risiko operasional.

## Ringkasan eksekutif

Fitur inti P0 sudah memiliki implementasi utama dan tes otomatis lokal. Perbaikan stok keranjang, stok pecahan, peringatan stok rendah, serta konsistensi rumus laba sudah masuk commit `84d9057`. Branch terakhir yang diperiksa sinkron dengan `origin/nathano`.

**Status keseluruhan: KUNING untuk MVP/demo; belum cukup bukti untuk menyatakan siap produksi.** Risiko terpenting yang masih tersisa:

1. Pembayaran marketplace masih transfer manual dan QRIS Kasir Mini masih simulasi.
2. Kalkulator memakai **markup atas HPP**, bukan target gross margin terhadap harga jual; definisi penerimaan perlu dipastikan.
3. Expense dapat diklasifikasikan lewat API, tetapi belum ditemukan alur UI merchant untuk memasukkan/mengelola expense beserta klasifikasinya. Kualitas laba bersih bergantung pada klasifikasi merchant.
4. HPP kosong/legacy dapat dianggap nol, sehingga laba kotor/bersih berpotensi terlihat terlalu tinggi.
5. Tidak ada verifikasi browser end-to-end atau transaksi pada Firebase produksi dalam pemeriksaan ini.

## Status per area P0

| Area | Status | Progres dan batas yang diketahui |
|---|---|---|
| Auth JWT + RBAC | **Terimplementasi; konfigurasi produksi perlu diverifikasi** | API memverifikasi Firebase ID token termasuk pencabutan, lalu memakai role dari profil server. Pendaftaran publik hanya `buyer` dan `merchant`; admin diprovisikan manual. Firebase Auth dan role guard dites, tetapi konfigurasi Firebase produksi, aturan Firestore, dan alur provisioning tidak diuji di lingkungan live. |
| Etalase + cart + checkout | **Terimplementasi dengan risiko UX/operasional** | Keranjang menolak penambahan yang melampaui stok snapshot dan membatasi tombol tambah jumlah. Backend tetap menjadi otoritas: checkout memeriksa harga/stok terbaru dan mereservasi stok dengan precondition; pembayaran yang dikonfirmasi menyelesaikan stok/order/cashflow secara atomik. Checkout beberapa merchant berjalan berurutan dan dapat berakhir parsial. Transfer dan konfirmasi pembayaran masih manual. |
| Katalog & stok UMKM | **Lulus pada tes lokal** | CRUD tersedia, perubahan stok harus bilangan bulat aman, stok tidak dapat dikurangi di bawah reservasi, dan tabel merchant menunjukkan pill stok rendah sesuai ambang. Belum diverifikasi melalui browser maupun konkurensi Firebase produksi. |
| Kasir Mini | **Lulus untuk demo; bukan pembayaran QRIS riil** | Endpoint POS memeriksa kepemilikan produk dan stok, membuat order berbayar, mengurangi stok, dan mencatat cashflow secara atomik. Pilihan QRIS pada UI diberi label simulasi/konfirmasi manual; belum ada integrasi payment gateway atau webhook. |
| Kalkulator HPP & margin | **Parsial; definisi bisnis perlu diputuskan** | Menghitung HPP per unit dari bahan, tenaga kerja, overhead, dan jumlah unit; hasil bisa diterapkan ke produk. Harga jual memakai `HPP × (1 + margin%)`, yaitu markup atas HPP. Jika angka input dimaksudkan sebagai gross margin terhadap harga jual, hasilnya tidak memenuhi definisi tersebut. |
| Laporan Dampak | **Terimplementasi untuk ringkasan 7 hari** | Endpoint khusus merchant mengagregasi order paid/completed, snapshot HPP/kategori item, pengeluaran operasional, laba kotor/bersih, dan sebaran kategori dalam tanggal WIB. Tidak ada rentang tanggal lain pada endpoint ini; kualitas hasil mengikuti kelengkapan snapshot HPP dan klasifikasi expense. |

## Progres yang sudah masuk branch

### Stok dan alur belanja

- Validasi service/route menolak delta stok pecahan, stok tersimpan yang tidak valid, serta hasil penjumlahan di luar rentang aman.
- Reservasi stok marketplace mencegah dua checkout mengonsumsi unit terakhir bersamaan pada tes service/store.
- Etalase, halaman detail, dan toko memakai batas stok saat menambahkan item. Keranjang menonaktifkan kenaikan jumlah saat mencapai stok yang tersimpan; jika penambahan ditolak, UI menampilkan peringatan.
- Tes regresi mencakup stok 5 dengan penambahan berulang, batas perubahan jumlah, dan isi keranjang lama yang melebihi stok.

### Keuangan dan laporan

- Order checkout/POS menyimpan snapshot `hpp` dan `category` pada item.
- Expense baru menerima klasifikasi `operational` atau `inventory`; data lama tanpa klasifikasi diperlakukan sebagai operasional.
- Laba kotor = omzet − HPP; laba bersih = laba kotor − pengeluaran operasional. Pembelian persediaan tetap memengaruhi saldo kas, tetapi tidak dikurangkan lagi dari laba sebelum barang terjual.
- Saldo kas `balance` tetap dibedakan dari `netProfit`; kartu/grafik merchant menyebut laba bersih secara eksplisit.
- Implementasi dan tes ada di [cashflow.service.js](../apps/api/src/modules/cashflow/cashflow.service.js), [reports.service.js](../apps/api/src/modules/reports/reports.service.js), dan [reports.js](../apps/web/js/features/reports/reports.js).

### Riwayat perubahan relevan

- `5a77672 feat(reports): add merchant impact reporting` — endpoint dan tampilan laporan merchant.
- `84d9057 fix: enforce stock limits and align profit reporting` — batas stok keranjang, validasi stok, peringatan stok merchant, klasifikasi expense, serta konsistensi laba.

## Celah dan risiko tersisa

### Prioritas tinggi sebelum produksi

1. **Pembayaran belum otomatis dan belum terverifikasi gateway.** Marketplace mengandalkan transfer langsung/bukti melalui WhatsApp dan konfirmasi merchant; QRIS Kasir Mini adalah simulasi. Risiko utamanya adalah rekonsiliasi/manual fraud serta status lunas yang bergantung pada tindakan merchant. Untuk produksi, tentukan apakah mode manual memang diterima atau integrasikan payment gateway/webhook yang idempoten.
2. **Arti “margin” belum sesuai bila targetnya gross margin.** Rumus saat ini menghasilkan markup. Contoh: input 30% berarti harga `1,3 × HPP`, dengan gross margin aktual sekitar 23,1%. Putuskan definisi produk sebelum menganggap P0 kalkulator lulus.
3. **Input klasifikasi expense belum lengkap di UI.** API menerima kelas expense dan perhitungan membedakan persediaan/operasional, tetapi halaman laporan yang diperiksa hanya menampilkan cashflow dan belum menyediakan form untuk membuat atau mengklasifikasikan expense. Data tanpa kelas akan dianggap operasional; pembelian inventory legacy dapat menekan laba bersih historis.
4. **HPP tidak lengkap berisiko menyajikan laba terlalu tinggi.** Skema produk mengizinkan HPP default 0 dan laporan menggunakan HPP item yang tersimpan. Perlu indikator/peringatan untuk produk/order tanpa HPP dan keputusan cara menangani riwayat yang tidak punya snapshot, bukan menganggap nol sebagai bukti biaya nol.
5. **Konfirmasi stok keranjang hanya berdasarkan snapshot client.** `localStorage` dapat berisi harga/stok lama atau tidak punya field stok pada item lama. Ini bukan pengganti validasi server: server checkout tetap memeriksa stok terkini dan harus tetap menjadi otoritas. Pengguna dapat tetap mengalami checkout gagal jika stok berubah setelah halaman dimuat.
6. **Keranjang lintas merchant dapat checkout parsial.** Order dibuat satu per merchant secara berurutan; jika order berikutnya gagal, order sebelumnya sudah tercipta. UI memberi jalur `checkout=partial`, tetapi skenario ini tetap perlu diuji end-to-end dan dijelaskan dengan baik ke pembeli.

### Prioritas menengah dan skala

- Laporan merchant membaca seluruh order lalu memfilter merchant dan periode di service. Ini sederhana untuk MVP, tetapi biaya/latensi akan tumbuh seiring data; pertimbangkan query terindeks dengan filter tanggal/merchant atau agregasi berkala.
- Ringkasan dampak publik menggabungkan pendapatan historis, sementara grafik laba adalah seri tujuh hari. Jangan menyandingkan total sepanjang masa dan metrik 7 hari seolah satu periode.
- Margin rata-rata dampak dihitung dari produk saat ini, bukan pembobotan berdasarkan unit terjual; labelnya sebaiknya tidak dianggap sebagai margin aktual penjualan.
- Expense adalah input self-reported. Tanpa validasi/kebijakan, merchant dapat mengubah hasil laba lewat kelas expense. Laporan adalah ringkasan operasional, bukan laporan akuntansi/audit pajak.
- Histori keranjang lama yang belum menyimpan snapshot stok dapat membatasi kenaikan jumlah sampai produk ditambahkan kembali dari etalase. Server tetap menolak jumlah yang tidak tersedia.

### Keamanan dan kesiapan operasional

- Kontrol yang terlihat pada source mencakup verifikasi Firebase token, role server-side, pembatasan akses data pesanan, rate limit auth, dan guard akun suspend. Ini **bukan** hasil penetration test/security review menyeluruh.
- Tes Firestore/store menguji adapter dan aturan konkurensi secara lokal/mock; belum ada uji beban atau uji race pada project Firebase produksi.
- Belum diverifikasi aturan Firestore, CORS produksi, backup/restore, monitoring, alert, rotasi kredensial, ataupun prosedur insiden. Pastikan secret service account tidak masuk ke bundle web/repository dan batasi origin produksi.
- Snapshot worktree ketika diperiksa memiliki perubahan lokal pada [firebase-config.js](../apps/web/js/lib/firebase-config.js) dan file untracked `empty-stub.js`; keduanya tidak termasuk commit `84d9057`. Tinjau pemilik/perubahan tersebut sebelum rilis atau commit berikutnya.

## Hasil verifikasi saat laporan dibuat

| Pemeriksaan | Hasil |
|---|---|
| `npm test -w apps/api` | **43 lulus, 0 gagal** |
| `npm run test:cloudflare` | **5 lulus, 0 gagal** |
| `node --test apps/web/js/features/market/cart.test.js` | **3 lulus, 0 gagal** |
| `node --check` modul cart/market/product/store | **Lulus** |
| `git diff --check` | **Lulus** pada laporan dan perubahan tracked yang diperiksa |
| `git rev-list --left-right --count HEAD...origin/nathano` | **0 0** pada pemeriksaan snapshot; branch sinkron |
| Firebase produksi, browser E2E, payment gateway/QRIS riil, beban, penetration test | **Tidak dijalankan** |

Tes otomatis memakai store in-memory atau mock untuk sebagian besar jalur. Hasil lulus membuktikan regresi yang diuji, bukan kesiapan seluruh konfigurasi dan layanan produksi.

## Rekomendasi langkah berikut

1. Putuskan dan dokumentasikan apakah input kalkulator adalah **markup** atau **gross margin**; sesuaikan label dan acceptance test.
2. Tambahkan UI input/edit expense dengan klasifikasi yang wajib dipilih, serta kebijakan penanganan expense lama yang kelasnya tidak diketahui.
3. Tambahkan validasi/indikator kelengkapan HPP dan uji hasil laba untuk item HPP kosong, expense legacy, serta expense persediaan.
4. Tentukan mode pembayaran produksi: integrasi gateway/webhook idempoten, atau prosedur rekonsiliasi manual yang eksplisit; jangan menyebut QRIS simulasi sebagai pembayaran riil.
5. Tambahkan browser E2E untuk stok keranjang, stok berubah setelah halaman dimuat, checkout beberapa merchant yang parsial, POS, dan laporan laba.
6. Lakukan smoke/load/concurrency test pada Firebase staging dengan konfigurasi Firestore, CORS, dan auth yang menyerupai produksi.
7. Optimalkan query laporan sebelum volume order besar; tambahkan metrik kualitas data, logging kegagalan checkout/pembayaran, monitoring, dan backup/restore drill.

## Kesimpulan

**Fondasi MVP dan regresi utama sudah maju; beberapa bug P0 yang ditemukan telah ditangani dan dipush.** Sistem layak untuk demo dengan pembayaran manual yang dinyatakan jelas. Untuk menyebut semua P0 siap produksi, selesaikan keputusan margin, sediakan alur pencatatan expense yang benar, tangani data HPP yang tidak lengkap, dan lengkapi verifikasi pembayaran serta uji end-to-end/produksi.
