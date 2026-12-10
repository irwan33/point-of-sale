import Image from 'next/image';

import { heroContent } from '@/content/hero';
import { featuresContent } from '@/content/sections';

import styles from '../app/landing.module.css';

// Ilustrasi fitur dari HTML/SVG (bukan screenshot) agar tajam di semua layar; semua dekoratif kecuali gambar kasir.
const v = heroContent.visual;
const f = featuresContent.cards;

export function HeroVisual() {
  return (
    <figure className={styles.heroVisual} aria-label={v.label}>
      <div className={styles.browser}>
        <div className={styles.browserBar} aria-hidden="true">
          <span />
          <span />
          <span />
          <em>{v.url}</em>
        </div>
        <Image
          src={v.image}
          alt={v.alt}
          width={1176}
          height={800}
          priority
          sizes="(max-width: 980px) 92vw, 46vw"
          className={styles.browserShot}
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

export function PosMock() {
  return (
    <div className={styles.mockPos} aria-hidden="true">
      <Image src={v.image} alt="" width={1176} height={800} sizes="(max-width: 980px) 90vw, 40vw" className={styles.mockPosShot} />
      <div className={styles.kdsTicket}>
        <span className={styles.kdsTag}>Dapur</span>
        <strong>Meja 4</strong>
        <span>2× Caramel Latte</span>
        <span>+ extra shot</span>
      </div>
    </div>
  );
}

export function StockMock() {
  return (
    <ul className={styles.mockStock} aria-hidden="true">
      {f.stock.rows.map((row) => (
        <li key={row.name} className={row.low ? styles.stockLow : undefined}>
          <span>{row.name}</span>
          <b>{row.left}</b>
          <i style={{ ['--level' as string]: row.level }} />
        </li>
      ))}
    </ul>
  );
}

export function HppMock() {
  return (
    <div className={styles.mockHpp} aria-hidden="true">
      <strong>{f.hpp.menu}</strong>
      {f.hpp.lines.map((line) => (
        <div key={line.label}>
          <span>{line.label}</span>
          <b>{line.value}</b>
        </div>
      ))}
      <div className={styles.marginRow}>
        <span>Margin</span>
        <b>{f.hpp.margin}</b>
      </div>
    </div>
  );
}

export function ReportMock() {
  return (
    <svg className={styles.mockChart} viewBox="0 0 320 140" aria-hidden="true">
      <defs>
        <linearGradient id="area" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="#9fd36f" stopOpacity="0.55" />
          <stop offset="1" stopColor="#9fd36f" stopOpacity="0" />
        </linearGradient>
      </defs>
      {[30, 65, 100].map((y) => (
        <line key={y} x1="0" x2="320" y1={y} y2={y} stroke="rgba(13,17,23,0.08)" />
      ))}
      <path d="M0 110 L40 96 L80 102 L120 74 L160 80 L200 52 L240 60 L280 34 L320 26 L320 140 L0 140 Z" fill="url(#area)" />
      <path d="M0 110 L40 96 L80 102 L120 74 L160 80 L200 52 L240 60 L280 34 L320 26" fill="none" stroke="#3b6614" strokeWidth="2.5" />
      <path d="M0 124 L40 120 L80 122 L120 112 L160 116 L200 104 L240 108 L280 98 L320 94" fill="none" stroke="#ff8a3d" strokeWidth="2" strokeDasharray="4 4" />
    </svg>
  );
}

export function QrMock() {
  // Pola QR tiruan (bukan kode yang bisa dipindai).
  const cells = [
    '1110111', '1010101', '1110111', '0001000', '1101011', '0110110', '1011101',
  ];
  return (
    <div className={styles.mockQr} aria-hidden="true">
      <svg viewBox="0 0 7 7" shapeRendering="crispEdges">
        {cells.flatMap((row, y) =>
          [...row].map((bit, x) => (bit === '1' ? <rect key={`${x}-${y}`} x={x} y={y} width="1" height="1" /> : null)),
        )}
      </svg>
      <div>
        <strong>Meja 4</strong>
        <span>Pindai untuk memesan</span>
      </div>
    </div>
  );
}

export function TeamMock() {
  return (
    <ul className={styles.mockTeam} aria-hidden="true">
      {f.team.roles.map((role, index) => (
        <li key={role}>
          <i data-tone={index} />
          {role}
        </li>
      ))}
    </ul>
  );
}
