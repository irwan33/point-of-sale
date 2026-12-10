import { PLAN_CATALOG_BY_CODE, formatIDR, TRIAL_DAYS, signupPlanCards, type PlanCatalogEntry } from '@pos/shared';
import Image from 'next/image';

import { heroContent as c } from '@/content/hero';
import { pricingContent as p } from '@/content/pricing';
import { Navbar } from '@/components/navbar';
import { Footer } from '@/components/footer';
import { Masalah } from '@/components/masalah';

import styles from './hero.module.css';

// Basic dan Expert dari konfigurasi paket (harga, fitur utama, trial); kedua kartu setara secara visual.
const cards = signupPlanCards();
const plans: PlanCatalogEntry[] = cards.map((card) => PLAN_CATALOG_BY_CODE[card.code]);
// Harga termurah paket pendaftaran, mis. "Rp50rb".
const startingPrice = `Rp${Math.min(...plans.map((plan) => plan.price)) / 1000}rb`;

// Flag pendaftaran mandiri dibaca per request agar tombol mengikuti env runtime.
export const dynamic = 'force-dynamic';

function signupHref(): string | null {
  if (process.env.SELF_SIGNUP_ENABLED !== 'true') return null;
  return new URL('/daftar', process.env.AUTH_CENTRAL_URL ?? 'http://localhost:3000').toString();
}

function loginHref(): string {
  return new URL('/masuk', process.env.AUTH_CENTRAL_URL ?? 'http://localhost:3000').toString();
}

export default function HeroPage() {
  const signup = signupHref();
  return (
    <div className={styles.root}>
      <a href="#main" className={styles.skip}>
        Lewati ke konten utama
      </a>

      <Navbar loginHref={loginHref()} signupHref={signup} />

      <main id="main">
        <section className={`${styles.shell} ${styles.hero}`}>
          <section className={styles.heroCopy} aria-labelledby="hero-title">
            <p className={styles.eyebrow}>{c.eyebrow}</p>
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
                <a href={signup} className={styles.button} data-testid="signup-button">
                  Daftar sekarang
                </a>
              )}
              <a href={c.primaryCta.href} className={signup ? styles.buttonGhost : styles.button}>
                {c.primaryCta.label}
              </a>
              <a href={c.secondaryCta.href} className={styles.moreLink}>
                {c.moreLabel}
                <br />
                {c.secondaryCta.label}
              </a>
            </div>
          </section>

          <figure className={styles.visual} aria-label={c.visual.label}>
            <span className={`${styles.orb} ${styles.orbLarge}`} aria-hidden="true" />
            <span className={`${styles.orb} ${styles.orbSmall}`} aria-hidden="true" />
            <div className={styles.ring}>
              <Image
                src={c.visual.image}
                alt={c.visual.alt}
                width={1176}
                height={800}
                priority
                sizes="(max-width: 980px) 80vw, 40vw"
                className={styles.shot}
              />
            </div>
          </figure>
        </section>

        <section className={styles.shell} aria-label={c.statsLabel}>
          <div className={styles.statsPanel}>
            <svg className={styles.swirl} viewBox="0 0 200 120" aria-hidden="true">
              <path d="M10 100 C 40 20, 80 120, 110 60 S 170 10, 150 70 S 90 110, 120 40 S 190 30, 190 30" />
            </svg>
            <div className={styles.statBadge}>
              <strong>{TRIAL_DAYS}</strong>
              <span>{c.stats.trial}</span>
            </div>
            <dl className={styles.stats}>
              <div>
                <dt>{c.stats.price}</dt>
                <dd>{startingPrice}</dd>
              </div>
              <div>
                <dt>{c.stats.plans}</dt>
                <dd>{cards.length}</dd>
              </div>
              <div>
                <dt>{c.stats.outlets}</dt>
                <dd>{PLAN_CATALOG_BY_CODE.USAHA.maxOutlets}</dd>
              </div>
            </dl>
          </div>
        </section>

        <Masalah />

        <section id="harga" className={styles.pricingSection} aria-labelledby="harga-title">
          <div className={styles.shell}>
            <div className={styles.pricingHead}>
              <div>
                <span className={styles.problemLabel}>{p.label}</span>
                <h2 id="harga-title" className={styles.problemTitle}>
                  {p.title}
                </h2>
              </div>
              <p className={styles.problemLede}>{p.lede}</p>
            </div>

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
                    <div className={styles.planCardTop}>
                      <h3>{card.name}</h3>
                      <span className={styles.popularBadge}>{p.trialLabel(card.trialDays)}</span>
                    </div>
                    <p className={styles.planPrice} data-testid={`plan-price-${card.code}`}>
                      {discounted && (
                        <s className={styles.normalPrice}>
                          <span className={styles.srOnly}>{p.normalPriceLabel} </span>
                          {formatIDR(normal)}
                        </s>
                      )}{' '}
                      <span className={discounted ? styles.salePrice : undefined}>{card.priceText}</span> <small>{p.period}</small>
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
                    <a href={signup ?? c.secondaryCta.href} className={styles.planButton} data-testid="plan-cta">
                      {signup ? p.cta : c.secondaryCta.label}
                    </a>
                  </article>
                );
              })}
            </div>

          </div>
        </section>

        <section className={styles.shell} aria-labelledby="banner-title">
          <div className={styles.banner}>
            <div className={styles.bannerCopy}>
              <h2 id="banner-title" className={styles.bannerTitle}>
                {p.banner.titleLines.map((line) => (
                  <span className={styles.titleLine} key={line}>
                    {line}
                  </span>
                ))}
              </h2>
              <p className={styles.bannerBody}>{p.banner.body(TRIAL_DAYS)}</p>
              <a href={signup ?? c.primaryCta.href} className={styles.button} data-testid="banner-cta">
                {p.banner.cta(TRIAL_DAYS)}
              </a>
              <a href={c.secondaryCta.href} className={styles.bannerLink}>
                {c.secondaryCta.label} →
              </a>
            </div>
            <div className={styles.bannerVisual}>
              <Image
                src={c.visual.image}
                alt={p.banner.imageAlt}
                width={1176}
                height={800}
                sizes="(max-width: 980px) 90vw, 45vw"
                className={styles.shot}
              />
            </div>
          </div>
        </section>
      </main>
      <Footer />
    </div>
  );
}
