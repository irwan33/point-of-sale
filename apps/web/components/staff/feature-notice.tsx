'use client';

import { type FeatureCode } from '@pos/shared';
import { Button } from '@pos/ui';
import Link from 'next/link';

import { useAuth } from '@/components/providers/auth-provider';
import { featureUnavailableText } from '@/lib/entitlements';

export function FeatureNotice({
  feature,
  className,
  compact = false,
}: {
  feature: FeatureCode;
  className?: string;
  /** Satu baris dengan tautan teks; untuk panel sempit seperti Order detail. */
  compact?: boolean;
}) {
  const { staff } = useAuth();
  if (compact) {
    return (
      <p className={`text-[10px] leading-snug text-muted ${className ?? ''}`}>
        {featureUnavailableText(feature)}
        {staff?.role === 'OWNER' && (
          <>
            {' '}
            <Link href="/app/billing" className="font-semibold text-ink underline">
              Upgrade paket
            </Link>
          </>
        )}
      </p>
    );
  }
  return (
    <div
      className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-soft px-3 py-2 text-[10px] text-muted ${className ?? ''}`}
    >
      <span>{featureUnavailableText(feature)}</span>
      {staff?.role === 'OWNER' && (
        <Link href="/app/billing">
          <Button size="sm" variant="ghost">
            Upgrade paket
          </Button>
        </Link>
      )}
    </div>
  );
}
