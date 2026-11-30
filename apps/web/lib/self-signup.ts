/** Flag pendaftaran mandiri dibaca saat request (bukan saat build); default mati. */
export function selfSignupEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.SELF_SIGNUP_ENABLED === 'true';
}
