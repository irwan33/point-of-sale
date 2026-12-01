'use client';

import { ownerPinSchema } from '@pos/shared';
import { Button, Input } from '@pos/ui';
import { useEffect, useRef, useState, type FormEvent } from 'react';

type Field = 'name' | 'slug' | 'pin' | 'pinConfirm' | 'consent' | 'captchaToken';
type Errors = Partial<Record<Field | 'form', string>>;
type SlugState = { slug: string; message: string; available: boolean } | null;

const SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]{1,61})[a-z0-9]$/;
const SLUG_MESSAGES: Record<string, string> = {
  taken: 'Alamat ini sudah dipakai usaha lain.',
  reserved: 'Alamat ini dicadangkan sistem. Pilih alamat lain.',
  invalid: 'Gunakan 3–63 huruf kecil, angka, atau strip; tidak diawali atau diakhiri strip.',
};
const FIELD_MESSAGES: Partial<Record<Field, string>> = {
  name: 'Nama usaha wajib 2–120 karakter.',
  slug: SLUG_MESSAGES.invalid,
  pin: 'PIN wajib 4 digit dan tidak mudah ditebak.',
  consent: 'Anda wajib menyetujui Syarat Layanan dan Kebijakan Privasi.',
  captchaToken: 'Selesaikan CAPTCHA.',
};

/** Harus sama dengan CAPTCHA_ACTION di API. */
const TURNSTILE_ACTION = 'register';
const TURNSTILE_SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

type Turnstile = {
  render(element: HTMLElement, options: Record<string, unknown>): string;
  reset(widgetId: string): void;
  remove(widgetId: string): void;
};

function TurnstileWidget(props: { siteKey: string; resetKey: number; onToken: (token: string) => void }) {
  const container = useRef<HTMLDivElement>(null);
  const widgetId = useRef<string | null>(null);
  const { siteKey, onToken } = props;

  useEffect(() => {
    let cancelled = false;
    const mount = () => {
      const turnstile = (window as { turnstile?: Turnstile }).turnstile;
      if (cancelled || !turnstile || !container.current || widgetId.current) return;
      widgetId.current = turnstile.render(container.current, {
        sitekey: siteKey,
        action: TURNSTILE_ACTION,
        callback: onToken,
        'expired-callback': () => onToken(''),
        'error-callback': () => onToken(''),
      });
    };
    let script = document.querySelector<HTMLScriptElement>(`script[src="${TURNSTILE_SCRIPT}"]`);
    if (!script) {
      script = document.createElement('script');
      script.src = TURNSTILE_SCRIPT;
      script.async = true;
      document.head.appendChild(script);
    }
    script.addEventListener('load', mount);
    mount();
    return () => {
      cancelled = true;
      script?.removeEventListener('load', mount);
      const turnstile = (window as { turnstile?: Turnstile }).turnstile;
      if (turnstile && widgetId.current) turnstile.remove(widgetId.current);
      widgetId.current = null;
    };
  }, [siteKey, onToken]);

  useEffect(() => {
    const turnstile = (window as { turnstile?: Turnstile }).turnstile;
    if (props.resetKey > 0 && turnstile && widgetId.current) turnstile.reset(widgetId.current);
  }, [props.resetKey]);

  return <div ref={container} data-testid="turnstile-widget" />;
}

