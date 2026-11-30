import { centralApi } from '@/lib/central-api';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Undangan staf', referrer: 'no-referrer' as const };

type Invitation = { tenantName: string; staffName: string; email: string; role: 'OWNER' | 'MANAGER' };

export default async function UndanganPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const valid = /^[A-Za-z0-9_-]{20,128}$/.test(token);
  const result = valid ? await centralApi<Invitation>(`/public/invitations/${token}`) : { status: 404, data: null };
  const invitation = result.data;
  return (
    <main style={{ maxWidth: 480, margin: '64px auto', padding: '0 16px' }}>
      <h1>Undangan staf</h1>
      {invitation ? (
        <section data-testid="invitation">
          <p>
            Anda diundang ke <strong data-testid="invitation-tenant">{invitation.tenantName}</strong> sebagai{' '}
            <strong data-testid="invitation-staff">{invitation.staffName}</strong>.
          </p>
          <p>
            Email Google yang akan ditautkan: <strong data-testid="invitation-email">{invitation.email}</strong>
          </p>
          <p>Masuk dengan akun Google yang memakai email tersebut. Email lain akan ditolak.</p>
          <a
            href={`/api/v1/auth/google/start?mode=INVITE&invitation=${encodeURIComponent(token)}`}
            data-testid="invitation-confirm"
            rel="noreferrer"
            style={{ display: 'inline-block', padding: '10px 16px', border: '1px solid #747775', borderRadius: 4 }}
          >
            Konfirmasi
          </a>
        </section>
      ) : (
        <div role="alert" data-testid="invitation-invalid">
          <h2>Tautan tidak valid</h2>
          <p>Tautan undangan ini tidak valid, sudah dipakai, atau sudah kedaluwarsa. Minta tautan baru kepada pemilik usaha.</p>
        </div>
      )}
    </main>
  );
}
