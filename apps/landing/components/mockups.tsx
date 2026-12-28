import Image from 'next/image';
import { Fragment } from 'react';

import { heroContent } from '@/content/hero';
import { stepsContent } from '@/content/sections';

import styles from '../app/landing.module.css';

// Screenshot asli (kasir, daftar, produk, PIN) dalam bingkai perangkat; ikon dan busur dari SVG.
const v = heroContent.visual;

export function HeroVisual() {
  return (
    <figure className={styles.heroVisual} aria-label={v.label}>
      <svg className={styles.heroArcs} viewBox="0 0 200 200" aria-hidden="true">
        <defs>
          <linearGradient id="arc" x1="0" x2="1" y1="0" y2="1">
            <stop offset="0" stopColor="#b9a4ff" />
            <stop offset="1" stopColor="#ffb38a" />
          </linearGradient>
        </defs>
        <path d="M40 150 A80 80 0 0 1 150 40" />
        <path d="M70 160 A60 60 0 0 1 160 70" />
      </svg>
      <div className={styles.tablet}>
        <Image
          src={v.image}
          alt={v.alt}
          width={1920}
          height={1200}
          priority
          sizes="(max-width: 980px) 92vw, 50vw"
          className={styles.tabletShot}
        />
      </div>
      <div className={`${styles.floatCard} ${styles.floatOrder}`} aria-hidden="true">
        <strong>{v.order.title}</strong>
        {v.order.items.map((item) => (
          <span key={item}>{item}</span>
        ))}
        <b>{v.order.total}</b>
      </div>
      <div className={`${styles.floatCard} ${styles.floatStock}`} aria-hidden="true">
        <i />
        <span>
          <strong>{v.stock.title}</strong>
          {v.stock.item}
        </span>
      </div>
    </figure>
  );
}

const icons: Record<string, string> = {
  pos: 'M7 3h10v18l-2.5-1.6L12 21l-2.5-1.6L7 21z M9.5 8h5 M9.5 12h5',
  stock: 'M3 7.5 12 3l9 4.5-9 4.5z M3 7.5v9L12 21l9-4.5v-9 M12 12v9',
  hpp: 'M18 6 6 18 M7.5 9a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z M16.5 18a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z',
  reports: 'M4 20V11 M10 20V5 M16 20v-6 M21 20H3',
  qr: 'M4 4h6v6H4z M14 4h6v6h-6z M4 14h6v6H4z M14 14h2v2h-2z M18 18h2v2h-2z M14 18h2 M18 14h2',
  team: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z M2.5 20a6.5 6.5 0 0 1 13 0 M16 4.5a3.5 3.5 0 0 1 0 6.5 M18.5 14.5A6.5 6.5 0 0 1 21.5 20',
};

export function FeatureIcon({ name }: { name: string }) {
  return (
    <span className={styles.featureIcon} data-icon={name} aria-hidden="true">
      <svg viewBox="0 0 24 24">
        <path d={icons[name]} />
      </svg>
    </span>
  );
}

export function StepScreens() {
  return (
    <div className={styles.stepScreens}>
      {stepsContent.screens.map((screen, index) => (
        <Fragment key={screen.src}>
          {index > 0 && (
            <span className={styles.stepArrow} aria-hidden="true">
              ›
            </span>
          )}
          <div className={styles.phone}>
            <i className={styles.phoneNotch} aria-hidden="true" />
            <Image src={screen.src} alt={screen.alt} width={780} height={1604} sizes="(max-width: 640px) 30vw, 12rem" className={styles.phoneShot} />
          </div>
        </Fragment>
      ))}
    </div>
  );
}
