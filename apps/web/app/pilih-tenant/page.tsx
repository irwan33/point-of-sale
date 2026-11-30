import { GoogleButton } from '@/components/auth/google-button';
import { centralApi } from '@/lib/central-api';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Pilih usaha', referrer: 'no-referrer' as const };

const ROLE_LABELS = { OWNER: 'Pemilik', MANAGER: 'Manajer' } as const;
type Tenant = { slug: string; name: string; role: keyof typeof ROLE_LABELS };

export default async function PilihTenantPage() {
  const result = await centralApi<{ tenants: Tenant[] }>('/auth/google/tenants');
  const tenants = result.data?.tenants ?? [];
  return (
    <main style={{ maxWidth: 480, margin: '64px auto', padding: '0 16px' }}>
      <h1>Pilih usaha</h1>
      {!result.data ? (
        <div role="alert" data-testid="picker-expired">
          <p>Sesi pemilihan usaha sudah kedaluwarsa. Masuk lagi dengan Google.</p>
          <GoogleButton href="/api/v1/auth/google/start?mode=LOGIN" />
        </div>
      ) : tenants.length === 0 ? (
        <p role="alert" data-testid="picker-empty">Akun Google ini tidak memiliki akses dashboard ke usaha mana pun.</p>
      ) : (
        <ul data-testid="tenant-list" style={{ listStyle: 'none', padding: 0, display: 'grid', gap: 12 }}>
          {tenants.map((tenant) => (
            <li key={tenant.slug}>
              {/* Form POST biasa agar API membalas 302 handoff langsung ke subdomain tenant. */}
              <form method="post" action="/api/v1/auth/google/select-tenant">
                <input type="hidden" name="tenant" value={tenant.slug} />
                <button type="submit" data-testid={`tenant-${tenant.slug}`} style={{ width: '100%', textAlign: 'left', padding: 12 }}>
                  <strong>{tenant.name}</strong> <span data-testid="tenant-role">{ROLE_LABELS[tenant.role]}</span>
                </button>
              </form>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
