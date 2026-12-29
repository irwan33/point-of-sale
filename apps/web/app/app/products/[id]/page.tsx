'use client';

import { uuidSchema } from '@pos/shared';
import { EmptyState, PageHeader } from '@pos/ui';
import { useParams } from 'next/navigation';

import { MenuDetail } from '@/components/staff/menu-detail';

export default function ProductDetailPage() {
  const { id } = useParams<{ id: string }>();
  // Id dari alamat disisipkan ke path API: tolak yang bukan UUID sebelum ada permintaan.
  if (!uuidSchema.safeParse(id).success) {
    return (
      <div>
        <PageHeader title="Detail menu" />
        <EmptyState title="Menu tidak ditemukan" description="Menu ini sudah dihapus atau bukan milik outlet ini." />
      </div>
    );
  }
  return <MenuDetail productId={id} />;
}
