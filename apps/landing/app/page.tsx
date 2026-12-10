import { PLAN_CATALOG_BY_CODE, TRIAL_DAYS, formatIDR, signupPlanCards } from '@pos/shared';
import Image from 'next/image';
import type { ReactNode } from 'react';

import { Footer } from '@/components/footer';
import { HeroVisual, HppMock, PosMock, QrMock, ReportMock, StockMock, TeamMock } from '@/components/mockups';
import { Navbar } from '@/components/navbar';
import { heroContent as c } from '@/content/hero';
import { pricingContent as p } from '@/content/pricing';
import { faqContent, featuresContent, problemsContent, segmentsContent, statsContent, stepsContent } from '@/content/sections';

import styles from './landing.module.css';

// Basic dan Expert dari konfigurasi paket (harga, fitur utama, trial).
const cards = signupPlanCards();
// Harga termurah paket pendaftaran, mis. "Rp50rb".
const startingPrice = `Rp${Math.min(...cards.map((card) => card.price)) / 1000}rb`;

// Flag pendaftaran mandiri dibaca per request agar tombol mengikuti env runtime.
export const dynamic = 'force-dynamic';

function signupHref(): string | null {
  if (process.env.SELF_SIGNUP_ENABLED !== 'true') return null;
  return new URL('/daftar', process.env.AUTH_CENTRAL_URL ?? 'http://localhost:3000').toString();
}

function loginHref(): string {
  return new URL('/masuk', process.env.AUTH_CENTRAL_URL ?? 'http://localhost:3000').toString();
}

const fc = featuresContent.cards;
const featureCards: Array<{ key: string; title: string; body: string; mock: ReactNode; wide?: boolean }> = [
  { key: 'pos', ...fc.pos, mock: <PosMock />, wide: true },
  { key: 'stock', ...fc.stock, mock: <StockMock /> },
  { key: 'hpp', ...fc.hpp, mock: <HppMock /> },
  { key: 'reports', ...fc.reports, mock: <ReportMock />, wide: true },
  { key: 'qr', ...fc.qr, mock: <QrMock /> },
  { key: 'team', ...fc.team, mock: <TeamMock /> },
];

