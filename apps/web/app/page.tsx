import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';

import { Reveal } from '@/components/landing/reveal';
import { landingContent as c } from '@/content/landing';

import styles from './landing.module.css';

const baseUrl = process.env.PUBLIC_APP_URL ?? 'http://localhost:3000';

export const metadata: Metadata = {
  metadataBase: new URL(baseUrl),
  title: `${c.productName} — Kasir, inventori, HPP, dan laporan kafe`,
  description:
    'POS dan manajemen kafe untuk kasir, inventori, resep dan HPP, laporan keuangan, multi-outlet, dan hak akses staf.',
  alternates: { canonical: '/' },
  openGraph: {
    type: 'website',
    locale: 'id_ID',
    url: '/',
    siteName: c.productName,
    title: `${c.productName} — operasional kafe dalam satu layar`,
    description:
      'Kasir, stok, resep, HPP, dan laporan keuangan untuk pemilik dan manajer F&B.',
    images: [{ url: '/landing/og.webp', width: 1200, height: 630, alt: 'Tampilan kasir POS' }],
  },
  twitter: {
    card: 'summary_large_image',
    title: `${c.productName} — operasional kafe dalam satu layar`,
    description: 'Kasir, stok, resep, HPP, dan laporan keuangan untuk kafe.',
    images: ['/landing/og.webp'],
  },
};

