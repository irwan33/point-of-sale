export const OAUTH_COOKIE_NAME = 'google_oauth';
export const OAUTH_COOKIE_PATH = '/api/v1/auth/google/callback';
export const OAUTH_COOKIE_MAX_AGE_SECONDS = 600;

export function serializeOAuthCookie(token: string, secure: boolean): string {
  return `${OAUTH_COOKIE_NAME}=${token}; Path=${OAUTH_COOKIE_PATH}; HttpOnly; SameSite=Lax; Max-Age=${OAUTH_COOKIE_MAX_AGE_SECONDS}${secure ? '; Secure' : ''}`;
}
