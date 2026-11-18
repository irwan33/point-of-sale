import Image from 'next/image';

import { masalahContent as c } from '@/content/masalah';

import styles from '../app/masalah.module.css';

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

export function Masalah() {
  return (
    <section id="masalah" className={styles.section} aria-labelledby="masalah-title">
      <div className={styles.shell}>
        <p className={styles.label}>{c.label}</p>
        <h2 id="masalah-title" className={styles.title}>
          {c.title}
        </h2>
        <div className={styles.grid}>
          {c.cards.map((card) => {
            const isLarge = card.tone === 'dark';
            return (
              <article
                key={card.index}
                className={`${styles.card} ${isLarge ? styles.cardDark : styles.cardSmall} ${
                  card.tone === 'card' ? styles.cardNeutral : ''
                } ${card.tone === 'acid' ? styles.cardAcid : ''}`}
              >
                {isLarge ? (
                  <>
                    <Image
                      className={styles.texture}
                      src={c.texture.src}
                      width={c.texture.width}
                      height={c.texture.height}
                      alt={c.texture.alt}
                      aria-hidden="true"
                      loading="lazy"
                    />
                    <span className={styles.shade} aria-hidden="true" />
                  </>
                ) : (
                  <span className={styles.dots} aria-hidden="true" />
                )}
                <div className={`${styles.content} ${isLarge ? styles.contentLarge : styles.contentSmall}`}>
                  {isLarge ? (
                    <>
                      <span className={styles.badge}>
                        {c.badge} {card.index}
                      </span>
                      <div className={styles.largeBottom}>
                        <h3 className={styles.largeTitle}>
                          {card.lines.map((line) => (
                            <span className={styles.titleLine} key={line}>
                              {line}{' '}
                            </span>
                          ))}
                        </h3>
                        <p className={styles.largeBody}>{card.body}</p>
                        <p className={styles.largeAnswer}>
                          <span>{card.answerLabel}</span> {card.answer}
                        </p>
                      </div>
                    </>
                  ) : (
                    <>
                      <span className={styles.iconBox} aria-hidden="true">
                        <CardIcon name={card.icon} />
                      </span>
                      <h3 className={styles.smallTitle}>{card.title}</h3>
                      <p className={styles.smallBody}>{card.body}</p>
                      <p className={styles.smallAnswer}>
                        <span>{card.answerLabel}</span> {card.answer}
                      </p>
                    </>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
}
