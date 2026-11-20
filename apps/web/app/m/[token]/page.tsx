import { CustomerApp } from '@/components/customer/customer-app';

export default async function TableMenuPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <CustomerApp mode="QR" token={token} />;
}
