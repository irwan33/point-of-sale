export function monthIndex(date: Date): number {
  return date.getUTCFullYear() * 12 + date.getUTCMonth();
}

export function parseDateOnly(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

export interface DepreciationAsset {
  acquisitionDate: Date;
  cost: number;
  salvageValue: number;
  usefulLifeMonths: number;
  voidedAt?: Date | null;
}

export function monthlyDepreciation(asset: DepreciationAsset): number {
  if (asset.voidedAt || asset.usefulLifeMonths <= 0) {
    return 0;
  }

  const depreciable = Math.max(0, asset.cost - asset.salvageValue);
  return depreciable / asset.usefulLifeMonths;
}

export function accumulatedDepreciation(asset: DepreciationAsset, asOf: Date): number {
  if (asset.voidedAt) {
    return 0;
  }

  const start = monthIndex(asset.acquisitionDate);
  const end = monthIndex(asOf);
  const lifeEnd = start + asset.usefulLifeMonths - 1;
  const months = Math.min(end, lifeEnd) - start + 1;

  if (months <= 0) {
    return 0;
  }

  return Math.min(
    Math.max(0, asset.cost - asset.salvageValue),
    monthlyDepreciation(asset) * months,
  );
}

export function depreciationForPeriod(
  asset: DepreciationAsset,
  from: Date,
  to: Date,
): number {
  if (asset.voidedAt) {
    return 0;
  }

  const start = monthIndex(asset.acquisitionDate);
  const lifeEnd = start + asset.usefulLifeMonths - 1;
  const periodStart = monthIndex(from);
  const periodEnd = monthIndex(to);
  const first = Math.max(start, periodStart);
  const last = Math.min(lifeEnd, periodEnd, monthIndex(to));
  const months = last - first + 1;

  if (months <= 0) {
    return 0;
  }

  return Math.min(
    Math.max(0, asset.cost - asset.salvageValue),
    monthlyDepreciation(asset) * months,
  );
}
