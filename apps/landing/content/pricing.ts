export const pricingContent = {
  label: 'Rate card',
  index: '03',
  title: 'Dua paket, harga per usaha.',
  lede: 'Basic untuk kasir dan laba rugi sederhana, Expert untuk stok, resep, dan pembukuan lengkap. Trial gratis tanpa kartu kredit, paket bisa diganti kapan saja di Tagihan.',
  // Kartu dibaca dari konfigurasi paket (signupPlanCards: Basic dan Expert); Starter/Growth/Pro tidak dijual publik.
  trialLabel: (days: number) => `Trial ${days} hari gratis`,
  period: '/bulan per usaha',
  cta: 'Daftar',
  comparisonTitle: 'Perbandingan fitur',
  comparisonNote: 'Centang berarti fitur aktif pada paket. Tanda strip berarti tidak termasuk.',
  billingNote: 'Status PPN: ISI SENDIRI. Periode penagihan: bulanan.',
  limitationLabels: {
    outlets: 'Outlet',
    staff: 'Staf',
    products: 'Produk',
  },
} as const;
