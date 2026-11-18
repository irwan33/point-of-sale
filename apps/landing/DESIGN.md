# LOKA Landing Design Specification

Dokumen ini adalah acuan semua tugas landing berikutnya di `apps/landing`.
Spesifikasi ini menggantikan arah visual lama (krem dan terakota).

## Gaya Umum

- Bersih, modern, dan banyak ruang putih.
- Sudut sangat membulat: kartu 24–32px, tombol berbentuk pill.
- Kartu memakai warna pastel; satu aksen oranye.
- Dua seksi gelap besar: hero dan CTA akhir.
- Font sans geometris: Plus Jakarta Sans atau Manrope, self-host dan subset.
- Judul besar berbobot medium dengan letter-spacing sedikit rapat.

## Token Warna

Simpan sebagai CSS variables.

- Dark: `#17171A`
- Putih: `#FFFFFF`
- Abu kartu: `#F4F4F2`
- Oranye aksen: `#FF5A1F` untuk latar tombol; teks di atasnya memakai dark.
- Oranye gelap: `#C93A0A` untuk teks oranye di latar putih atau latar tombol dengan teks putih.
- Hijau pastel: `#E6F2D8`
- Biru pastel: `#DDE9FB`
- Lavender pastel: `#E6E0F8`
- Peach pastel: `#FDEBDD`

Aturan kontras:

- Teks biasa minimal 4,5:1.
- Oranye terang `#FF5A1F` tidak boleh menjadi teks di atas putih.
- Gunakan oranye gelap `#C93A0A` untuk teks oranye pada latar putih.

### Token Lama yang Diganti

Token lama tetap ada di implementasi sampai tugas migrasi dilakukan; dokumen ini tidak menghapus file atau kode apa pun.

- `--paper #F6EFE3` diganti putih `#FFFFFF`.
- `--paper-deep #ECE1D1` diganti abu kartu `#F4F4F2`.
- `--ink #211A15` diganti dark `#17171A`.
- `--muted #65594E` diganti turunan abu dari dark; nilai final harus diuji kontras.
- `--accent #AE3D25` diganti oranye aksen `#FF5A1F` untuk latar tombol.
- `--accent-dark #7C2918` diganti oranye gelap `#C93A0A` untuk teks oranye di latar terang.
- `--lime #C9D79B` diganti pastel hijau `#E6F2D8`.
- `--line rgba(33, 26, 21, 0.18)` diganti garis netral tipis di atas putih/abu.
- Display serif Fraunces diganti Plus Jakarta Sans atau Manrope.
- Arah editorial krem/terakota, tekstur kertas, benang merah, marquee, dan chip melayang diganti komposisi bersih, bento, dan kartu pastel.
- Radius kartu lama 16px dan tombol lama diganti kartu 24–32px dan tombol pill.

### Hasil Hitung Kontras

Dihitung dengan rumus kontras WCAG pada pasangan teks/latar berikut.

- Putih di dark: 17,89:1 — LULUS.
- Dark di putih: 17,89:1 — LULUS.
- Dark di abu kartu: 16,24:1 — LULUS.
- Dark di oranye terang: 5,74:1 — LULUS.
- Putih di oranye terang: 3,12:1 — GAGAL, jangan dipakai untuk teks biasa.
- Oranye gelap di putih: 5,13:1 — LULUS.
- Oranye terang di putih: 3,12:1 — GAGAL, gunakan oranye gelap.
- Putih di oranye gelap: 5,13:1 — LULUS.
- Dark di hijau pastel: 15,38:1 — LULUS.
- Dark di biru pastel: 14,59:1 — LULUS.
- Dark di lavender pastel: 13,96:1 — LULUS.
- Dark di peach pastel: 15,42:1 — LULUS.
- Oranye gelap di abu kartu: 4,66:1 — LULUS.
- Oranye terang di dark: 5,74:1 — LULUS.

## Bagian Halaman (Urut)

### 1. Navbar

- Logo di kiri.
- Menu tengah berbentuk pill: Beranda, Fitur, Harga, FAQ, Kontak.
- Item aktif berlatar gelap dengan tulisan putih.
- Kanan: tombol outline oranye “Masuk” menuju login aplikasi.
- Mobile: hamburger.

### 2. Hero

