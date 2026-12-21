# Changelog

Perubahan yang terlihat oleh pengguna. Detail teknis, bukti tes, dan keputusan desain ada di `docs/progress.md`.

## 2026-12-20

Migrasi database baru (jalankan `prisma migrate deploy` sebelum aplikasi baru jalan):
`20261215100000_online_food_orders`, `20261217100000_compliment_payment`,
`20261217110000_outlet_closed`, `20261220100000_product_stock_qty`.

### Kasir
- Tipe pesanan **Online Food** dengan pilihan platform GoFood, GrabFood, atau ShopeeFood.
- Ringkasan, diskon, dan catatan pesanan pindah ke popup **Lanjut ke pembayaran**. Tampilan popup diperbarui: badge tipe pesanan/meja, ikon per metode, dan metode terpilih ditandai centang.
- Metode pembayaran **Komplimen**: gratis 100%, stok dan HPP tetap tercatat, alasan wajib diisi. Mati secara default; nyalakan per toko di Pengaturan.

### Pesanan
- Item di **Rincian Item** bisa diubah (jumlah, catatan) atau dihapus lewat popup, dengan alasan wajib. Stok selalu dikembalikan. Pesanan lunas hanya bisa dikurangi, dan selisihnya direfund ke metode bayar asal.
- Kasir kini boleh melakukan refund.

### Laporan
- Menu Laporan membuka **Closing Harian Penjualan**: total per metode bayar, tabel penjualan per item per metode, dan hitung laci. Laporan lama ada di "Laporan periode".
- **Cetak Rekap** mencetak struk "Laporan Tutup Kasir", termasuk produk terjual per kategori.
- Kasir bisa membuka menu Laporan.
- Tombol **Buka/Tutup Outlet** (pemilik, manajer, kasir). Saat outlet tutup, pemesanan dari kasir, QR meja, dan website dihentikan; pesanan yang sudah ada tetap bisa diproses dan dibayar.

### Produk & HPP
- Paket Basic: **QTY jual per produk** wajib diisi. QTY berkurang saat terjual dan kembali saat batal atau item dikurangi; kosong atau 0 berarti Habis. **Perhatian:** produk Basic yang sudah ada berstatus Habis sampai QTY-nya diisi.
- Tombol HPP diganti **Edit**: nama, harga, kategori, deskripsi, gambar, HPP, dan QTY.
- Tombol **Hapus** produk. Produk dinonaktifkan dan disembunyikan; riwayat pesanan tetap aman.

### Admin
- Daftar tenant: **Info** (nama usaha, email, alamat) dan **Hapus tenant** permanen dengan konfirmasi slug.

### Perbaikan
- Pengaturan: menyalakan/mematikan metode pembayaran tidak lagi gagal "Validasi input gagal".
- Pencocokan Kas: kas sistem memotong hari di tengah malam WIB, bukan UTC. Pembayaran pukul 00.00–07.00 WIB tidak lagi masuk ke hari sebelumnya.
- Data awal (seed): setoran persediaan awal memakai tanggal WIB, sehingga Neraca tetap seimbang setelah tengah malam.
