import { FEATURE_CODES, FEATURE_LABELS, PLAN_CATALOG, type PlanCatalogEntry } from '@pos/shared';
import Image from 'next/image';

import { heroContent as c } from '@/content/hero';
import { pricingContent as p } from '@/content/pricing';
import { formatCurrency } from '@/lib/format';
import { Navbar } from '@/components/navbar';
import { Footer } from '@/components/footer';
import { Masalah } from '@/components/masalah';

import styles from './hero.module.css';

const plans = (PLAN_CATALOG as readonly PlanCatalogEntry[]).filter((plan) =>
  (p.publicPlanCodes as readonly string[]).includes(plan.code),
);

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
                <span>{line}</span>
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
            <a href={c.primaryCta.href} className={styles.button}>
              {c.primaryCta.label} <span aria-hidden="true">↗</span>
            </a>
            <a href={c.secondaryCta.href} className={styles.buttonGhost}>
              {c.secondaryCta.label}
            </a>
          </div>
          <p className={styles.meta}>{c.meta.join(' ')}</p>
        </section>

        <aside className={styles.visual} aria-label={c.visual.label}>
          <span className={styles.thread} aria-hidden="true" />
          <div className={styles.frame}>
            <div className={styles.bar}>
              <span className={styles.dots} aria-hidden="true">
                <i /> <i /> <i />
              </span>
              <span>{c.visual.label}</span>
            </div>
            <Image
              src={c.visual.image}
              alt={c.visual.alt}
              width={1200}
              height={750}
              priority
              sizes="(max-width: 980px) 90vw, 48vw"
              className={styles.shot}
            />
          </div>
          <div className={styles.ledger}>
            <span className={styles.ledgerLabel}>{c.visual.pathLabel}</span>
            <ul className={styles.path}>
              {c.visual.path.map((item, index) => (
                <li key={item}>
                  {item}
                  <span aria-hidden="true">0{index + 1}</span>
                </li>
              ))}
            </ul>
          </div>
          <span className={styles.stamp}>{c.visual.stamp}</span>
          <p className={styles.caption}>{c.visual.caption}</p>
        </aside>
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
              {plans.map((plan) => {
                const copy = p.plans[plan.code];
                const price = formatCurrency(copy.priceAmount) ?? copy.pricePlaceholder;
                return (
                  <article
                    className={`${styles.planCard} ${plan.code === p.popularPlanCode ? styles.planPopular : ''}`}
                    key={plan.code}
                    data-plan-code={plan.code}
                  >
                    <div className={styles.planCardTop}>
                      <h3>{plan.name}</h3>
                      {plan.code === p.popularPlanCode && (
                        <span className={styles.popularBadge}>{p.popularLabel}</span>
                      )}
                    </div>
                    <p className={styles.planPrice}>
                      {price} <small>{copy.period}</small>
                    </p>
                    <p className={styles.planTarget}>{copy.target}</p>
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
                      {copy.coreFeatures.map((feature) => (
                        <li key={feature}>{feature}</li>
                      ))}
                      {plan.features.map((feature) => (
                        <li key={feature}>{FEATURE_LABELS[feature]}</li>
                      ))}
                    </ul>
                    {/* Tanpa pendaftaran mandiri tombol kembali ke minta demo. */}
                    <a href={signup ?? c.secondaryCta.href} className={styles.planButton} data-testid="plan-cta">
                      {signup ? copy.cta : c.secondaryCta.label}
                    </a>
                  </article>
                );
              })}
            </div>

            {plans.length > 1 && (
            <div className={styles.comparisonBlock}>
              <h3 className={styles.comparisonTitle}>{p.comparisonTitle}</h3>
              <p className={styles.comparisonNote}>{p.comparisonNote}</p>
              <div
                className={styles.tableWrap}
                role="region"
                aria-label={p.comparisonTitle}
                // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
                tabIndex={0}
              >
                <table className={styles.comparisonTable}>
                  <caption className={styles.srOnly}>{p.comparisonTitle}</caption>
                  <thead>
                    <tr>
                      <th scope="col">Fitur</th>
                      {plans.map((plan) => (
                        <th key={plan.code} scope="col">
                          {plan.name}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {FEATURE_CODES.map((code) => (
                      <tr key={code}>
                        <th key={code} scope="row">
                          {FEATURE_LABELS[code]}
                        </th>
                        {plans.map((plan) => {
                          const included = plan.features.includes(code);
                          return (
                            <td key={plan.code} data-feature-code={code} data-plan-code={plan.code}>
                              <span aria-label={included ? 'Termasuk' : 'Tidak termasuk'}>
                                {included ? '✓' : '—'}
                              </span>
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className={styles.billingNote}>{p.billingNote}</p>
            </div>
            )}
          </div>
        </section>
      </main>
      <Footer />
    </div>
  );
}
