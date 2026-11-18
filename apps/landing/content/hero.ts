export const heroContent = {
  brand: 'LOKA',
  brandNote: 'POS & manajemen kafe',
  headerCta: 'Minta demo',
  navLabel: 'Navigasi utama',
  menuOpen: 'Buka menu',
  menuClose: 'Tutup menu',
  login: { label: 'Masuk', href: 'https://app.lokadigital.com/login' },
  demo: { label: 'Minta demo', href: 'https://wa.me/NOMOR_TELEPON' },
  nav: [
    { label: 'Fitur', href: '#fitur' },
    { label: 'Harga', href: '#harga' },
    { label: 'FAQ', href: '#faq' },
    { label: 'Kontak', href: '#kontak' },
  ],
  eyebrow: 'Untuk pemilik kafe di Indonesia',
  titleLines: ['Kasir yang rapi.', 'Stok yang jelas.', 'Untung yang terbaca.'],
  lede: 'LOKA menyatukan kasir, inventori, resep, HPP, dan laporan keuangan. Satu alur kerja untuk melihat apa yang terjual, bahan yang terpakai, dan angka yang tersisa.',
  primaryCta: {
    label: 'Coba trial',
    href: 'mailto:?subject=Trial%20LOKA',
  },
  secondaryCta: {
    label: 'Minta demo',
    href: 'mailto:?subject=Demo%20LOKA',
  },
  meta: ['LOKA untuk kafe di Indonesia.'],
  visual: {
    image: '/landing/pos.webp',
    alt: 'Tampilan kasir LOKA dengan katalog produk, keranjang, dan ringkasan pesanan.',
    label: 'Tampilan kasir LOKA',
    pathLabel: 'Alur kerja',
    path: ['Kasir', 'Inventori', 'Resep & HPP', 'Laporan'],
    stamp: 'LOKA / POS',
    caption: 'Dirancang untuk meja kasir dan pemilik yang ingin melihat angka tanpa menunggu tutup buku.',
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
