export const heroContent = {
  brand: 'UbyKasir',
  brandNote: 'POS & manajemen kafe',
  navLabel: 'Navigasi utama',
  menuOpen: 'Buka menu',
  menuClose: 'Tutup menu',
  login: { label: 'Masuk', href: '/masuk' },
  signupLabel: 'Daftar',
  demo: { label: 'Minta demo', href: 'https://wa.me/NOMOR_TELEPON' },
  nav: [
    { label: 'Fitur', href: '#fitur' },
    { label: 'Harga', href: '#harga' },
    { label: 'FAQ', href: '#faq' },
    { label: 'Kontak', href: '#kontak' },
  ],
  badge: (days: number) => `Trial ${days} hari gratis · tanpa kartu kredit`,
  titleLines: ['Kasir yang rapi.', 'Stok yang jelas.', 'Untung yang terbaca.'],
  lede: 'UbyKasir menyatukan kasir, inventori, resep, HPP, dan laporan keuangan. Satu alur kerja untuk melihat apa yang terjual, bahan yang terpakai, dan angka yang tersisa.',
  signupCta: 'Daftar sekarang',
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
    label: 'Ilustrasi tampilan kasir UbyKasir',
    url: 'kopisore.ubykasir.com',
    order: { title: 'Pesanan #A-012', items: ['2× Caramel Latte', '1× Butter Croissant'], total: 'Rp88.000' },
    stock: { title: 'Stok menipis', item: 'Susu segar · sisa 3 L' },
  },
  // Angka statistik dihitung dari konfigurasi paket (packages/shared), bukan klaim pemasaran.
  stats: {
    trial: 'Hari trial gratis',
    price: 'Per usaha per bulan',
    plans: 'Pilihan paket',
    outlets: 'Outlet di paket Expert',
  },
} as const;
