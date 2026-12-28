# UbyKasir Landing Design Specification

## ARAH VISUAL AKTIF (2026-12-28, menang atas semua bagian di bawah)

Tema pastel mengikuti referensi pemilik (aplikasi smart home dengan hero lavender-peach, mockup perangkat, kartu putih). Warna dan logo UbyKasir, huruf Space Grotesk tetap.

- Token di `app/globals.css`: latar `--paper` putih dan `--paper-soft` lavender sangat muda; teks `--text`/`--muted`; aksen teks `--accent-ink` (ungu tua); isian `--acid` (lavender), `--lime` (peach), `--accent` dan `--cta` (gradasi ungu). Isian tidak boleh jadi teks di latar terang (dijaga `scripts/check-contrast.mjs`). Pita gelap dihapus.
- Urutan bagian: navbar berkaca dengan tautan di tengah; hero (lencana trial, judul 3 baris, tombol gelap dan dua tombol putih, chip "Cocok untuk", kabut pastel, tablet miring berisi screenshot kasir, dua kartu melayang, dua busur gradasi); `#fitur` dua kolom: judul kiri, grid 3x2 kartu ikon kanan; `#cara-kerja` latar lavender: langkah bernomor kiri, tiga screenshot asli ukuran ponsel kanan (Daftar, Produk baru, PIN staf); `#testimoni` tiga kartu kutipan; `#harga`; `#faq`; footer.
- Dihapus: pita Masalah, statistik paket, banner ajakan penutup, ilustrasi fitur lama.
- Testimoni: keputusan pemilik 2026-12-28, slot `ISI SENDIRI` di `content/sections.ts` (`testimonialsContent`) wajib diganti kutipan pelanggan asli sebelum rilis; build dengan `LANDING_STRICT=1` gagal selama masih ada. Tetap tanpa angka pengguna, logo klien, atau rating karangan.
- Animasi: kabut hero bergeser pelan dan kartu melayang; keduanya mati pada `prefers-reduced-motion`.

## RIWAYAT (2026-12-10): tema terang hijau

Tema terang mengikuti struktur referensi pemilik (situs SaaS dengan hero bergradasi miring), memakai warna dan konten UbyKasir sendiri. Satu file gaya `app/landing.module.css` (navbar ikut di sini), footer di `app/footer.module.css`, token di `app/globals.css`.

- Token: latar `--paper` putih dan `--paper-soft`; teks `--text`/`--muted`; aksen teks `--accent-ink` (hijau tua). `--acid` dan `--lime` hanya isian, tidak boleh jadi teks di latar terang (dijaga `scripts/check-contrast.mjs`). Pita gelap memakai `--night`, `--night-card`, `--night-text`, `--night-muted`. Huruf Space Grotesk untuk semua judul.
- Urutan bagian: navbar lengket berkaca; hero (lencana trial, judul 3 baris, tombol gelap, gradasi miring hijau-kuning-oranye, bingkai peramban berisi screenshot kasir dengan dua kartu melayang); pita "Cocok untuk"; `#fitur` grid 6 kartu (2 kartu lebar) dengan ilustrasi HTML/SVG di `components/mockups.tsx`; `#masalah` pita gelap 3 kartu masalah dan jawabannya; statistik dari konfigurasi paket; 3 langkah mulai; `#harga` dua kartu (Expert harga coret dan bingkai bergaris); `#faq` akordeon `details`; banner ajakan; footer terang `#kontak` (kolom merek + Produk, Info, Kontak).
- Angka statistik wajib dari `@pos/shared`. Angka di ilustrasi fitur hanya contoh dan diberi catatan. Tanpa testimoni, logo klien, atau klaim fitur yang belum ada.
- Animasi: gradasi hero bergeser pelan dan kartu melayang; keduanya mati pada `prefers-reduced-motion`.

## RIWAYAT (2026-12-07): tema gelap

Latar gelap terbelah, panel kaca zaitun, bingkai lingkaran. Digantikan tema terang di atas.

## RIWAYAT: Neo-Brutalist Acid

