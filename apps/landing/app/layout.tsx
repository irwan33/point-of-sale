import type { Metadata } from 'next';
import type { ReactNode } from 'react';

import { heroContent } from '@/content/hero';

import './globals.css';

export const metadata: Metadata = {
  metadataBase: new URL('https://loka.example'),
  title: `${heroContent.brand} — POS dan manajemen kafe`,
  description:
    'Kasir, inventori, resep dan HPP, serta laporan keuangan untuk pemilik kafe di Indonesia.',
  openGraph: {
    title: `${heroContent.brand} — POS dan manajemen kafe`,
    description:
      'Satu alur kerja untuk kasir, stok, resep, HPP, dan laporan keuangan kafe.',
    type: 'website',
    locale: 'id_ID',
  },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="id">
      <head>
        <link
          rel="preload"
          href="/fonts/dela-gothic-one-latin.woff2"
          as="font"
          type="font/woff2"
          crossOrigin="anonymous"
        />
        <link
          rel="preload"
          href="/fonts/space-grotesk-latin.woff2"
          as="font"
          type="font/woff2"
          crossOrigin="anonymous"
        />
        <link
          rel="preload"
          href="/fonts/space-mono-regular-latin.woff2"
          as="font"
          type="font/woff2"
          crossOrigin="anonymous"
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
