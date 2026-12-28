export const pricingContent = {
  label: 'Harga',
  title: 'Dua paket, harga per usaha.',
  lede: 'Basic untuk kasir dan laba rugi sederhana, Expert untuk stok, resep, dan pembukuan lengkap. Trial gratis tanpa kartu kredit, paket bisa diganti kapan saja di Tagihan.',
  // Kartu dibaca dari konfigurasi paket (signupPlanCards: Basic dan Expert); Starter/Growth/Pro tidak dijual publik.
  trialLabel: (days: number) => `Trial ${days} hari gratis`,
  period: '/bulan per usaha',
  cta: 'Daftar',
  // Harga coret (promo tampilan saja); harga tagihan tetap dari konfigurasi paket.
  normalPrice: { USAHA: 75_000 } as Partial<Record<string, number>>,
  normalPriceLabel: 'Harga normal',
  saveLabel: (percent: number) => `Hemat ${percent}%`,
  limitationLabels: {
    outlets: 'Outlet',
    staff: 'Staf',
    products: 'Produk',
  },
} as const;
