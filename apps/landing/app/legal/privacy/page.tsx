import { footerContent } from '@/content/footer';

export default function PrivacyPage() {
  return (
    <main style={{ maxWidth: '48rem', margin: '0 auto', padding: '4rem 1.5rem' }}>
      <p style={{ fontFamily: 'var(--mono)', fontSize: '0.7rem', letterSpacing: '0.12em' }}>
        UbyKasir / INFO
      </p>
      <h1 style={{ fontFamily: 'var(--display)', fontWeight: 400, fontSize: 'clamp(2rem,5vw,3.5rem)' }}>
        {footerContent.legal.privacy.title}
      </h1>
      <p style={{ fontFamily: 'var(--sans)', lineHeight: 1.7 }}>{footerContent.legal.privacy.body}</p>
      <a href="/" style={{ fontFamily: 'var(--sans)', fontWeight: 700 }}>
        Kembali ke beranda
      </a>
    </main>
  );
}
