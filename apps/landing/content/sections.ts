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
      rows: [
        { name: 'Susu segar', left: '3 L', level: 0.12, low: true },
        { name: 'Biji kopi', left: '2,4 kg', level: 0.58, low: false },
        { name: 'Gula aren', left: '1,8 kg', level: 0.44, low: false },
      ],
    },
    hpp: {
      title: 'Resep dan HPP per menu',
      body: 'Biaya bahan dihitung dari resep, jadi margin tiap menu terlihat sebelum harga ditetapkan.',
      menu: 'Caramel Latte',
      lines: [
        { label: 'Harga jual', value: 'Rp30.000' },
        { label: 'HPP dari resep', value: 'Rp9.400' },
      ],
      margin: '69%',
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
      roles: ['Pemilik', 'Manajer', 'Kasir', 'Dapur'],
    },
  },
  illustrationNote: 'Ilustrasi tampilan; angka hanya contoh.',
} as const;

export const problemsContent = {
  label: 'Masalah',
  title: 'Masalah yang sering terlewat, dan jawabannya.',
  items: [
    {
      problem: 'Stok menipis tanpa ketahuan',
      body: 'Bahan terpakai tapi tidak tercatat. Baru sadar saat habis di jam ramai.',
      answer: 'Stok berkurang otomatis dari resep',
    },
    {
      problem: 'Margin tak jelas',
      body: 'Harga jual ditentukan dari perkiraan, bukan dari biaya bahan per menu.',
      answer: 'HPP per menu dihitung dari resep',
    },
    {
      problem: 'Laporan serba manual',
      body: 'Laba rugi dan arus kas disusun dari catatan yang terpisah-pisah.',
      answer: 'Laporan tersusun dari transaksi',
    },
  ],
} as const;

export const statsContent = {
  title: 'Mulai tanpa risiko.',
  lede: 'Angka di bawah diambil langsung dari konfigurasi paket, bukan klaim pemasaran.',
} as const;

export const stepsContent = {
  label: 'Cara mulai',
  title: 'Siap jualan dalam satu sore.',
  items: [
    { title: 'Daftar', body: 'Buat akun dengan email, pilih paket, dan dapatkan alamat toko sendiri.' },
    { title: 'Isi menu dan bahan', body: 'Masukkan menu, resep, dan stok awal. HPP langsung terhitung.' },
    { title: 'Mulai jualan', body: 'Buka kasir di tablet atau laptop, staf masuk dengan PIN masing-masing.' },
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
