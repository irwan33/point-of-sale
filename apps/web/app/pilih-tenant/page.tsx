import { TenantPicker, type PickerTenant } from '@/components/auth/tenant-picker';
import { centralApi } from '@/lib/central-api';
import { selfSignupEnabled } from '@/lib/self-signup';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Pilih usaha', referrer: 'same-origin' as const };

type Props = { searchParams?: Promise<{ usaha?: string; dari?: string }> };

export default async function PilihTenantPage({ searchParams }: Props) {
  const params = (await searchParams) ?? {};
  const result = await centralApi<{ email: string | null; tenants: PickerTenant[] }>('/auth/google/tenants');
  const canAddTenant = selfSignupEnabled();
  if (!result.data) return <TenantPicker email={null} tenants={[]} expired />;
  if (result.data.tenants.length === 0) {
    return <TenantPicker email={result.data.email} tenants={[]} canAddTenant={canAddTenant} />;
  }
  return (
    <TenantPicker
      email={result.data.email}
      tenants={result.data.tenants}
      preselect={params.usaha}
      current={params.dari}
      canAddTenant={canAddTenant}
    />
  );
}
