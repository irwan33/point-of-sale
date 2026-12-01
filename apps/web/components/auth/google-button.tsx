type GoogleButtonProps = {
  href: string;
  mode?: 'signin' | 'signup' | 'continue';
  fullWidth?: boolean;
};

const LABELS = { signin: 'Masuk dengan Google', signup: 'Daftar dengan Google', continue: 'Lanjutkan dengan Google' } as const;

/**
 * Tombol mengikuti Google Sign-In branding guidelines (tema terang): latar #FFFFFF,
 * garis #747775 1px, teks #1F1F1F Roboto Medium 14/20, logo "G" empat warna resmi
 * tanpa perubahan warna/bentuk, tinggi 40px, sudut 4px.
 */
export function GoogleButton({ href, mode = 'signin', fullWidth = false }: GoogleButtonProps) {
  return (
    <a
      href={href}
      data-testid="google-button"
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: fullWidth ? '100%' : undefined,
        boxSizing: 'border-box',
        gap: 10,
        height: 40,
        padding: '0 12px',
        background: '#FFFFFF',
        border: '1px solid #747775',
        borderRadius: 4,
        color: '#1F1F1F',
        fontFamily: "'Roboto', Arial, sans-serif",
        fontWeight: 500,
        fontSize: 14,
        lineHeight: '20px',
        textDecoration: 'none',
      }}
    >
      <svg aria-hidden="true" data-testid="google-logo" width="20" height="20" viewBox="0 0 48 48">
        <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
        <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
        <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
        <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
      </svg>
      <span>{LABELS[mode]}</span>
    </a>
  );
}
