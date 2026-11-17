import { formatIDR } from '@pos/shared';

export function Money({ value, className }: { value: number; className?: string }) {
  return <span className={className}>{formatIDR(value)}</span>;
}
