# Paket: Basic dan Expert

Sumber tunggal: `packages/shared/src/constants/plans.ts` (`PLAN_CATALOG`, `signupPlanCards`, `TRIAL_DAYS`) dan `packages/shared/src/constants/saas.ts` (`FEATURE_CODES`, `FEATURE_CATALOG`). Seed membaca konfigurasi ini; migrasi menyalin nilainya; tes `plan-catalog.test.ts` membuktikan database sama dengan konfigurasi.

## Keputusan (2026-12-04)

- 2026-12-07 (keputusan pemilik): paket Starter, Growth, dan Pro dihapus. Migrasi `20261207140000_remove_legacy_plans` memindahkan semua langganan (dan `plan_id` invoice lama; `plan_name` dan nominal invoice tetap) ke Expert, menghapus jadwal ganti paket yang merujuk paket lama, lalu menghapus paketnya. Paket yang tersisa hanya Basic dan Expert. Catatan K1/K2 di bawah adalah riwayat.
- K1: Expert = nama tampilan paket `USAHA` (field `displayName`; kode internal dan kode di API tetap `USAHA`). Basic = paket baru `BASIC`. Starter, Growth, Pro tidak berubah dan tidak ditawarkan ke pendaftar baru. Tidak ada tenant yang dipindah.
- K2: kode fitur baru untuk modul yang sebelumnya tidak dikunci: `inv` (Inventori, bahan, stok), `mod` (modifier), `bal` (Neraca), `cash` (Hitung kas), `close` (Tutup periode), `buy` (Pembelian dan supplier), `asset` (Aset tetap), `loan` (Pinjaman), `equity` (Modal pemilik), `audit` (Jejak audit), `multi` (multi-usaha), `backup` (ekspor lengkap JSON). Semua kode diberikan ke Starter, Growth, Pro, dan Usaha; hanya Basic yang tidak memilikinya. Kode yang sudah ada (`hpp`, `qr`, `kds`, `web`, `crm`, `exp`) tidak berubah per paket.
- K3: HPP manual: kolom `products.cost_price` (integer Rupiah, boleh kosong, >= 0). `orders.hpp_amount` = jumlah qty x cost_price saat konfirmasi (snapshot; mengubah HPP produk tidak mengubah pesanan lama). Produk tanpa HPP -> 0 dan peringatan (Laba Rugi: jumlah pesanan tanpa HPP; Beranda Basic: "Produk belum punya HPP"). Di Expert, HPP tetap dari resep; cost_price hanya cadangan untuk produk tanpa resep.
- K4: isi Basic dan pengecualiannya (di bawah). Kategori biaya `BELANJA_BAHAN` hanya untuk paket tanpa Pembelian (Basic): masuk Arus Kas, tidak masuk Laba Rugi; paket dengan Pembelian menolak kategori ini (400). Arus Kas Basic hanya arus kas bersih periode, tanpa saldo awal dan akhir.
- K5: jalur password tetap. Wizard: Langkah 1 dari 3 Akun, Langkah 2 dari 3 Data usaha, Langkah 3 dari 3 Pilih paket.
- K6: batas Basic: staf, produk, dan bahan tanpa batas (`BASIC_MAX_STAFF`, `BASIC_MAX_PRODUCTS`, `BASIC_MAX_INGREDIENTS` = null). Menunggu keputusan final pemilik.
- K7: harga `PLAN_PRICE_BASIC` = 50.000 dan `PLAN_PRICE_USAHA` = 50.000 per usaha per bulan (konstanta terpisah). Landing menampilkan dua kartu dari konfigurasi. Tanda "ISI SENDIRI" (status PPN) tetap sampai disetujui pemilik.
- Modifier tidak ada di Basic: Kasir tanpa pemilih modifier, form produk tanpa bagian modifier, endpoint modifier 402. Data modifier tidak dihapus; saat turun paket modifier disembunyikan, pesanan lama tetap menampilkannya di riwayat dan struk ulang (nama modifier disimpan di baris pesanan).
- Biaya operasional ada di Basic.

## Isi paket

- Basic (`BASIC`, Rp50.000/usaha/bulan, 1 outlet, staf/produk tanpa batas, fitur `kds`): Beranda (produk belum punya HPP, tanpa Omset semua usaha), Kasir, struk, Pesanan, Dapur (KDS), Produk (kategori, menu, harga jual, HPP manual, margin), Laporan (ringkasan, penjualan per kanal, terlaris), Keuangan (Laba Rugi, Arus Kas, Biaya operasional), Tagihan, Pengaturan.
- Tidak ada di Basic: Inventori, Resep, modifier, Meja dan QR, Website, CRM, Neraca, Pembelian dan supplier, Pinjaman, Aset tetap, Modal pemilik, Hitung kas, Tutup periode, tampilan Jejak audit, multi-usaha, ekspor lengkap.
- Expert (`USAHA`, Rp50.000/usaha/bulan, outlet 100, staf/produk tanpa batas): semua fitur.

## Endpoint terbatas per paket

Daftar tunggal: `apps/api/src/lib/feature-routes.ts`, dipasang sesudah autentikasi; paket tanpa fiturnya mendapat 402 `fitur_tidak_tersedia`.

- `inv`: `/ingredients*`, `/stock-movements`, `/reports/waste`, `/reports/ingredient-usage`, `/reports/stock-reconciliation`, `/reports/ingredient-cost-audit`, `/reports/hpp-backfill/*`
- `mod`: `/modifiers*`, `PUT /products/:id/modifiers`, `POST /orders` dengan `modifierIds`
- `qr`: `/tables*` (gerbang lama), `/service-requests*`, rute publik QR
- `web`: rute publik pesanan website (gerbang lama)
- `hpp`: `/products/:id/hpp`, `/products/:id/capacity`, `PUT /products/:id/recipe`, `POST /products` dengan resep (gerbang lama)
- `bal`: `GET /reports/financial?asOf=` (tanpa `asOf`, Basic menerima Laba Rugi dan Arus Kas dengan `balance: null`)
- `buy`: `/suppliers*`, `/purchases*`
- `cash`: `/cash-counts*`; `close`: `/period-closes*`; `asset`: `/fixed-assets*`; `loan`: `/loans*`; `equity`: `/equity*`; `audit`: `/audit-logs`; `multi`: `/dashboard/businesses`
- `backup`: tidak ada endpoint khusus; tombol ekspor JSON di Pengaturan disembunyikan.

Dashboard memakai satu hook `useEntitlements`; menu, tombol, dan halaman di luar paket disembunyikan untuk semua peran dan endpoint-nya tidak dipanggil (halaman terkunci menunggu entitlements sebelum dirender).

## Ganti paket

Pemilik mengganti Basic <-> Expert di Tagihan (`POST /billing/plan {plan}`): berlaku segera, tanpa prorata, audit "Paket diganti dari X ke Y". Turun paket tidak menghapus data; modul di luar paket hanya disembunyikan. Penambahan di atas batas paket ditolak 402 `batas_paket_tercapai`.