export default function HomePage() {
  const signup = signupHref();
  const login = loginHref();
  const stats = [
    { value: String(TRIAL_DAYS), label: c.stats.trial },
    { value: startingPrice, label: c.stats.price },
    { value: String(cards.length), label: c.stats.plans },
    { value: String(PLAN_CATALOG_BY_CODE.USAHA.maxOutlets), label: c.stats.outlets },
  ];

  return (
    <div className={styles.root}>
      <a href="#main" className={styles.skip}>
        Lewati ke konten utama
      </a>

      <Navbar loginHref={login} signupHref={signup} />

      <main id="main">
        <section id="hero" className={styles.hero} aria-labelledby="hero-title">
          <div className={styles.heroGradient} aria-hidden="true" />
          <div className={`${styles.shell} ${styles.heroGrid}`}>
            <div className={styles.heroCopy}>
              <p className={styles.badge}>{c.badge(TRIAL_DAYS)}</p>
              <h1 id="hero-title" className={styles.title}>
                {c.titleLines.map((line) => (
                  <span className={styles.titleLine} key={line}>
                    {line}
                  </span>
                ))}
              </h1>
              <p className={styles.lede}>{c.lede}</p>
              <div className={styles.actions}>
                {signup && (
                  <a href={signup} className={styles.buttonDark} data-testid="signup-button">
                    {c.signupCta} <span aria-hidden="true">→</span>
                  </a>
                )}
                <a href={c.primaryCta.href} className={signup ? styles.buttonLight : styles.buttonDark}>
                  {c.primaryCta.label}
                </a>
                <a href={c.secondaryCta.href} className={styles.textLink}>
                  {c.secondaryCta.label} <span aria-hidden="true">→</span>
                </a>
              </div>
            </div>
            <HeroVisual />
          </div>
        </section>

        <section className={styles.segments} aria-label={segmentsContent.label}>
          <div className={styles.shell}>
            <p className={styles.segmentsLabel}>{segmentsContent.label}</p>
            <ul className={styles.segmentList}>
              {segmentsContent.items.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
        </section>

        <section id="fitur" className={styles.section} aria-labelledby="fitur-title">
          <div className={styles.shell}>
            <header className={styles.sectionHead}>
              <p className={styles.kicker}>{featuresContent.label}</p>
              <h2 id="fitur-title" className={styles.h2}>
                {featuresContent.title}
              </h2>
              <p className={styles.sectionLede}>{featuresContent.lede}</p>
            </header>
            <div className={styles.bento}>
              {featureCards.map((card) => (
                <article
                  key={card.key}
                  className={card.wide ? `${styles.featureCard} ${styles.featureWide}` : styles.featureCard}
                  data-feature={card.key}
                >
                  <div className={styles.featureText}>
                    <h3>{card.title}</h3>
                    <p>{card.body}</p>
                  </div>
                  <div className={styles.featureMock}>{card.mock}</div>
                </article>
              ))}
            </div>
            <p className={styles.note}>{featuresContent.illustrationNote}</p>
          </div>
        </section>

        <section id="masalah" className={styles.night} aria-labelledby="masalah-title">
          <div className={styles.nightGlow} aria-hidden="true" />
          <div className={styles.shell}>
            <p className={styles.kickerNight}>{problemsContent.label}</p>
            <h2 id="masalah-title" className={styles.h2Night}>
              {problemsContent.title}
            </h2>
            <div className={styles.problemGrid}>
              {problemsContent.items.map((item) => (
                <article key={item.problem} className={styles.problemCard}>
                  <h3>{item.problem}</h3>
                  <p>{item.body}</p>
                  <p className={styles.answer}>
                    <span aria-hidden="true">✓</span> {item.answer}
                  </p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className={styles.section} aria-labelledby="stats-title">
          <div className={styles.shell}>
            <header className={`${styles.sectionHead} ${styles.center}`}>
              <h2 id="stats-title" className={styles.h2}>
                {statsContent.title}
              </h2>
              <p className={styles.sectionLede}>{statsContent.lede}</p>
            </header>
            <dl className={styles.stats}>
              {stats.map((stat) => (
                <div key={stat.label}>
                  <dd>{stat.value}</dd>
                  <dt>{stat.label}</dt>
                </div>
              ))}
            </dl>
          </div>
        </section>

        <section className={`${styles.section} ${styles.soft}`} aria-labelledby="langkah-title">
          <div className={styles.shell}>
            <header className={styles.sectionHead}>
              <p className={styles.kicker}>{stepsContent.label}</p>
              <h2 id="langkah-title" className={styles.h2}>
                {stepsContent.title}
              </h2>
            </header>
            <ol className={styles.steps}>
              {stepsContent.items.map((step, index) => (
                <li key={step.title}>
                  <span className={styles.stepNo}>{String(index + 1).padStart(2, '0')}</span>
                  <h3>{step.title}</h3>
                  <p>{step.body}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section id="harga" className={styles.section} aria-labelledby="harga-title">
          <div className={styles.shell}>
            <header className={`${styles.sectionHead} ${styles.center}`}>
              <p className={styles.kicker}>{p.label}</p>
              <h2 id="harga-title" className={styles.h2}>
                {p.title}
              </h2>
              <p className={styles.sectionLede}>{p.lede}</p>
            </header>
            <div className={styles.planGrid}>
              {cards.map((card) => {
                const plan = PLAN_CATALOG_BY_CODE[card.code];
                const normal = p.normalPrice[card.code];
                const discounted = normal !== undefined && normal > card.price;
                return (
                  <article
                    className={discounted ? `${styles.planCard} ${styles.planDiscount}` : styles.planCard}
                    key={card.code}
                    data-plan-code={card.code}
                  >
                    {discounted && (
                      <span className={styles.discountTab}>
                        {p.saveLabel(Math.round(((normal - card.price) / normal) * 100))}
                      </span>
                    )}
                    <div className={styles.planTop}>
                      <h3>{card.name}</h3>
                      <span className={styles.trialBadge}>{p.trialLabel(card.trialDays)}</span>
                    </div>
                    <p className={styles.planPrice} data-testid={`plan-price-${card.code}`}>
                      {discounted && (
                        <s className={styles.normalPrice}>
                          <span className={styles.srOnly}>{p.normalPriceLabel} </span>
                          {formatIDR(normal)}
                        </s>
                      )}{' '}
                      <span>{card.priceText}</span> <small>{p.period}</small>
                    </p>
                    <dl className={styles.planLimits}>
                      <div>
                        <dt>{p.limitationLabels.outlets}</dt>
                        <dd>{plan.maxOutlets}</dd>
                      </div>
                      <div>
                        <dt>{p.limitationLabels.staff}</dt>
                        <dd>{plan.maxStaff ?? 'Tanpa batas'}</dd>
                      </div>
                      <div>
                        <dt>{p.limitationLabels.products}</dt>
                        <dd>{plan.maxProducts ?? 'Tanpa batas'}</dd>
                      </div>
                    </dl>
                    <ul className={styles.planFeatures}>
                      {card.highlights.map((feature) => (
                        <li key={feature}>{feature}</li>
                      ))}
                    </ul>
                    {/* Tanpa pendaftaran mandiri tombol kembali ke minta demo. */}
                    <a
                      href={signup ?? c.secondaryCta.href}
                      className={discounted ? styles.buttonDark : styles.buttonLight}
                      data-testid="plan-cta"
                    >
                      {signup ? p.cta : c.secondaryCta.label}
                    </a>
                  </article>
                );
              })}
            </div>
          </div>
        </section>

        <section id="faq" className={`${styles.section} ${styles.soft}`} aria-labelledby="faq-title">
          <div className={`${styles.shell} ${styles.faqGrid}`}>
            <header className={styles.sectionHead}>
              <p className={styles.kicker}>{faqContent.label}</p>
              <h2 id="faq-title" className={styles.h2}>
                {faqContent.title}
              </h2>
            </header>
            <div className={styles.faqList}>
              {faqContent.items.map((item) => (
                <details key={item.q} className={styles.faqItem}>
                  <summary>{item.q}</summary>
                  <p>{item.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        <section className={styles.section} aria-labelledby="banner-title">
          <div className={styles.shell}>
            <div className={styles.banner}>
              <div className={styles.bannerGradient} aria-hidden="true" />
              <div className={styles.bannerCopy}>
                <h2 id="banner-title" className={styles.bannerTitle}>
                  {p.banner.titleLines.map((line) => (
                    <span className={styles.titleLine} key={line}>
                      {line}
                    </span>
                  ))}
                </h2>
                <p className={styles.bannerBody}>{p.banner.body(TRIAL_DAYS)}</p>
                <div className={styles.actions}>
                  <a href={signup ?? c.primaryCta.href} className={styles.buttonDark} data-testid="banner-cta">
                    {p.banner.cta(TRIAL_DAYS)}
                  </a>
                  <a href={c.secondaryCta.href} className={styles.textLink}>
                    {c.secondaryCta.label} <span aria-hidden="true">→</span>
                  </a>
                </div>
              </div>
              <div className={styles.bannerVisual}>
                <Image
                  src={c.visual.image}
                  alt={p.banner.imageAlt}
                  width={1176}
                  height={800}
                  sizes="(max-width: 980px) 90vw, 45vw"
                  className={styles.browserShot}
                />
              </div>
            </div>
          </div>
        </section>
      </main>
      <Footer loginHref={login} />
    </div>
  );
}