Dokumen ini menjadi acuan semua tugas landing berikutnya di `apps/landing`.
Spesifikasi ini menggantikan arah visual sebelumnya: krem-terakota dan dark-oranye.

## PENYESUAIAN (Menang Jika Bertabrakan)

### Konten

Produk adalah SaaS kasir, stok, resep dan HPP, serta laporan keuangan untuk kafe dan F&B Indonesia. Bukan toko merchandise.

Pemetaan bagian:

- Navbar: logo, tautan Fitur, Harga, FAQ, Kontak, tombol “Masuk”, dan tombol “Minta demo”.
- Hero: judul pendek dari `apps/landing/content/hero.ts`; sticker “Untuk kafe dan F&B”; kartu gambar berisi screenshot tenant demo dengan data fiktif; kartu melayang berisi satu manfaat nyata dan diberi label “Contoh data” jika memuat angka.
- Marquee: hanya manfaat yang terbukti — stok berkurang otomatis, HPP per menu, laporan keuangan, hak akses per peran, backup. Bukan statistik karangan.
- Bento “kategori” diganti bento FITUR: kartu besar 2×2 gelap untuk Laporan keuangan, dua kartu 1×1 untuk Inventori dan resep serta Kasir dan pesanan. Hanya fitur yang ada.
- “NEW DROPS” diganti “PAKET”: kartu lebar 320px berisi paket dari konfigurasi paket asli; scroll horizontal di ponsel dengan scroll-snap, wilayah dapat difokuskan dengan keyboard, tombol panah memakai `aria-controls`; tiga kolom di desktop. Hapus keadaan “Sold Out”. Harga memakai “Rp ISI SENDIRI”.
- Tambahkan FAQ dengan gaya yang sama: akordeon memakai button dengan `aria-expanded` dan `aria-controls`, border 2px, bayangan keras.
- Footer: tiga kolom Produk, Info, dan Kontak. Hapus formulir newsletter sampai ada tempat penyimpanan data dan persetujuan privasi; ganti dengan tombol WhatsApp menggunakan `NOMOR_TELEPON`.
- Tanpa testimoni, statistik, logo klien, penghargaan, atau klaim fitur yang belum ada. Teks yang tidak diketahui diberi tanda “ISI SENDIRI”.

### Tipografi

- Dela Gothic One hanya untuk judul pendek, maksimal sekitar lima kata per baris.
- Teks isi: Space Grotesk.
- Label kecil: satu font monospace, Space Mono.
- Semua font self-host dan di-subset.
- Judul hero memakai `clamp()`, contoh `clamp(2.75rem, 9vw, 8rem)`, dan `overflow-wrap` aktif.

Font yang dipilih dan ukuran Latin subset aktual:

- Dela Gothic One 400: 13 KB.
- Space Grotesk variable 400–700: 22 KB.
- Space Mono 400: 9,2 KB.
- Space Mono 700: 9,3 KB.

### Warna dan Kontras

- Ink: `#09090B`
- Krem: `#F3EFE3`
- Acid: `#D2E823`
- Putih: `#FFFFFF`
- Abu kartu: `#E8E4D8`
- Teks redup: `#5C584E`
- Garis/border: `#09090B`

Aturan:

- Acid tidak boleh dipakai sebagai warna teks di atas krem.
- Acid hanya sebagai latar dengan teks `#09090B`.
- Teks redup yang lulus minimal 4,5:1 di atas krem adalah `#5C584E`.

Hasil hitung kontras:

- Ink di krem: 17,31:1 — LULUS.
- Krem di ink: 17,31:1 — LULUS.
- Ink di acid: 14,50:1 — LULUS.
- Acid di ink: 14,50:1 — LULUS.
- Acid di krem: 1,19:1 — GAGAL, jangan dipakai sebagai teks.
- Acid di putih: 1,37:1 — GAGAL, jangan dipakai sebagai teks.
- Putih di acid: 1,37:1 — GAGAL.
- Krem di acid: 1,19:1 — GAGAL.
- Ink di putih: 19,90:1 — LULUS.
- Muted di krem: 6,17:1 — LULUS.
- Muted di putih: 7,09:1 — LULUS.
- Ink di abu kartu: 15,65:1 — LULUS.
- Muted di abu kartu: 5,58:1 — LULUS.
- Putih di ink: 19,90:1 — LULUS.

