export const masalahContent = {
  label: 'Masalah',
  badge: 'MASALAH',
  title: 'Masalah yang sering terlewat.',
  texture: {
    src: '/masalah/texture.svg',
    width: 1200,
    height: 1200,
    alt: '',
  },
  cards: [
    {
      index: '01',
      tone: 'dark',
      title: 'Stok menipis tanpa ketahuan',
      lines: ['Stok menipis', 'tanpa ketahuan'],
      body: 'Bahan terpakai tapi tidak tercatat. Baru sadar saat habis di jam ramai.',
      icon: null,
    },
    {
      index: '02',
      tone: 'card',
      title: 'Margin tak jelas',
      body: 'Harga jual ditentukan dari perkiraan, bukan dari HPP per menu.',
      answerLabel: 'Jawabannya:',
      answer: 'HPP per menu dari resep',
      icon: 'calculator',
    },
    {
      index: '03',
      tone: 'acid',
      title: 'Laporan serba manual',
      body: 'Laba rugi dan arus kas disusun dari catatan yang terpisah-pisah.',
      answerLabel: 'Jawabannya:',
      answer: 'laporan dari transaksi',
      icon: 'document',
    },
  ],
  cta: {
    badge: 'LANJUT',
    title: 'Lihat cara LOKA menjawabnya',
    href: '#fitur',
  },
} as const;