- Dua kolom di desktop, bertumpuk di mobile.
- Kiri: kartu gelap besar membulat berisi label kecil, judul besar putih maksimal tiga baris, tombol pill oranye “Minta demo” dengan ikon panah dalam lingkaran, mockup tablet berisi screenshot aplikasi yang terpotong di tepi bawah kartu, dan garis lengkung tipis dekoratif di latar.
- Kanan: grid bento empat kartu.
  - Kartu biru muda berisi grafik batang penjualan berbentuk SVG dengan label “Contoh data”.
  - Dua kartu kecil bersisian: satu lavender dan satu gelap, masing-masing satu manfaat nyata tanpa angka karangan, misalnya “HPP per menu” dan “Stok berkurang otomatis”.
  - Kartu peach berisi satu manfaat inti.
- Bukan testimoni.

### 3. Strip Kepercayaan

- Dilewati karena belum ada klien.
- Boleh satu baris teks “Dibuat untuk kafe, warung kopi, dan restoran kecil” tanpa logo atau angka.

### 4. Fitur

- Judul besar di kiri-atas.
- Tiga baris kartu abu muda membulat, gambar bergantian kiri dan kanan.
- Setiap kartu berisi screenshot dalam bingkai perangkat CSS, judul, dua kalimat deskripsi, tombol oranye “Minta demo”, dan tombol outline “Selengkapnya”.
- Isi:
  1. Laporan keuangan dan dashboard.
  2. Inventori, resep, dan HPP.
  3. Kasir dan pesanan.

### 5. Harga

- Judul “Paket untuk usaha Anda”.
- Tabel perbandingan: kolom label di kiri, tiga kolom paket.
- Header kolom berpastel hijau, biru, dan lavender, membulat.
- Lencana “Pilihan terbaik” di satu kolom; paket mana: ISI SENDIRI.
- Harga besar “Rp ISI SENDIRI /bulan”.
- Baris fitur memakai ikon centang bulat atau tanda strip, disertai teks alternatif “termasuk” atau “tidak termasuk”.
- Fitur diambil dari konfigurasi paket asli, bukan daftar manual.
- Toggle bulanan/tahunan ditahan sampai penagihan tahunan tersedia.
- Mobile: tabel dapat digulir di dalam kontainernya sendiri; halaman tidak melebar.

### 6. Mudah di Genggaman

- Judul dan deskripsi.
- Grid ikon 2×3 berisi hanya manfaat yang terbukti:
  1. Stok berkurang otomatis dari resep.
  2. Hak akses per peran.
  3. HPP per menu.
  4. Laporan keuangan.
  5. Penutupan periode.
  6. Backup.
- Kolom kanan berisi kartu testimoni pastel hijau, biru, dan peach.
- Kartu testimoni hanya dirender jika array testimoni di file konten terisi. Selama kosong, kolom disembunyikan.

### 7. FAQ

- Judul di kiri.
- Tab kategori vertikal: Umum, Harga, Data dan keamanan, Lainnya.
- Akordeon di kanan.
- Pertanyaan terbuka berwarna oranye gelap dengan ikon minus; pertanyaan lain ikon plus.
- Akordeon memakai elemen button dengan `aria-expanded` dan `aria-controls`.
- Kolom pencarian dilewati dulu.

### 8. CTA Akhir

- Kartu gelap besar.
- Judul di tengah.
- Tombol oranye.
- Mockup laptop.
- Di bawahnya blok “Jangan lewatkan…” dengan tombol WhatsApp.
- Formulir email hanya ditambahkan jika ada tempat menyimpannya.
- Footer berisi logo, tautan, ikon sosial yang benar-benar ada, dan hak cipta.

## Gerak

- Reveal halus saat scroll.
- Hover pada tombol.
- Semua animasi dimatikan pada `prefers-reduced-motion`.
- Tidak boleh ada gerak dekoratif yang menghalangi konten atau menyebabkan layout shift.

## Aturan Konten

- Semua teks berada di file konten.
- Tanpa testimoni, statistik, logo klien, atau penghargaan karangan.
- Konten yang belum diketahui diberi tanda “ISI SENDIRI”.
- Hanya fitur yang benar-benar ada di aplikasi dan sesuai konfigurasi paket.
- Gambar produk memakai screenshot dari tenant demo dengan data fiktif yang masuk akal: resep lengkap dan HPP wajar.
- Jangan memakai data uji dengan margin kotor 85,5%.
- Jika screenshot belum tersedia, gunakan kotak placeholder berlabel “ISI SENDIRI: screenshot”.

## Aksesibilitas

- Navigasi keyboard penuh.
- Focus ring terlihat.
- Struktur heading benar, tanpa level yang melompat.
- Tabel semantik dengan `th scope`.
- Centang dan strip tidak dibedakan hanya dengan warna; sertakan teks alternatif.
- Kontras teks minimal 4,5:1.
- Animasi menghormati `prefers-reduced-motion`.
