'use client';

import { useQuery } from '@tanstack/react-query';
import { FEATURE_LABELS, type Entitlements, type FeatureCode } from '@pos/shared';

import { apiFetch, ApiError } from '@/lib/api';

export function useEntitlements(enabled = true) {
  return useQuery({
    queryKey: ['entitlements'],
    queryFn: () => apiFetch<Entitlements>('/entitlements'),
    enabled,
    staleTime: 30_000,
  });
}

export function hasFeature(entitlements: Entitlements | undefined, feature: FeatureCode): boolean {
  return Boolean(entitlements?.features[feature]);
}

export function isFeatureNotInPlanError(error: unknown): boolean {
  return error instanceof ApiError && error.code === 'fitur_tidak_tersedia';
}

export function featureUnavailableText(feature: FeatureCode): string {
  return `Fitur ${FEATURE_LABELS[feature]} tersedia di paket yang lebih tinggi.`;
}
