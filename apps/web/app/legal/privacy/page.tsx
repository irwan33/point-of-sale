import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = {
  title: 'Kebijakan Privasi — Kopi Sore POS',
  description: 'Kebijakan privasi layanan Kopi Sore POS.',
};

export default function PrivacyPage() {
  return (
    <main className="mx-auto min-h-screen max-w-3xl px-4 py-16">
      <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-muted">Legal</p>
      <h1 className="mt-3 font-serif text-[42px] font-semibold tracking-[-0.04em]">Kebijakan Privasi</h1>
      <p className="mt-4 text-muted">ISI SENDIRI: kebijakan privasi resmi belum disediakan.</p>
      <p className="mt-6 leading-relaxed text-muted">
        Halaman ini adalah placeholder. Lengkapi jenis data yang dikumpulkan, tujuan pemrosesan,
        masa retensi, pihak ketiga, dan cara menghubungi pengendali data sebelum publikasi.
      </p>
      <Link href="/" className="mt-8 inline-block font-semibold underline">Kembali ke beranda</Link>
    </main>
  );
}
