import { notFound, redirect } from 'next/navigation';

export const dynamic = 'force-dynamic';

function isLocalAppUrl(value: string): boolean {
  try {
    const host = new URL(value).hostname;
    return host === 'localhost' || host === '127.0.0.1';
  } catch {
    return false;
  }
}

export default function RootPage() {
  if (!isLocalAppUrl(process.env.PUBLIC_APP_URL ?? '')) {
    notFound();
  }
  redirect('http://localhost:3300/');
}
