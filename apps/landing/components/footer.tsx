import Link from 'next/link';

import { footerContent as c } from '@/content/footer';

import styles from '../app/footer.module.css';
import { NewsletterForm } from './newsletter-form';

export function Footer({ loginHref = '/masuk' }: { loginHref?: string }) {
  const newsletterEnabled = process.env.NEWSLETTER_ENABLED === 'true';
  const year = new Date().getFullYear();

  return (
    <footer className={styles.footer} id="kontak">
      <div className={styles.shell}>
        <div className={styles.footerGrid}>
          <div className={styles.brandCol}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/uby-kasir-light-bg.png" alt={c.businessName} width={1006} height={498} className={styles.brandLogo} />
            <p className={styles.tagline}>{c.tagline}</p>
          </div>
          {c.columns.map((column) => (
            <nav key={column.title} aria-label={column.title} className={styles.column}>
              <h2 className={styles.title}>{column.title}</h2>
              {column.links.map((link) => (
                <Link key={link.href} href={link.href === '/masuk' ? loginHref : link.href} className={styles.link}>
                  {link.label}
                </Link>
              ))}
            </nav>
          ))}

          <div className={styles.column}>
            <h2 className={styles.title}>{c.contact.title}</h2>
            <a href={`mailto:${c.contact.email}`} className={styles.link}>
              {c.contact.email}
            </a>
            {newsletterEnabled && c.contact.showWhatsapp && (
              <a href={c.contact.whatsappHref} className={styles.link}>
                {c.contact.whatsappLabel}
              </a>
            )}
            {newsletterEnabled ? (
              <NewsletterForm />
            ) : (
              c.contact.showWhatsapp && (
                <a href={c.contact.whatsappHref} className={styles.whatsapp}>
                  {c.contact.whatsappLabel}
                </a>
              )
            )}
            {c.socials.length > 0 && (
              <div className={styles.socials}>
                {c.socials.map((social) => (
                  <a key={social.href} href={social.href} className={styles.link}>
                    {social.label}
                  </a>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className={styles.bottom}>
          <span>{`${c.copyright} ${year} ${c.businessName}`}</span>
        </div>
      </div>
    </footer>
  );
}
