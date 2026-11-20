import { redirect } from 'next/navigation';

export const dynamic = 'force-dynamic';

export default function RootPage() {
  redirect(process.env.LANDING_URL ?? 'http://127.0.0.1:3300/');
}
