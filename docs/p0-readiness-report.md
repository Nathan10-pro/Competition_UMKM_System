# Audit Readiness P0 KaryaLoka

**Tanggal:** 8 Desember 2026
**Cakupan:** Auth/RBAC, etalase dan checkout, katalog dan stok, Kasir Mini, kalkulator HPP, serta Laporan Dampak.
**Batasan:** Audit source dan tes lokal; tidak menguji Firebase produksi, browser end-to-end, atau pembayaran QRIS riil. Tidak ada kode aplikasi yang diubah selama audit.

## Ringkasan

**Belum siap dinyatakan lulus seluruh P0.** Fondasi auth, checkout atomik, kasir, dan laporan berjalan pada tes yang tersedia. Temuan katalog/stok dan perhitungan laba bersih dari audit awal sudah ditangani pada tindak lanjut 8 Desember. Masih ada dua klarifikasi penerimaan: admin dibuat melalui provisioning manual, dan kalkulator menerapkan markup, bukan margin terhadap harga jual.

## Hasil per area

| Area P0 | Status | Temuan |
|---|---|---|
| Auth JWT + RBAC | **Lulus dengan catatan** | Firebase ID token diverifikasi server dengan pemeriksaan pencabutan; akses API menggunakan role dari profil server. Pendaftaran publik hanya untuk `buyer` dan `merchant`; akun `admin` memang harus diprovisikan manual sesuai README. |
| Etalase + cart + checkout | **Parsial** | Penambahan dan perubahan kuantitas keranjang kini dibatasi oleh stok produk; checkout tetap memvalidasi harga/stok di server, mereservasi stok, dan saat pembayaran dikonfirmasi memperbarui stok, order, dan cashflow secara atomik. HPP per item tersimpan dan laba bersih kini dihitung sebagai omzet − HPP − pengeluaran operasional. Keranjang lintas merchant diproses sebagai beberapa order dan dapat menghasilkan checkout parsial. |
| Katalog & stok UMKM | **Lulus setelah tindak lanjut** | CRUD produk tersedia. Validasi stok menolak delta pecahan/overflow; tabel katalog merchant kini memakai indikator stok sesuai `minStockAlert`. |
| Kasir Mini | **Lulus untuk alur demo** | Tunai/QRIS memanggil endpoint POS, membuat order berbayar, mengurangi stok, dan mencatat cashflow secara atomik. QRIS di UI secara eksplisit simulasi dan perlu dikonfirmasi manual; belum ada integrasi pembayaran QRIS riil. |
| Kalkulator HPP & margin | **Parsial / perlu konfirmasi definisi** | Input margin dibatasi 15–60% dan hasil HPP/harga jual dapat diterapkan ke produk. Rumus harga adalah `HPP × (1 + margin)`, yaitu markup atas HPP. Jika target yang dimaksud adalah gross margin terhadap harga jual, hasilnya tidak sesuai: input 30% menghasilkan margin aktual sekitar 23,1%. |
| Laporan Dampak | **Lulus untuk omzet vs laba bersih** | Endpoint merchant menyediakan data tujuh hari dan kategori dari item order; laba kotor dihitung dari omzet − HPP, lalu laba bersih mengurangi pengeluaran operasional terklasifikasi. |

## Temuan yang perlu ditindaklanjuti

### 1. [Selesai] Stok dapat tersimpan sebagai pecahan

Saat audit awal, route mengubah `delta` menjadi angka dan hanya menolak `NaN`; service menambahkan delta tanpa memvalidasi bilangan bulat. Reproduksi lokal: stok `10`, delta `0.5` → stok `10.5`. Tindak lanjut menambahkan validasi `Number.isSafeInteger` di route dan service, pemeriksaan stok tersimpan serta hasil penjumlahan, dan tes regresi untuk delta pecahan/overflow. Tes menerima delta integer normal dan menolak nilai tidak valid tanpa mengubah stok.

