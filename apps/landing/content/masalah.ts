export const masalahContent = {
  label: 'Masalah',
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
      body: 'Bahan terpakai tapi tidak tercatat. Baru sadar saat habis di jam ramai.',
      answerLabel: 'Jawabannya:',
      answer: 'stok berkurang otomatis dari resep.',
    },
    {
      index: '02',
      tone: 'card',
      title: 'Margin tak jelas',
      body: 'Harga jual ditentukan dari perkiraan, bukan dari HPP per menu.',
      answerLabel: 'Jawabannya:',
      answer: 'HPP per menu dari resep dan harga bahan.',
    },
    {
      index: '03',
      tone: 'acid',
      title: 'Laporan serba manual',
      body: 'Laba rugi dan arus kas disusun dari catatan yang terpisah-pisah.',
      answerLabel: 'Jawabannya:',
      answer: 'laporan keuangan dari data transaksi.',
    },
  ],
} as const;
