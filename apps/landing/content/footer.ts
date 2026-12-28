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
      ],
    },
    {
      title: 'Info',
      links: [
        { label: 'Kebijakan privasi', href: '/legal/privacy' },
        { label: 'Syarat layanan', href: '/legal/terms' },
        { label: 'Masuk', href: '/masuk' },
      ],
    },
  ],
  contact: {
    title: 'Kontak',
    emailLabel: 'Email',
    email: 'EMAIL_ANDA',
    // Disembunyikan sampai nomor asli tersedia (keputusan pemilik 2026-12-28).
    showWhatsapp: false,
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
    terms: {
      title: 'Syarat Layanan',
      body: 'Halaman ini sedang disiapkan. Hubungi kontak UbyKasir untuk pertanyaan layanan.',
    },
  },
} as const;
