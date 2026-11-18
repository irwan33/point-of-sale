import Image from 'next/image';

import { masalahContent as c } from '@/content/masalah';

import styles from '../app/masalah.module.css';

export function Masalah() {
  return (
    <section id="masalah" className={styles.section} aria-labelledby="masalah-title">
      <div className={styles.shell}>
        <p className={styles.label}>{c.label}</p>
        <h2 id="masalah-title" className={styles.title}>
          {c.title}
        </h2>
        <div className={styles.grid}>
          {c.cards.map((card) => (
            <article
              key={card.index}
              className={`${styles.card} ${card.tone === 'dark' ? styles.cardDark : ''} ${
                card.tone === 'card' ? styles.cardNeutral : ''
              } ${card.tone === 'acid' ? styles.cardAcid : ''}`}
            >
              {card.tone === 'dark' ? (
                <Image
                  className={styles.texture}
                  src={c.texture.src}
                  width={c.texture.width}
                  height={c.texture.height}
                  alt={c.texture.alt}
                  aria-hidden="true"
                  loading="lazy"
                />
              ) : (
                <span className={styles.dots} aria-hidden="true" />
              )}
              <div className={styles.content}>
                <span className={styles.index}>{card.index}</span>
                <h3>{card.title}</h3>
                <p className={styles.body}>{card.body}</p>
                <p className={styles.answer}>
                  <span>{card.answerLabel}</span> {card.answer}
                </p>
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
