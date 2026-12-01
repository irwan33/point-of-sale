import { ForgotPasswordForm } from '@/components/auth/account-pages';

export const metadata = { title: 'Lupa password', referrer: 'same-origin' as const };

export default function LupaPasswordPage() {
  return <ForgotPasswordForm />;
}
