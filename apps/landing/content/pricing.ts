export const pricingContent = {
  label: 'Rate card',
  index: '03',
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
  // Banner ajakan setelah kartu paket (menggantikan tabel perbandingan fitur).
  banner: {
    titleLines: ['Mulai jualan rapi', 'bersama UbyKasir'],
    body: (days: number) =>
      `Kasir, stok, dan laporan berjalan dalam satu aplikasi. Coba gratis selama ${days} hari, tanpa kartu kredit.`,
    cta: (days: number) => `Coba gratis ${days} hari`,
    imageAlt: 'Tampilan kasir UbyKasir di tablet: katalog menu dengan foto dan harga.',
  },
  limitationLabels: {
    outlets: 'Outlet',
    staff: 'Staf',
    products: 'Produk',
  },
} as const;
