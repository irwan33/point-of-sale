import type { Metadata } from 'next';

import { privacyContent as c } from '@/content/privacy';

import styles from '../legal.module.css';

export const metadata: Metadata = { title: `${c.title} — UbyKasir` };

export default function PrivacyPage() {
  return (
    <div className={styles.page}>
      <main className={styles.main}>
        <p className={styles.eyebrow}>UbyKasir / Info</p>
        <h1 className={styles.title}>{c.title}</h1>
        <p className={styles.meta}>
          Versi {c.version} · Diperbarui {c.updated}
        </p>
        {c.intro.map((text) => (
          <p key={text}>{text}</p>
        ))}

        {c.sections.map((section, index) => (
          <section key={section.title} className={styles.section}>
            <h2>
              {index + 1}. {section.title}
            </h2>
            {'lead' in section && <p>{section.lead}</p>}
            {'items' in section && (
              <ul>
                {section.items.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            )}
            {'paragraphs' in section &&
              section.paragraphs.map((text) => (
                <p key={text}>{text}</p>
              ))}
          </section>
        ))}

        <a href="/" className={styles.back}>
          {c.back}
        </a>
      </main>
    </div>
  );
}