export function RegisterForm(props: {
  email: string;
  baseDomain: string;
  consentVersion: string;
  fakeCaptcha: boolean;
  turnstileSiteKey?: string;
}) {
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [pin, setPin] = useState('');
  const [pinConfirm, setPinConfirm] = useState('');
  const [consent, setConsent] = useState(false);
  const [captchaToken, setCaptchaToken] = useState('');
  // Token Turnstile sekali pakai: setelah ditolak server, widget di-reset untuk token baru.
  const [captchaReset, setCaptchaReset] = useState(0);
  const captchaReady = props.fakeCaptcha || Boolean(props.turnstileSiteKey);
  const [errors, setErrors] = useState<Errors>({});
  const [slugState, setSlugState] = useState<SlugState>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!slug) {
      setSlugState(null);
      return;
    }
    if (!SLUG_PATTERN.test(slug) || slug.includes('--')) {
      setSlugState({ slug, available: false, message: SLUG_MESSAGES.invalid! });
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      fetch(`/api/v1/public/register/slug?slug=${encodeURIComponent(slug)}`, { signal: controller.signal })
        .then((response) => response.json())
        .then((body: { data?: { available: boolean; reason?: string } }) => {
          const result = body.data;
          if (!result) return;
          setSlugState({
            slug,
            available: result.available,
            message: result.available
              ? `Alamat tersedia: ${slug}.${props.baseDomain}`
              : (SLUG_MESSAGES[result.reason ?? 'invalid'] ?? SLUG_MESSAGES.invalid!),
          });
        })
        .catch(() => undefined);
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [slug, props.baseDomain]);

  function validate(): Errors {
    const next: Errors = {};
    if (name.trim().length < 2 || name.trim().length > 120) next.name = FIELD_MESSAGES.name;
    if (!SLUG_PATTERN.test(slug) || slug.includes('--')) next.slug = SLUG_MESSAGES.invalid;
    else if (slugState?.slug === slug && !slugState.available) next.slug = slugState.message;
    const pinResult = ownerPinSchema.safeParse(pin);
    if (!pinResult.success) next.pin = pinResult.error.issues[0]?.message ?? FIELD_MESSAGES.pin;
    if (pinConfirm !== pin) next.pinConfirm = 'Konfirmasi PIN tidak sama.';
    if (!consent) next.consent = FIELD_MESSAGES.consent;
    if (!captchaToken) next.captchaToken = FIELD_MESSAGES.captchaToken;
    return next;
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const next = validate();
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    setSubmitting(true);
    try {
      const response = await fetch('/api/v1/public/register/google', {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ name: name.trim(), slug, pin, consent, consentVersion: props.consentVersion, captchaToken }),
      });
      const body = (await response.json().catch(() => ({}))) as {
        data?: { redirectUrl?: string };
        error?: { message?: string; details?: { field?: Field | 'session'; fields?: Field[] } };
      };
      if (response.ok && body.data?.redirectUrl) {
        window.location.assign(body.data.redirectUrl);
        return;
      }
      const details = body.error?.details;
      const message = body.error?.message ?? 'Pendaftaran gagal. Coba lagi.';
      if (details?.field && details.field !== 'session') {
        setErrors({ [details.field]: message });
      } else if (details?.fields?.length) {
        setErrors(Object.fromEntries(details.fields.map((field) => [field, FIELD_MESSAGES[field] ?? message])));
      } else {
        setErrors({ form: message });
      }
      setCaptchaToken('');
      setCaptchaReset((value) => value + 1);
    } catch {
      setErrors({ form: 'Tidak dapat menghubungi server. Coba lagi.' });
    } finally {
      setSubmitting(false);
    }
  }

  const fieldError = (field: Field) =>
    errors[field] ? (
      <p role="alert" data-testid={`error-${field}`} id={`error-${field}`} className="mt-1 text-[11px] text-out">
        {errors[field]}
      </p>
    ) : null;

  return (
    <form onSubmit={onSubmit} noValidate data-testid="register-form" className="space-y-4">
      <p className="rounded-xl bg-canvas px-3 py-2 text-[12px] text-muted">
        Akun <strong className="text-ink" data-testid="register-email">{props.email}</strong> akan menjadi pemilik usaha.
      </p>
      <label className="block text-[11px] font-semibold text-muted">
        Nama usaha
        <Input className="mt-1" name="name" value={name} onChange={(event) => setName(event.target.value)} aria-invalid={Boolean(errors.name)} />
        {fieldError('name')}
      </label>
      <label className="block text-[11px] font-semibold text-muted">
        Alamat usaha (slug)
        <Input
          className="mt-1"
          name="slug"
          value={slug}
          onChange={(event) => setSlug(event.target.value.trim())}
          aria-invalid={Boolean(errors.slug)}
          autoCapitalize="none"
        />
        {slugState && !errors.slug && (
          <p
            data-testid="slug-status"
            data-available={slugState.available ? 'true' : 'false'}
            className={`mt-1 text-[11px] font-normal ${slugState.available ? 'text-ink' : 'text-out'}`}
          >
            {slugState.message}
          </p>
        )}
        {fieldError('slug')}
      </label>
      <label className="block text-[11px] font-semibold text-muted">
        PIN pemilik (4 digit)
        <Input className="mt-1" name="pin" type="password" inputMode="numeric" maxLength={4} value={pin} onChange={(event) => setPin(event.target.value)} aria-invalid={Boolean(errors.pin)} />
        {fieldError('pin')}
      </label>
      <label className="block text-[11px] font-semibold text-muted">
        Konfirmasi PIN
        <Input
          className="mt-1"
          name="pinConfirm"
          type="password"
          inputMode="numeric"
          maxLength={4}
          value={pinConfirm}
          onChange={(event) => setPinConfirm(event.target.value)}
          aria-invalid={Boolean(errors.pinConfirm)}
        />
        {fieldError('pinConfirm')}
      </label>
      <label className="block text-[12px] text-muted">
        <input name="consent" type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} /> Saya menyetujui{' '}
        <a className="font-semibold text-ink underline" href="/legal/terms" target="_blank" rel="noreferrer">Syarat Layanan</a> dan{' '}
        <a className="font-semibold text-ink underline" href="/legal/privacy" target="_blank" rel="noreferrer">Kebijakan Privasi</a> versi{' '}
        <span data-testid="consent-version">{props.consentVersion}</span>.
        {fieldError('consent')}
      </label>
      <div data-testid="captcha-widget" className="text-[12px] text-muted">
        {props.fakeCaptcha ? (
          <label>
            <input
              name="captcha"
              type="checkbox"
              checked={captchaToken !== ''}
              onChange={(event) => setCaptchaToken(event.target.checked ? 'captcha-test' : '')}
            />{' '}
            Saya bukan robot (CAPTCHA uji)
          </label>
        ) : props.turnstileSiteKey ? (
          <TurnstileWidget siteKey={props.turnstileSiteKey} resetKey={captchaReset} onToken={setCaptchaToken} />
        ) : (
          <p>CAPTCHA belum dikonfigurasi; pendaftaran belum dapat dikirim.</p>
        )}
        {fieldError('captchaToken')}
      </div>
      {errors.form && (
        <p role="alert" data-testid="error-form" className="text-center text-[11px] text-out">
          {errors.form}
        </p>
      )}
      <Button type="submit" variant="dark" className="w-full" disabled={submitting || !captchaReady}>
        {submitting ? 'Membuat usaha…' : 'Buat usaha'}
      </Button>
    </form>
  );
}
