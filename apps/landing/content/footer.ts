export const footerContent = {
  businessName: 'UbyKasir',
  tagline: 'POS, stok, resep, HPP, dan laporan keuangan untuk kafe dan F&B.',
  columns: [
    {
      title: 'Produk',
      links: [
        { label: 'Fitur', href: '#fitur' },
        { label: 'Harga', href: '#harga' },
        { label: 'FAQ', href: '#faq' },
        { label: 'Minta demo', href: 'https://wa.me/NOMOR_TELEPON' },
      ],
    },
    {
      title: 'Info',
      links: [
        { label: 'Kebijakan privasi', href: '/legal/privacy' },
        { label: 'Syarat layanan', href: '/legal/terms' },
        { label: 'Masuk', href: 'https://app.lokadigital.com/login' },
      ],
    },
  ],
  contact: {
    title: 'Kontak',
    emailLabel: 'Email',
    email: 'EMAIL_ANDA',
    whatsappLabel: 'WhatsApp',
    whatsappHref: 'https://wa.me/NOMOR_TELEPON',
  },
  socials: [] as Array<{ label: string; href: string }>,
  newsletter: {
    title: 'Kabar produk',
    description: 'Sesekali kami kirim catatan produk dan operasional kafe. Tanpa spam.',
    emailLabel: 'Email Anda',
    placeholder: 'nama@email.com',
    button: 'Berlangganan',
    consent: 'Saya setuju email saya disimpan untuk menerima kabar produk',
    privacyLabel: 'Kebijakan privasi',
    invalidEmail: 'Masukkan alamat email yang valid.',
    consentRequired: 'Centang persetujuan sebelum berlangganan.',
    success: 'Terima kasih. Email Anda sudah tercatat.',
    error: 'Belum dapat memproses email. Coba lagi nanti.',
  },
  copyright: '©',
  legal: {
    privacy: {
      title: 'Kebijakan Privasi',
      body: 'Halaman ini sedang disiapkan. Hubungi kontak UbyKasir untuk pertanyaan privasi.',
    },
    terms: {
      title: 'Syarat Layanan',
      body: 'Halaman ini sedang disiapkan. Hubungi kontak UbyKasir untuk pertanyaan layanan.',
    },
  },
} as const;
