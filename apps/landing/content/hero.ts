export const heroContent = {
  brand: 'LOKA',
  brandNote: 'POS & manajemen kafe',
  headerCta: 'Minta demo',
  eyebrow: 'Untuk pemilik kafe di Indonesia',
  titleLines: ['Kasir yang rapi.', 'Stok yang jelas.', 'Untung yang terbaca.'],
  lede: 'LOKA menyatukan kasir, inventori, resep, HPP, dan laporan keuangan. Satu alur kerja untuk melihat apa yang terjual, bahan yang terpakai, dan angka yang tersisa.',
  primaryCta: {
    label: 'Coba trial',
    href: 'mailto:EMAIL_ANDA?subject=Trial%20LOKA',
  },
  secondaryCta: {
    label: 'Minta demo',
    href: 'mailto:EMAIL_ANDA?subject=Demo%20LOKA',
  },
  meta: ['Kontak trial dan demo:', 'EMAIL_ANDA', '(ISI SENDIRI)'],
  visual: {
    image: '/landing/pos.webp',
    alt: 'Tampilan kasir LOKA dengan katalog produk, keranjang, dan ringkasan pesanan.',
    label: 'Tampilan kasir LOKA',
    pathLabel: 'Alur kerja',
    path: ['Kasir', 'Inventori', 'Resep & HPP', 'Laporan'],
    stamp: 'LOKA / POS',
    caption: 'Dirancang untuk meja kasir dan pemilik yang ingin melihat angka tanpa menunggu tutup buku.',
  },
  placeholders: [
    'Ganti EMAIL_ANDA pada CTA dan baris kontak.',
    'Ganti screenshot kasir bila memakai data tenant sendiri.',
    'Konfirmasi alamat email dan tautan trial sebelum publikasi.',
  ],
} as const;
