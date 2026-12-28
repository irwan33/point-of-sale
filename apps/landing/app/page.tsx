import { PLAN_CATALOG_BY_CODE, TRIAL_DAYS, formatIDR, signupPlanCards } from '@pos/shared';

import { Footer } from '@/components/footer';
import { FeatureIcon, HeroVisual, StepScreens } from '@/components/mockups';
import { Navbar } from '@/components/navbar';
import { heroContent as c } from '@/content/hero';
import { pricingContent as p } from '@/content/pricing';
import { faqContent, featuresContent, segmentsContent, stepsContent, testimonialsContent as t } from '@/content/sections';

import styles from './landing.module.css';

// Basic dan Expert dari konfigurasi paket (harga, fitur utama, trial).
const cards = signupPlanCards();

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
const featureCards = (['pos', 'stock', 'hpp', 'reports', 'qr', 'team'] as const).map((key) => ({ key, ...fc[key] }));

export default function HomePage() {
  const signup = signupHref();
  const login = loginHref();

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
                <a href={c.secondaryCta.href} className={styles.buttonLight}>
                  {c.secondaryCta.label}
                </a>
              </div>
              <div className={styles.segments}>
                <span className={styles.segmentsLabel}>{segmentsContent.label}</span>
                <ul className={styles.segmentList}>
                  {segmentsContent.items.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
            </div>
            <HeroVisual />
          </div>
        </section>

        <section id="fitur" className={styles.section} aria-labelledby="fitur-title">
          <div className={`${styles.shell} ${styles.split}`}>
            <header className={styles.sectionHead}>
              <p className={styles.kicker}>{featuresContent.label}</p>
              <h2 id="fitur-title" className={styles.h2}>
                {featuresContent.title}
              </h2>
              <p className={styles.sectionLede}>{featuresContent.lede}</p>
              <a href={featuresContent.link.href} className={styles.textLink}>
                {featuresContent.link.label} <span aria-hidden="true">→</span>
              </a>
            </header>
            <div className={styles.featureGrid}>
              {featureCards.map((card) => (
                <article key={card.key} className={styles.featureCard} data-feature={card.key}>
                  <FeatureIcon name={card.key} />
                  <h3>{card.title}</h3>
                  <p>{card.body}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section id="cara-kerja" className={`${styles.section} ${styles.soft}`} aria-labelledby="langkah-title">
          <div className={`${styles.shell} ${styles.split}`}>
            <header className={styles.sectionHead}>
              <p className={styles.kicker}>{stepsContent.label}</p>
              <h2 id="langkah-title" className={styles.h2}>
                {stepsContent.title}
              </h2>
              <p className={styles.sectionLede}>{stepsContent.lede}</p>
              <ol className={styles.steps}>
                {stepsContent.items.map((step, index) => (
                  <li key={step.title}>
                    <span className={styles.stepNo}>{index + 1}</span>
                    <span>
                      <h3>{step.title}</h3>
                      <p>{step.body}</p>
                    </span>
                  </li>
                ))}
              </ol>
            </header>
            <StepScreens />
          </div>
        </section>

        {t.show && (
        <section id="testimoni" className={styles.section} aria-labelledby="testimoni-title">
          <div className={`${styles.shell} ${styles.split}`}>
            <header className={styles.sectionHead}>
              <p className={styles.kicker}>{t.label}</p>
              <h2 id="testimoni-title" className={styles.h2}>
                {t.title}
              </h2>
            </header>
            <div className={styles.quoteGrid}>
              {t.items.map((item, index) => (
                <figure key={index} className={styles.quoteCard}>
                  <span className={styles.quoteAvatar} aria-hidden="true">
                    {item.name.charAt(0)}
                  </span>
                  <blockquote>{item.quote}</blockquote>
                  <figcaption>
                    <strong>{item.name}</strong>
                    <span>{item.business}</span>
                  </figcaption>
                </figure>
              ))}
            </div>
          </div>
        </section>
        )}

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

      </main>
      <Footer loginHref={login} />
    </div>
  );
}