### Gerak dan Interaksi

- Semua animasi glitch, marquee, melayang, reveal, dan kursor mati pada `prefers-reduced-motion: reduce`.
- Glitch hanya pada judul tampilan, bukan paragraf.
- Marquee memiliki tombol jeda yang dapat dioperasikan keyboard, berhenti saat hover dan fokus, serta menampilkan teks statis pada reduced-motion.
- Kursor kustom hanya jika `(hover: hover)`, `(pointer: fine)`, dan tanpa reduced-motion; elemen `aria-hidden`, `pointer-events: none`, kursor asli tetap terlihat.
- Overlay noise SVG 3%: `aria-hidden`, `pointer-events: none`.

### Aksesibilitas

- Focus ring jelas: outline 3px `#09090B` dengan offset yang terlihat di atas acid dan krem.
- Navigasi keyboard penuh.
- Heading berurutan.
- Tabel semantik.
- Centang dan strip tidak dibedakan hanya dengan warna.

### Aturan Teknis

- Tidak ada scroll horizontal halaman pada 360px dan 1280px, kecuali di dalam kontainer scroll berlabel.
- Border 2px pada semua elemen interaktif.
- Bayangan tanpa blur.
- Radius maksimal 32px.

## SPESIFIKASI ASLI

### Konsep

Landing UbyKasir adalah “acid zine untuk operasional kafe”: komposisi neo-brutalis yang tegas, blok warna acid, border hitam, bayangan keras, dan tipografi besar. Kesan utama: cepat, jujur, dan mudah dipindai, bukan dashboard korporat yang lembut.

Satu signature moment: marquee manfaat yang dapat dijeda, dipadukan glitch singkat pada judul tampilan. Semua efek lain mendukung hierarki dan tidak boleh mengalahkan keterbacaan.

### Prinsip Visual

- Latar utama krem `#F3EFE3`.
- Blok gelap memakai ink `#09090B` dengan teks krem atau putih.
- Acid `#D2E823` menjadi penanda aksi dan bidang energi, bukan warna teks di atas krem.
- Border 2px ink pada kartu, tombol, input, tabel, dan elemen interaktif.
- Bayangan keras offset tanpa blur.
- Radius maksimal 32px; tombol berbentuk pill.
- Grid 12 kolom di desktop, 4 kolom di mobile, gutter fluid.
- Ruang putih cukup; neo-brutalis tetap harus rapi, bukan padat tanpa hierarki.

### Tipografi

- Display: Dela Gothic One untuk judul pendek dan angka besar.
- Body/UI: Space Grotesk untuk paragraf, label, tombol, dan navigasi.
- Label kecil: Space Mono untuk metadata, kategori, nomor, dan status.
- Hierarki maksimal tiga tingkat dalam satu viewport.
- Judul memakai tracking sedikit rapat; body memiliki measure 60–75 karakter.
- Tidak memakai font display untuk paragraf panjang.

### Navbar

- Logo di kiri.
- Tautan Fitur, Harga, FAQ, Kontak.
- Tombol “Masuk” dan “Minta demo” di kanan.
- Mobile memakai hamburger; panel menu dapat ditutup dengan Escape dan fokus kembali ke tombol.
- Item aktif ditandai warna/permukaan, bukan hanya warna teks.

### Hero

- Dua kolom di desktop, bertumpuk di mobile.
- Kolom kiri berisi sticker “Untuk kafe dan F&B”, judul pendek, satu paragraf penjelas, dua CTA.
- Kolom kanan berisi kartu gambar screenshot tenant demo dengan data fiktif dan satu kartu melayang berisi manfaat nyata.
- Jika kartu melayang memuat angka, beri label “Contoh data”.
- Tidak ada testimoni atau angka performa yang tidak terverifikasi.

### Marquee

- Satu baris manfaat berulang: stok berkurang otomatis, HPP per menu, laporan keuangan, hak akses per peran, backup.
- Tombol jeda keyboard-accessible.
- Berhenti saat hover/fokus.
- Reduced-motion menampilkan daftar statis, bukan animasi.

