'use client';

import { useEffect, useRef, useState } from 'react';

import { heroContent } from '@/content/hero';

import styles from '../app/landing.module.css';

/**
 * `loginHref`: halaman /masuk di domain pusat (email + password + kode -> usaha -> peran -> PIN).
 * `signupHref`: halaman /daftar; null bila pendaftaran mandiri mati (tombol Daftar disembunyikan).
 */
export function Navbar({ loginHref = heroContent.login.href, signupHref = null }: { loginHref?: string; signupHref?: string | null }) {
  const [active, setActive] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  function closeMenu() {
    setOpen(false);
    toggleRef.current?.focus();
  }

  useEffect(() => {
    if (!open) return;
    panelRef.current?.querySelector<HTMLAnchorElement>('a')?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        closeMenu();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open]);

  function choose(label: string) {
    setActive(label);
    closeMenu();
  }

  return (
    <header className={styles.header}>
      <div className={styles.headerInner}>
        <a href="#hero" className={styles.brand} aria-label={`${heroContent.brand} beranda`}>
          {/* img biasa: /_next/image sengaja 404 lewat proxy (test:routing). */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/uby-kasir-light-bg.png" alt="Uby kasir" width={1006} height={498} className={styles.brandLogo} />
          <span className={styles.brandNote}>{heroContent.brandNote}</span>
        </a>

        <nav className={styles.desktopNav} aria-label={heroContent.navLabel}>
          {heroContent.nav.map((item) => (
            <a
              key={item.href}
              href={item.href}
              className={`${styles.navPill} ${active === item.label ? styles.navPillActive : ''}`}
              aria-current={active === item.label ? 'page' : undefined}
              onClick={() => choose(item.label)}
            >
              {item.label}
            </a>
          ))}
        </nav>

        <div className={styles.headerActions}>
          <a href={loginHref} className={styles.loginButton} data-testid="login-button">
            {heroContent.login.label}
          </a>
          {signupHref && (
            <a href={signupHref} className={styles.demoButton} data-testid="navbar-signup">
              {heroContent.signupLabel}
            </a>
          )}
          <a href={heroContent.demo.href} className={signupHref ? styles.loginButton : styles.demoButton}>
            {heroContent.demo.label}
          </a>
          <button
            ref={toggleRef}
            type="button"
            className={styles.menuButton}
            aria-expanded={open}
            aria-controls="mobile-navigation"
            aria-label={open ? heroContent.menuClose : heroContent.menuOpen}
            onClick={() => {
              if (open) closeMenu();
              else setOpen(true);
            }}
          >
            <span aria-hidden="true">{open ? '×' : '☰'}</span>
          </button>
        </div>

        {open && (
          <div className={styles.mobilePanel} id="mobile-navigation" ref={panelRef}>
            <nav aria-label={heroContent.navLabel}>
              {heroContent.nav.map((item) => (
                <a
                  key={item.href}
                  href={item.href}
                  className={active === item.label ? styles.mobileLinkActive : undefined}
                  aria-current={active === item.label ? 'page' : undefined}
                  onClick={() => choose(item.label)}
                >
                  {item.label}
                </a>
              ))}
              <a href={loginHref} className={styles.mobileCta} onClick={closeMenu}>
                {heroContent.login.label}
              </a>
              {signupHref && (
                <a href={signupHref} className={styles.mobileDemo} onClick={closeMenu} data-testid="mobile-signup">
                  {heroContent.signupLabel}
                </a>
              )}
              <a href={heroContent.demo.href} className={signupHref ? styles.mobileCta : styles.mobileDemo} onClick={closeMenu}>
                {heroContent.demo.label}
              </a>
            </nav>
          </div>
        )}
      </div>
    </header>
  );
}
