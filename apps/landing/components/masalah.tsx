import Image from 'next/image';

import { masalahContent as c } from '@/content/masalah';

import styles from '../app/masalah.module.css';

type MasalahProps = {
  showCta?: boolean;
};

type MasalahCard = {
  index: string;
  tone: 'dark' | 'card' | 'acid';
  title: string;
  lines?: readonly string[];
  body: string;
  answerLabel?: string;
  answer?: string;
  icon: 'calculator' | 'document' | null;
};

const cards = c.cards as readonly MasalahCard[];

function CardIcon({ name }: { name: 'calculator' | 'document' }) {
  if (name === 'calculator') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <rect x="5" y="3" width="14" height="18" rx="2" />
        <path d="M8 7h8M8 11h1M11.5 11h1M15 11h1M8 14h1M11.5 14h1M15 14h1M8 17h1M11.5 17h1M15 17h1" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M6 3h8l4 4v14H6z" />
      <path d="M14 3v5h5M9 12h6M9 15h6M9 18h4" />
    </svg>
  );
}

export function Masalah({ showCta = false }: MasalahProps) {
  return (
    <section id="masalah" className={styles.section} aria-labelledby="masalah-title">
      <div className={styles.shell}>
        <p className={styles.label}>{c.label}</p>
        <h2 id="masalah-title" className={styles.title}>
          {c.title}
        </h2>
        <div className={styles.grid}>
          {cards.map((card) => {
            const isLarge = card.tone === 'dark';
            if (isLarge) {
              return (
                <article key={card.index} className={`${styles.card} ${styles.cardDark}`}>
                  <span className={styles.media} aria-hidden="true">
                    <Image
                      className={styles.texture}
                      src={c.texture.src}
                      width={c.texture.width}
                      height={c.texture.height}
                      alt={c.texture.alt}
                      aria-hidden="true"
                      loading="lazy"
                    />
                    <span className={styles.shade} />
                  </span>
                  <div className={`${styles.content} ${styles.contentLarge}`}>
                    <span className={styles.badge}>
                      {c.badge} {card.index}
                    </span>
                    <h3 className={styles.largeTitle}>
                      {(card.lines ?? [card.title]).map((line) => (
                        <span className={styles.titleLine} key={line}>
                          {line}{' '}
                        </span>
                      ))}
                    </h3>
                    <p className={styles.largeBody}>{card.body}</p>
                    {card.answer && (
                      <p className={styles.largeAnswer}>
                        <span>{card.answerLabel}</span> {card.answer}
                      </p>
                    )}
                  </div>
                </article>
              );
            }
            return null;
          })}

          <div className={styles.stack}>
            {cards.map((card) => {
              if (card.tone === 'dark') return null;
              return (
                <article
                  key={card.index}
                  className={`${styles.card} ${styles.cardSmall} ${
                    card.tone === 'card' ? styles.cardNeutral : styles.cardAcid
                  }`}
                >
                  <span className={styles.dots} aria-hidden="true" />
                  <div className={`${styles.content} ${styles.contentSmall}`}>
                    <span className={styles.iconBox} aria-hidden="true">
                      <CardIcon name={card.icon ?? 'calculator'} />
                    </span>
                    <h3 className={styles.smallTitle}>{card.title}</h3>
                    <p className={styles.smallAnswer}>
                      <span className={styles.srOnly}>{card.answerLabel} </span>
                      <span aria-hidden="true">→ </span>
                      {card.answer}
                    </p>
                  </div>
                </article>
              );
            })}
          </div>

          {showCta && (
            <a href={c.cta.href} className={styles.cta}>
              <span className={styles.ctaCopy}>
                <span className={styles.ctaBadge}>{c.cta.badge}</span>
                <span className={styles.ctaTitle}>{c.cta.title}</span>
              </span>
              <span className={styles.ctaArrow} aria-hidden="true">
                <svg viewBox="0 0 24 24">
                  <path d="M5 12h14M13 6l6 6-6 6" />
                </svg>
              </span>
            </a>
          )}
        </div>
      </div>
    </section>
  );
}