### Bento Fitur

- Kartu besar 2×2 gelap: Laporan keuangan.
- Dua kartu 1×1: Inventori dan resep, Kasir dan pesanan.
- Isi hanya fitur yang benar-benar ada di aplikasi.
- Ikon dan label kecil memakai Space Mono; judul memakai Dela atau Space Grotesk sesuai hierarki.

### PAKET

- Data paket dan fitur berasal dari konfigurasi paket asli, bukan daftar manual.
- Tiga kolom di desktop; di ponsel menjadi carousel kartu 320px dengan scroll-snap.
- Wilayah carousel dapat difokuskan dengan keyboard dan tombol panah memakai `aria-controls`.
- Tidak ada keadaan “Sold Out”.
- Harga tampil “Rp ISI SENDIRI /bulan”.
- Lencana pilihan terbaik hanya jika paketnya sudah ditentukan.
- Tidak ada diskon, label hemat, atau skema harga tahunan sampai penagihan tahunan tersedia.

### FAQ

- Akordeon dengan button, `aria-expanded`, dan `aria-controls`.
- Kategori vertikal di desktop dan dapat diakses dengan keyboard.
- Border 2px dan bayangan keras.
- Ikon plus/minus disertai status yang dapat dibaca screen reader.
- Tidak ada kolom pencarian pada fase ini.

### Footer

- Tiga kolom: Produk, Info, Kontak.
- Tombol WhatsApp memakai `NOMOR_TELEPON`.
- Tanpa formulir newsletter sampai penyimpanan data dan persetujuan privasi tersedia.
- Ikon sosial hanya jika akunnya benar-benar ada.
- Hak cipta dan tautan legal.

### Konten

- Semua teks berada di file konten.
- Tidak ada testimoni, statistik, logo klien, penghargaan, atau klaim fitur yang belum ada.
- Konten tidak diketahui diberi tanda “ISI SENDIRI”.
- Screenshot memakai tenant demo dengan data fiktif yang masuk akal; jangan memakai data uji dengan margin kotor 85,5%.
- Jika screenshot belum tersedia, gunakan placeholder “ISI SENDIRI: screenshot”.

### Aksesibilitas dan Performa

- Navigasi keyboard penuh dan focus ring jelas.
- Heading berurutan dan landmark benar.
- Kontras teks minimal 4,5:1.
- Tabel semantik dan status tidak hanya lewat warna.
- Animasi menghormati reduced-motion.
- Gambar WebP/AVIF dengan dimensi tetap, lazy-load di bawah fold.
- Tidak ada library animasi berat.

## Token Lama yang Akan Diganti

Token lama tetap dipakai kode saat ini dan tidak dihapus pada tugas dokumen ini.

Dari arah dark-oranye:

- `--dark #17171A` akan diganti ink `#09090B`.
- `--card #F4F4F2` akan diganti abu kartu `#E8E4D8` atau krem permukaan.
- `--accent #FF5A1F` akan diganti acid `#D2E823`.
- `--accent-dark #C93A0A` dan `--accent-text #C93A0A` akan dihapus setelah tidak dipakai.
- `--pastel-green #E6F2D8`, `--pastel-blue #DDE9FB`, `--pastel-lavender #E6E0F8`, `--pastel-peach #FDEBDD` akan dihapus setelah tidak dipakai.
- `--paper`/`--paper-deep`/`--ink`/`--muted`/`--line` akan dipetakan ulang ke krem, ink, muted `#5C584E`, dan border ink.
- Manrope akan diganti Dela Gothic One + Space Grotesk + Space Mono.

Dari arah krem-terakota yang lebih lama:

- `--paper #F6EFE3`, `--paper-deep #ECE1D1`, `--ink #211A15`, `--muted #65594E`, `--accent #AE3D25`, `--accent-dark #7C2918`, `--lime #C9D79B`.
- Font Fraunces, gaya serif editorial, tekstur kertas, dan komposisi krem-terakota.
- Token dan font ini hanya dihapus pada tugas implementasi jika sudah tidak dipakai komponen mana pun.
