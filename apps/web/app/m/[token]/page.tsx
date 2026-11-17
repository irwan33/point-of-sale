import { CustomerApp } from '@/components/customer/customer-app';

export default function TableMenuPage({ params }: { params: { token: string } }) {
  return <CustomerApp mode="QR" token={params.token} />;
}
