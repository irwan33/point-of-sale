// Isi bagian landing selain hero dan harga. Semua klaim harus sesuai fitur yang benar-benar ada.
export const segmentsContent = {
  label: 'Cocok untuk',
  items: ['Kedai kopi', 'Restoran', 'Bakery', 'Warung makan', 'Food court', 'Cloud kitchen'],
} as const;

export const featuresContent = {
  label: 'Fitur',
  title: 'Satu aplikasi untuk seluruh operasional kafe.',
  lede: 'Dari pesanan pertama sampai tutup buku. Pakai seperlunya hari ini, tambah fitur saat usaha bertumbuh.',
  cards: {
    pos: {
      title: 'Kasir dan layar dapur',
      body: 'Pesanan masuk dari kasir langsung tampil di dapur. Modifier, catatan, dan status pesanan tercatat rapi.',
    },
    stock: {
      title: 'Stok bahan otomatis',
      body: 'Setiap menu terjual mengurangi bahan sesuai resep. Peringatan muncul sebelum bahan habis.',
    },
    hpp: {
      title: 'Resep dan HPP per menu',
      body: 'Biaya bahan dihitung dari resep, jadi margin tiap menu terlihat sebelum harga ditetapkan.',
    },
    reports: {
      title: 'Laporan keuangan dari transaksi',
      body: 'Laba rugi, arus kas, neraca, dan biaya operasional tersusun dari data harian, tanpa rekap manual.',
    },
    qr: {
      title: 'QR meja dan website toko',
      body: 'Pelanggan memesan dari meja lewat QR atau dari website toko di alamat Anda sendiri.',
    },
    team: {
      title: 'Staf, peran, dan multi-outlet',
      body: 'Setiap staf masuk dengan PIN sesuai perannya. Kelola beberapa outlet dan usaha dari satu akun.',
    },
  },
  link: { label: 'Lihat harga', href: '#harga' },
} as const;

export const stepsContent = {
  label: 'Cara kerja',
  title: 'Siap jualan dalam satu sore.',
  lede: 'Daftar, isi menu dan bahan, lalu buka kasir di tablet atau laptop. Staf langsung bisa melayani dengan PIN masing-masing.',
  // Tangkapan layar asli di ukuran ponsel (390x802): /daftar, Produk baru di kopisore, PIN staf.
  screens: [
    { src: '/landing/step-daftar.webp', alt: 'Halaman Daftar Akun UbyKasir: email dan password.' },
    { src: '/landing/step-addproduct.webp', alt: 'Formulir Produk baru: nama, harga, kategori, deskripsi, dan gambar.' },
    { src: '/landing/step-pin.webp', alt: 'Staf masuk dengan PIN 4 digit di layar kasir.' },
  ],
  items: [
    { title: 'Daftar', body: 'Buat akun dengan email, pilih paket, dan dapatkan alamat toko sendiri.' },
    { title: 'Isi menu dan bahan', body: 'Masukkan menu, resep, dan stok awal. HPP langsung terhitung.' },
    { title: 'Mulai jualan', body: 'Buka kasir di tablet atau laptop, staf masuk dengan PIN masing-masing.' },
  ],
} as const;

// Testimoni wajib diganti kutipan pelanggan asli (keputusan pemilik 2026-12-28); ISI SENDIRI menahan build LANDING_STRICT.
export const testimonialsContent = {
  // Disembunyikan sampai pemilik mengirim 3 testimoni asli (keputusan pemilik 2026-12-28).
  show: false,
  label: 'Kata pemilik usaha',
  title: 'Dipakai pemilik kafe dan F&B.',
  items: [
    { quote: 'ISI SENDIRI: kutipan pelanggan pertama.', name: 'ISI SENDIRI', business: 'Nama usaha, kota' },
    { quote: 'ISI SENDIRI: kutipan pelanggan kedua.', name: 'ISI SENDIRI', business: 'Nama usaha, kota' },
    { quote: 'ISI SENDIRI: kutipan pelanggan ketiga.', name: 'ISI SENDIRI', business: 'Nama usaha, kota' },
  ],
} as const;

export const faqContent = {
  label: 'FAQ',
  title: 'Pertanyaan yang sering diajukan.',
  items: [
    {
      q: 'Apakah ada biaya di awal?',
      a: 'Tidak. Setiap paket dimulai dengan trial gratis tanpa kartu kredit. Setelah trial, tagihan dibuat bulanan per usaha.',
    },
    {
      q: 'Bagaimana cara membayar langganan?',
      a: 'Transfer ke rekening yang tertera di tagihan, lalu unggah bukti transfer di menu Tagihan. Langganan aktif setelah pembayaran diverifikasi.',
    },
    {
      q: 'Perangkat apa yang dibutuhkan?',
      a: 'Cukup peramban di laptop, tablet, atau ponsel yang terhubung ke internet. Tidak perlu memasang aplikasi.',
    },
    {
      q: 'Bisakah saya ganti paket?',
      a: 'Bisa. Paket dapat diganti kapan saja dari menu Tagihan.',
    },
    {
      q: 'Apakah data toko saya aman?',
      a: 'Koneksi dienkripsi (HTTPS), data setiap toko dipisahkan, dan staf masuk dengan PIN sesuai perannya. Detailnya ada di Kebijakan Privasi.',
    },
  ],
} as const;