export default function LandingPage() {
  const organization = {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: c.productName,
    url: baseUrl,
    description: c.footer.tagline,
  };

  return (
    <div className={styles.root}>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(organization) }}
      />
      <a href="#main" className={styles.skip}>
        Lewati ke konten utama
      </a>

      <header className={styles.header}>
        <div className={`${styles.shell} ${styles.headerInner}`}>
          <Link href="/" className={styles.brand} aria-label={`${c.productName} beranda`}>
            <span className={styles.brandMark}>KS</span>
            {c.productShortName} <span aria-hidden="true">/</span> POS
          </Link>
          <nav className={styles.nav} aria-label="Navigasi utama">
            {c.nav.map((item) => (
              <a key={item.href} href={item.href}>
                {item.label}
              </a>
            ))}
          </nav>
          <div className={styles.headerCta}>
            <a href={c.hero.secondaryCta.href} className={styles.buttonGhost}>
              {c.hero.secondaryCta.label}
            </a>
            <a href={c.hero.primaryCta.href} className={styles.buttonDark}>
              {c.hero.primaryCta.label}
            </a>
            <details className={styles.mobileMenu}>
              <summary>Menu</summary>
              <div>
                {c.nav.map((item) => (
                  <a key={item.href} href={item.href}>
                    {item.label}
                  </a>
                ))}
              </div>
            </details>
          </div>
        </div>
      </header>

      <main id="main">
        <section id="hero" className={`${styles.shell} ${styles.hero}`}>
          <div>
            <p className={styles.eyebrow}>{c.hero.eyebrow}</p>
            <h1 className={styles.title}>
              {c.hero.titleLines.map((line, index) => (
                <span className={styles.titleLine} key={line}>
                  <span style={{ animationDelay: `${index * 90}ms` }}>{line}</span>
                </span>
              ))}
            </h1>
            <p className={styles.lede}>{c.hero.lede}</p>
            <div className={styles.heroActions}>
              <a href={c.hero.primaryCta.href} className={styles.button}>
                {c.hero.primaryCta.label} <span aria-hidden="true">↗</span>
              </a>
              <a href={c.hero.secondaryCta.href} className={styles.buttonGhost}>
                {c.hero.secondaryCta.label}
              </a>
            </div>
            <div className={styles.heroMeta}>
              <span>{c.hero.note}</span>
              <span>Data tenant terpisah</span>
            </div>
          </div>

          <div className={styles.heroVisual}>
            <span className={`${styles.chip} ${styles.chipA}`}>{c.hero.chips[0]}</span>
            <span className={`${styles.chip} ${styles.chipB}`}>{c.hero.chips[1]}</span>
            <span className={`${styles.chip} ${styles.chipC}`}>{c.hero.chips[2]}</span>
            <div className={styles.visualFrame}>
              <div className={styles.visualBar}>
                <span aria-hidden="true">
                  <i /> <i /> <i />
                </span>
                <span>{c.hero.visualLabel}</span>
              </div>
              <Image
                src="/landing/pos.webp"
                alt={c.features[0]!.alt}
                width={1200}
                height={750}
                priority
                sizes="(max-width: 980px) 90vw, 46vw"
                className={styles.heroShot}
              />
            </div>
          </div>
        </section>

        <div className={styles.marquee} aria-hidden="true">
          <div className={styles.marqueeTrack}>
            {[...c.marquee, ...c.marquee].map((item, index) => (
              <span className={styles.marqueeItem} key={`${item}-${index}`}>
                {item}
              </span>
            ))}
          </div>
        </div>

        <section id="masalah" className={`${styles.shell} ${styles.section}`}>
          <Reveal>
            <div className={styles.sectionHead}>
              <div>
                <span className={styles.sectionLabel}>{c.problems.label}</span>
                <h2 className={styles.sectionTitle}>{c.problems.title}</h2>
              </div>
              <p className={styles.sectionBody}>
                Tiga hal ini biasanya muncul bersamaan. Sistem yang rapi membuat bahan, menu, dan
                laporan berbicara dalam bahasa yang sama.
              </p>
            </div>
          </Reveal>
          <div className={styles.problems}>
            {c.problems.items.map((item) => (
              <Reveal className={styles.problem} key={item.index} delay={60}>
                <span className={styles.problemIndex}>{item.index}</span>
                <h3>{item.title}</h3>
                <p>{item.body}</p>
              </Reveal>
            ))}
          </div>
        </section>

        <section id="fitur" className={`${styles.shell} ${styles.section}`}>
          <Reveal>
            <div className={styles.sectionHead}>
              <div>
                <span className={styles.sectionLabel}>Fitur utama</span>
                <h2 className={styles.sectionTitle}>Satu alur dari pesanan sampai laporan.</h2>
              </div>
              <p className={styles.sectionBody}>
                Fitur mengikuti pekerjaan harian: menerima pesanan, menjaga bahan, membaca margin,
                lalu menutup periode dengan angka yang bisa ditelusuri.
              </p>
            </div>
          </Reveal>
          <div className={styles.featureList}>
            {c.features.map((feature) => (
              <Reveal className={styles.feature} key={feature.id}>
                <div className={styles.featureCopy}>
                  <div className={styles.featureMeta}>
                    <span>{feature.index}</span>
                    {feature.label}
                  </div>
                  <h3>{feature.title}</h3>
                  <p>{feature.body}</p>
                </div>
                <div className={styles.featureMedia}>
                  <Image
                    src={feature.image}
                    alt={feature.alt}
                    width={1200}
                    height={750}
                    loading="lazy"
                    sizes="(max-width: 980px) 90vw, 52vw"
                  />
                </div>
              </Reveal>
            ))}
          </div>
        </section>

        <section id="cara-kerja" className={`${styles.thread} ${styles.section}`}>
          <div className={styles.threadLine} aria-hidden="true" />
          <div className={styles.shell}>
            <Reveal>
              <div className={styles.sectionHead}>
                <div>
                  <span className={styles.sectionLabel}>{c.steps.label}</span>
                  <h2 className={styles.sectionTitle}>{c.steps.title}</h2>
                </div>
              </div>
            </Reveal>
            <div className={styles.steps}>
              {c.steps.items.map((step, index) => (
                <Reveal className={styles.step} key={step.index} delay={index * 70}>
                  <span className={styles.stepIndex}>{step.index}</span>
                  <h3>{step.title}</h3>
                  <p>{step.body}</p>
                </Reveal>
              ))}
            </div>
          </div>
        </section>

        <section id="produk" className={`${styles.shell} ${styles.section}`}>
          <Reveal>
            <div className={styles.sectionHead}>
              <div>
                <span className={styles.sectionLabel}>{c.showcase.label}</span>
                <h2 className={styles.sectionTitle}>{c.showcase.title}</h2>
              </div>
            </div>
          </Reveal>
          <div className={styles.showcase}>
            {c.showcase.shots.map((shot) => (
              <figure className={styles.shotCard} key={shot.src}>
                <Image
                  src={shot.src}
                  alt={shot.alt}
                  width={1200}
                  height={750}
                  loading="lazy"
                  sizes="(max-width: 980px) 90vw, 55vw"
                />
                <figcaption className={styles.shotCaption}>
                  <span>{shot.caption}</span>
                  <span aria-hidden="true">↗</span>
                </figcaption>
              </figure>
            ))}
          </div>
          <p className={styles.showcaseNote}>{c.showcase.note}</p>
        </section>

        <section id="harga" className={`${styles.shell} ${styles.section}`}>
          <Reveal>
            <div className={styles.sectionHead}>
              <div>
                <span className={styles.sectionLabel}>{c.pricing.label}</span>
                <h2 className={styles.sectionTitle}>{c.pricing.title}</h2>
              </div>
              <p className={styles.sectionBody}>{c.pricing.note}</p>
            </div>
          </Reveal>
          <div className={styles.pricing}>
            {c.pricing.plans.map((plan, index) => (
              <Reveal
                className={`${styles.plan} ${'featured' in plan && plan.featured ? styles.planFeatured : ''}`}
                key={plan.code}
                delay={index * 60}
              >
                <div className={styles.planTop}>
                  <h3>{plan.name}</h3>
                  <span className={styles.planCode}>{plan.code}</span>
                </div>
                <div className={styles.planPrice}>
                  {plan.price}
                  <small>{plan.period}</small>
                </div>
                <p className={styles.planTagline}>{plan.tagline}</p>
                <div className={styles.planLimit}>
                  {plan.limits.map((limit) => (
                    <span key={limit}>{limit}</span>
                  ))}
                </div>
                <ul className={styles.planList}>
                  {plan.features.map((feature) => (
                    <li className={styles.planFeature} key={feature}>
                      {feature}
                    </li>
                  ))}
                  {plan.excluded.map((feature) => (
                    <li className={`${styles.planFeature} ${styles.planExcluded}`} key={feature}>
                      {feature}
                    </li>
                  ))}
                </ul>
                <a
                  href="#kontak"
                  className={`${'featured' in plan && plan.featured ? styles.button : styles.buttonGhost}`}
                >
                  {plan.cta}
                </a>
              </Reveal>
            ))}
          </div>
        </section>

        <section id="faq" className={`${styles.shell} ${styles.section}`}>
          <Reveal>
            <div className={styles.sectionHead}>
              <div>
                <span className={styles.sectionLabel}>{c.faq.label}</span>
                <h2 className={styles.sectionTitle}>{c.faq.title}</h2>
              </div>
            </div>
          </Reveal>
          <div className={styles.faqList}>
            {c.faq.items.map((item) => (
              <details className={styles.faqItem} key={item.q}>
                <summary>{item.q}</summary>
                <div className={styles.faqAnswer}>{item.a}</div>
              </details>
            ))}
          </div>
        </section>

        <section id="kontak" className={`${styles.shell} ${styles.section}`}>
          <Reveal>
            <div className={styles.cta}>
              <span className={styles.ctaLabel}>{c.contact.label}</span>
              <h2>{c.contact.title}</h2>
              <p>{c.contact.body}</p>
              <div className={styles.ctaActions}>
                <a href={c.contact.primaryCta.href} className={styles.button}>
                  {c.contact.primaryCta.label}
                </a>
                <a href={c.contact.secondaryCta.href} className={styles.buttonGhost}>
                  {c.contact.secondaryCta.label}
                </a>
              </div>
              <p className={styles.ctaNote}>{c.contact.placeholderNote}</p>
            </div>
          </Reveal>
        </section>
      </main>

      <footer className={styles.footer}>
        <div className={`${styles.shell} ${styles.footerGrid}`}>
          <div className={styles.footerBrand}>
            <Link href="/" className={styles.brand}>
              <span className={styles.brandMark}>KS</span>
              {c.productName}
            </Link>
            <p>{c.footer.tagline}</p>
          </div>
          {c.footer.columns.map((column) => (
            <div key={column.title}>
              <h2 className={styles.footerTitle}>{column.title}</h2>
              <div className={styles.footerLinks}>
                {column.links.map((link) => (
                  <Link key={link.href} href={link.href}>
                    {link.label}
                  </Link>
                ))}
              </div>
            </div>
          ))}
          <div>
            <h2 className={styles.footerTitle}>{c.footer.contact.title}</h2>
            <div className={styles.footerContact}>
              {c.footer.contact.lines.map((line) => (
                <span key={line}>{line}</span>
              ))}
            </div>
          </div>
        </div>
        <div className={`${styles.shell} ${styles.footerBottom}`}>
          <span>{c.footer.copyright}</span>
          <span>Dibuat untuk operasional F&amp;B Indonesia.</span>
        </div>
      </footer>
    </div>
  );
}