Bukti: [products.route.js](../apps/api/src/modules/products/products.route.js#L60), [products.service.js](../apps/api/src/modules/products/products.service.js#L164). Tes reproduksi hanya menggunakan store lokal sementara dan tidak mengubah data Firebase.

### 2. [Selesai] Peringatan stok rendah tidak ada di katalog merchant

Saat audit awal, katalog merchant merender `p.stock` sebagai angka biasa. Tindak lanjut menghubungkan helper pill stok ke tabel produk merchant; status stok habis/rendah/normal kini mengikuti ambang `minStockAlert`.

Bukti: [products.js](../apps/web/js/features/umkm/products.js#L7), [products.js](../apps/web/js/features/umkm/products.js#L116), [stock-ui.js](../apps/web/js/lib/stock-ui.js#L10).

### 3. [Selesai] Laba bersih belum memiliki perhitungan konsisten

Pengeluaran kini memiliki klasifikasi `operational` atau `inventory`; data lama tanpa klasifikasi dianggap operasional. Laba bersih dihitung konsisten sebagai `omzet - HPP - pengeluaran operasional`, sementara pembelian persediaan tetap tercatat dalam arus kas tetapi tidak dikurangkan kedua kalinya dari laba. Ringkasan cashflow mempertahankan `balance` sebagai saldo kas (`income - seluruh expense`) dan menyediakan `grossProfit`, `operatingExpense`, serta `netProfit` secara eksplisit. Laporan merchant menampilkan laba bersih dan menyertakan laba kotor terpisah.

Bukti: [cashflow.schema.js](../apps/api/src/modules/cashflow/cashflow.schema.js), [cashflow.service.js](../apps/api/src/modules/cashflow/cashflow.service.js), [reports.service.js](../apps/api/src/modules/reports/reports.service.js).

## Bukti positif dan batas cakupan

- RBAC memeriksa token Firebase dan role dari profil server. Registrasi publik admin ditolak secara eksplisit; panduan provisioning manual ada di README: [auth.js](../apps/api/src/middleware/auth.js#L20), [auth.js](../apps/api/src/middleware/auth.js#L97), [auth.schema.js](../apps/api/src/modules/auth/auth.schema.js#L5), [README.md](../README.md#L63).
- Tes order mencakup reservasi saat checkout, pencegahan checkout bersamaan atas stok terakhir, konfirmasi pembayaran, dan pencatatan cashflow. Adapter Firestore REST menyatukan perubahan stok/order/cashflow dalam satu commit dengan precondition versi.
- Tes API dan Worker menggunakan in-memory/mock; hasilnya bukan verifikasi konkurensi pada project Firebase produksi.
- Belum ada tes browser/E2E untuk UI katalog, kalkulator margin, cart, atau alur kasir.

## Hasil pengetesan

| Perintah / pemeriksaan | Hasil |
|---|---|
| `npm test -w apps/api` | **43 lulus, 0 gagal** setelah implementasi klasifikasi expense dan laba bersih |
| `npm run test:cloudflare` | **5 lulus, 0 gagal** |
| Reproduksi awal perubahan stok pecahan | **Gagal saat audit awal**: `10 + 0.5` tersimpan sebagai `10.5`; **setelah perbaikan** validasi menolak delta pecahan |
| Tes regresi perubahan stok | **Lulus**: delta pecahan dan overflow ditolak, delta integer diterapkan |
| Verifikasi indikator stok katalog | **Lulus**: helper menghasilkan status stok rendah dan normal sesuai ambang |
| Pemeriksaan implementasi margin | Mengonfirmasi rumus markup; tidak ada tes unit UI untuk kalkulator |
| Tes live Firebase / pembayaran riil / browser E2E | Tidak dijalankan |

## Kesimpulan

Status keseluruhan masih **MERAH untuk acceptance P0** karena basis margin perlu dikonfirmasi. Masalah stok pecahan, indikator stok rendah pada katalog merchant, dan definisi perhitungan laba bersih sudah ditangani. Kasir QRIS saat ini layak disebut simulasi.
