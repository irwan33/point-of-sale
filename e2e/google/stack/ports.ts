export const PORTS = {
  proxy: 3900,
  web: 3910,
  webSignupOff: 3911,
  api: 3920,
  landing: 3930,
  landingSignupOff: 3931,
  oidc: 3940,
  oidcControl: 3941,
} as const;

export const CENTRAL = `http://localhost:${PORTS.proxy}`;
export const tenantUrl = (slug: string, path = '/') => `http://${slug}.localhost:${PORTS.proxy}${path}`;
