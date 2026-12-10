/**
 * Batas pool koneksi per PrismaClient. Bawaan Prisma = jumlah CPU x 2 + 1 (ratusan di server hosting
 * 72 core), sedangkan hosting bersama membatasi koneksi per user database. Ada dua client (admin dan
 * tenant), jadi total = 2 x batas. `connection_limit` yang sudah ada di URL tidak ditimpa.
 */
export function withConnectionLimit(
  url: string | undefined,
  limit = process.env.DB_CONNECTION_LIMIT || '3',
): string | undefined {
  if (!url) return url;
  const parsed = new URL(url);
  if (!parsed.searchParams.has('connection_limit'))
    parsed.searchParams.set('connection_limit', limit);
  return parsed.toString();
}
