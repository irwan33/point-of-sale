import Link from 'next/link';
import type { ReactNode } from 'react';

const BENEFITS = ['Trial 14 hari tanpa kartu kredit', 'Masuk aman dengan kode ke email', 'Kasir, stok, dan laporan dalam satu aplikasi'];

/** Logo Uby kasir: varian asli ("Uby" terang) untuk panel hijau, varian hijau untuk kartu putih. */
function Logo({ onDark, className }: { onDark?: boolean; className?: string }) {
  return (
    <img
      src={onDark ? '/brand/uby-kasir.png' : '/brand/uby-kasir-light-bg.png'}
      alt="Uby kasir"
      width={1006}
      height={498}
      className={className}
    />
  );
}

/** Tata letak halaman masuk/daftar: panel promo di kiri (layar lebar), kartu formulir di kanan. */
export function AuthShell({ title, children, footer }: { title: string; children: ReactNode; footer?: ReactNode }) {
  return (
    <main className="flex min-h-screen bg-canvas">
      <section
        aria-hidden="true"
        className="relative hidden w-[56%] flex-col justify-center overflow-hidden bg-gradient-to-br from-[#1f6f6a] via-[#2f9a7a] to-[#7fd08f] px-12 py-16 text-white lg:flex"
      >
        <div className="absolute -left-24 -top-24 h-80 w-80 rounded-full bg-white/10" />
        <div className="absolute -bottom-32 right-[-6rem] h-96 w-96 rounded-full bg-white/10" />
        <div className="relative mx-auto w-full max-w-lg">
          <Logo onDark className="h-auto w-52" />
          <h2 className="mt-10 text-[38px] font-extrabold leading-tight">Kelola usaha lebih rapi, mulai hari ini.</h2>
          <ul className="mt-10 space-y-5">
            {BENEFITS.map((item) => (
              <li key={item} className="flex items-center gap-4">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white text-[20px] font-bold text-[#2f9a7a] shadow">
                  ✓
                </span>
                <span className="flex-1 rounded-2xl border-2 border-white/70 bg-white/10 px-6 py-4 text-[18px] font-bold">{item}</span>
              </li>
            ))}
          </ul>
          <p className="mt-10 text-[12px] italic text-white/80">*) Syarat dan ketentuan berlaku</p>
        </div>
      </section>

      <section className="flex flex-1 flex-col items-center justify-center px-4 py-10 sm:px-8">
        <div className="w-full max-w-md rounded-2xl bg-surface p-6 shadow-sm ring-1 ring-[#ececea] sm:p-10">
          <div className="mb-6 text-center">
            <Logo className="mx-auto h-auto w-40" />
            <h1 className="mt-4 text-[24px] font-bold tracking-tight text-ink">{title}</h1>
          </div>
          {children}
          {footer && <div className="mt-8 text-center text-[13px] text-muted">{footer}</div>}
        </div>
        <nav className="mt-8 flex gap-8 text-[13px] text-muted" aria-label="Dokumen hukum">
          <Link href="/legal/privacy" className="hover:text-ink">
            Kebijakan Privasi
          </Link>
          <Link href="/legal/terms" className="hover:text-ink">
            Syarat Layanan
          </Link>
        </nav>
        <p className="mt-3 text-[12px] text-faint">© {new Date().getFullYear()} UbyKasir</p>
      </section>
    </main>
  );
}

/** Tautan aksen hijau untuk halaman auth. */
export const AUTH_LINK = 'font-semibold text-[#2f9a7a] hover:underline underline-offset-2';
