'use client';

import { useId, useState, type FormEvent } from 'react';

import { footerContent } from '@/content/footer';

import styles from '../app/footer.module.css';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function NewsletterForm() {
  const emailId = useId();
  const consentId = useId();
  const statusId = useId();
  const [email, setEmail] = useState('');
  const [consent, setConsent] = useState(false);
  const [website, setWebsite] = useState('');
  const [status, setStatus] = useState<'idle' | 'sending' | 'success' | 'error'>('idle');
  const [message, setMessage] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!EMAIL_PATTERN.test(email.trim())) {
      setStatus('error');
      setMessage(footerContent.newsletter.invalidEmail);
      return;
    }
    if (!consent) {
      setStatus('error');
      setMessage(footerContent.newsletter.consentRequired);
      return;
    }

    setStatus('sending');
    setMessage('');
    try {
      const response = await fetch('/api/v1/public/newsletter', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          email: email.trim(),
          consent,
          website,
          source: 'landing_footer',
        }),
      });
      if (!response.ok) {
        setStatus('error');
        setMessage(footerContent.newsletter.error);
        return;
      }
      setStatus('success');
      setMessage(footerContent.newsletter.success);
      setEmail('');
      setConsent(false);
    } catch {
      setStatus('error');
      setMessage(footerContent.newsletter.error);
    }
  }

  return (
    <form className={styles.newsletter} onSubmit={submit} noValidate>
      <b className={styles.newsletterTitle}>{footerContent.newsletter.title}</b>
      <p className={styles.newsletterDescription}>{footerContent.newsletter.description}</p>

      <label className={styles.fieldLabel} htmlFor={emailId}>
        {footerContent.newsletter.emailLabel}
      </label>
      <div className={styles.newsletterRow}>
        <input
          id={emailId}
          className={styles.newsletterInput}
          type="email"
          autoComplete="email"
          placeholder={footerContent.newsletter.placeholder}
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          aria-describedby={statusId}
        />
        <button
          className={styles.newsletterButton}
          type="submit"
          disabled={!consent || status === 'sending'}
        >
          {status === 'sending' ? 'Mengirim...' : footerContent.newsletter.button}
        </button>
      </div>

      <div className={styles.honeypot} aria-hidden="true">
        <label htmlFor={`${emailId}-website`}>Website</label>
        <input
          id={`${emailId}-website`}
          name="website"
          tabIndex={-1}
          autoComplete="off"
          value={website}
          onChange={(event) => setWebsite(event.target.value)}
        />
      </div>

      <div className={styles.consentRow}>
        <input
          id={consentId}
          type="checkbox"
          checked={consent}
          onChange={(event) => setConsent(event.target.checked)}
        />
        <label htmlFor={consentId}>
          {footerContent.newsletter.consent}.{' '}
          <a href="/legal/privacy">{footerContent.newsletter.privacyLabel}</a>
        </label>
      </div>

      <p id={statusId} className={styles.status} role="status" aria-live="polite">
        {message}
      </p>
    </form>
  );
}
