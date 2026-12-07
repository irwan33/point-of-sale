export const heroContent = {
  brand: 'UbyKasir',
  brandNote: 'POS & manajemen kafe',
  headerCta: 'Minta demo',
  navLabel: 'Navigasi utama',
  menuOpen: 'Buka menu',
  menuClose: 'Tutup menu',
  login: { label: 'Masuk', href: 'https://app.lokadigital.com/login' },
  signupLabel: 'Daftar',
  demo: { label: 'Minta demo', href: 'https://wa.me/NOMOR_TELEPON' },
  nav: [
    { label: 'Fitur', href: '#fitur' },
    { label: 'Harga', href: '#harga' },
    { label: 'FAQ', href: '#faq' },
    { label: 'Kontak', href: '#kontak' },
  ],
  eyebrow: 'Untuk pemilik kafe di Indonesia',
  titleLines: ['Kasir yang rapi.', 'Stok yang jelas.', 'Untung yang terbaca.'],
  lede: 'UbyKasir menyatukan kasir, inventori, resep, HPP, dan laporan keuangan. Satu alur kerja untuk melihat apa yang terjual, bahan yang terpakai, dan angka yang tersisa.',
  primaryCta: {
    label: 'Coba trial',
    href: 'mailto:?subject=Trial%20UbyKasir',
  },
  secondaryCta: {
    label: 'Minta demo',
    href: 'mailto:?subject=Demo%20UbyKasir',
  },
  visual: {
    image: '/landing/pos-menu.webp',
    alt: 'Katalog menu di kasir UbyKasir: kartu produk dengan foto dan harga.',
    label: 'Tampilan kasir UbyKasir',
  },
  moreLabel: 'Ingin tahu lebih dulu?',
  statsLabel: 'UbyKasir dalam angka',
  // Angka statistik dihitung dari konfigurasi paket (packages/shared), bukan klaim pemasaran.
  stats: {
    trial: 'Hari trial gratis',
    price: 'Per usaha per bulan',
    plans: 'Pilihan paket',
    outlets: 'Outlet di paket Expert',
  },
  masalah: {
    label: 'Masalah',
    index: '02',
    title: 'Kalau catatan tercecer, keputusan ikut tertunda.',
    lede: 'Tiga hal ini sering muncul bersamaan di balik meja kasir. Bukan karena timnya kurang teliti, tetapi karena datanya tersimpan di tempat berbeda.',
    items: [
      {
        index: '01',
        title: 'Stok tidak sinkron',
        body: 'Bahan masuk dan bahan terpakai dicatat di meja yang berbeda. Selisihnya baru terlihat saat stok menipis atau habis.',
      },
      {
        index: '02',
        title: 'HPP dan harga tidak terhubung',
        body: 'Resep, biaya bahan, dan harga jual disimpan terpisah. Akibatnya margin per menu sulit dibaca saat harga bahan berubah.',
      },
      {
        index: '03',
        title: 'Laporan menunggu tutup buku',
        body: 'Pesanan, pembelian, beban, dan kas direkap manual. Pemilik baru tahu angka akhir setelah pekerjaan harian selesai.',
      },
    ],
  },
  placeholders: [
    'Ganti screenshot kasir bila memakai data tenant sendiri.',
    'Konfirmasi tujuan CTA trial/demo sebelum publikasi.',
  ],
} as const;
