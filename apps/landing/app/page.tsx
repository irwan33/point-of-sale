import Image from 'next/image';

import { heroContent as c } from '@/content/hero';

import styles from './hero.module.css';

export default function HeroPage() {
  return (
    <div className={styles.root}>
      <a href="#main" className={styles.skip}>
        Lewati ke konten utama
      </a>

      <header className={styles.header}>
        <div className={`${styles.shell} ${styles.headerInner}`}>
          <a href="/" className={styles.brand} aria-label={`${c.brand} beranda`}>
            <span className={styles.brandMark}>LOKA</span>
            <span>
              <span className={styles.brandName}>{c.brand}</span>
              <span className={styles.brandNote}>{c.brandNote}</span>
            </span>
          </a>
          <div className={styles.headerActions}>
            <span className={styles.headerNote}>{c.eyebrow}</span>
            <a href={c.secondaryCta.href} className={styles.buttonGhost}>
              {c.headerCta}
            </a>
          </div>
        </div>
      </header>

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

        <section id="masalah" className={styles.problems} aria-labelledby="masalah-title">
          <div className={styles.shell}>
            <div className={styles.problemsHead}>
              <div>
                <span className={styles.problemLabel}>{c.masalah.label}</span>
                <h2 id="masalah-title" className={styles.problemTitle}>
                  {c.masalah.title}
                </h2>
              </div>
              <p className={styles.problemLede}>{c.masalah.lede}</p>
            </div>
            <div className={styles.problemGrid}>
              {c.masalah.items.map((item) => (
                <article className={styles.problemCard} key={item.index}>
                  <span className={styles.problemIndex}>{item.index}</span>
                  <h3>{item.title}</h3>
                  <p>{item.body}</p>
                </article>
              ))}
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
