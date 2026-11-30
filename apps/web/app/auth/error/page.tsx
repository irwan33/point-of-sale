import { GoogleButton } from '@/components/auth/google-button';
import { authErrorFor } from '@/lib/auth-errors';

export const metadata = { referrer: 'no-referrer' };

export default async function AuthErrorPage({
  searchParams,
}: {
  searchParams: Promise<{ alasan?: string }>;
}) {
  const { alasan } = await searchParams;
  const error = authErrorFor(alasan);
  return (
    <main style={{ maxWidth: 480, margin: '64px auto', padding: '0 16px' }}>
      <h1 data-testid="auth-error-title">{error.title}</h1>
      <p role="alert" data-testid="auth-error-message">
        {error.message}
      </p>
      <GoogleButton href="/api/v1/auth/google/start?mode=LOGIN" />
    </main>
  );
}
