import { timingSafeEqual } from 'node:crypto';
import type { Context } from 'hono';

/**
 * The header the web server's anonymous catalog reads carry instead of
 * `x-service-key`. It holds the same secret, but nothing but the public-read
 * limiter reads it, so a cached anonymous answer can never differ from what a
 * logged-out visitor would get (apps/web/src/lib/api.ts, `anonymousRequest`).
 */
export const CATALOG_READ_KEY_HEADER = 'x-catalog-read-key';

/** `provided` equals INTERNAL_API_SECRET, in constant time. Unset never matches. */
function matchesServiceSecret(provided: string | undefined): boolean {
  const secret = process.env['INTERNAL_API_SECRET'];
  if (!secret || !provided) return false;
  const expectedBuf = Buffer.from(secret);
  const providedBuf = Buffer.from(provided);
  if (expectedBuf.length !== providedBuf.length) return false;
  return timingSafeEqual(expectedBuf, providedBuf);
}

/**
 * Whether the request carries `x-service-key` equal to INTERNAL_API_SECRET,
 * the shared secret the web server sends on its own calls. Compared in
 * constant time; an unset or empty secret never matches. The one check every
 * caller uses, so the comparison cannot drift between them.
 */
export function hasServiceKey(ctx: Context): boolean {
  return matchesServiceSecret(ctx.req.header('x-service-key'));
}

/**
 * Whether the request comes from the web project's own server: the service
 * key, or the catalog-read key its anonymous reads send. Used only to exempt
 * those reads from per-IP limits, never to change what a route answers.
 */
export function isOwnServerRead(ctx: Context): boolean {
  return (
    hasServiceKey(ctx) ||
    matchesServiceSecret(ctx.req.header(CATALOG_READ_KEY_HEADER))
  );
}
