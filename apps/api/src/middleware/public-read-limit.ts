import { getAuth } from '@hono/clerk-auth';
import type { Context, MiddlewareHandler } from 'hono';
import { clientIp, rateLimitKeyForIp } from '../lib/client-ip.js';
import { checkRateLimit } from '../lib/rate-limit.js';
import { isOwnServerRead } from '../lib/service-key.js';

/**
 * Per-IP limits on the public read routes, which anyone can call without an
 * account. Generous on purpose: they stop a script from hammering the
 * database, not a person browsing. A search runs fuzzy matching over every
 * artist and event, so it gets the tighter budget; a list or filter read is
 * indexed and cheap.
 *
 * - `search`: 120 a minute. The search field debounces at 300ms and fires two
 *   reads a pause, so a person typing steadily stays well under it.
 * - `list`: 600 a minute, ten a second.
 * - `detail`: 1,200 a minute. One event, venue or artist by its id or slug, an
 *   indexed lookup, and a page opens several at once (the event, its related
 *   shows, who else is watching).
 * - `sitemap`: 30 a minute. The whole public catalog in one answer, so the
 *   easiest thing to scrape. The web reads it through the catalog cache (and
 *   is exempt), so a person never calls it; a search engine fetches
 *   sitemap.xml from the web, not this route.
 */
export const PUBLIC_READ_LIMITS = {
  search: { max: 120, windowMs: 60 * 1000 },
  list: { max: 600, windowMs: 60 * 1000 },
  detail: { max: 1200, windowMs: 60 * 1000 },
  sitemap: { max: 30, windowMs: 60 * 1000 },
} as const;

export type PublicReadTier = keyof typeof PUBLIC_READ_LIMITS;

export const RATE_LIMITED_ERROR = 'Rate limit exceeded. Try again later.';

/**
 * The bucket a caller's reads count against: a signed-in user's own, so
 * people sharing one address (an office, a venue's wifi) never drain each
 * other's budget, otherwise the visitor's IP (IPv6 by its /64). Read after
 * `clerkAuth` where the route runs it; on a route without it every caller is
 * keyed by IP.
 */
function callerKey(ctx: Context): string {
  const userId = getAuth(ctx)?.userId;
  return userId ? `user:${userId}` : rateLimitKeyForIp(clientIp(ctx));
}

/**
 * Limits a public read per caller (see `callerKey`). The web project's own
 * server is exempt: its reads are shared by every visitor through the catalog
 * cache, and all of them reach the API from Vercel's addresses, so one bucket
 * would let a crawl of the site 429 every page. The anonymous ones are bounded by
 * the catalog cache instead: one API read serves every visitor until it
 * revalidates. A browser calling the API directly is limited here.
 *
 * Fails open: these routes read the same database straight after, so a store
 * outage has already taken them, and a limiter error must not take the rest.
 */
export const publicReadLimit =
  (
    tier: PublicReadTier | ((ctx: Context) => PublicReadTier),
  ): MiddlewareHandler =>
  async (ctx, next) => {
    if (isOwnServerRead(ctx)) {
      await next();
      return;
    }
    const resolved = typeof tier === 'function' ? tier(ctx) : tier;
    const { max, windowMs } = PUBLIC_READ_LIMITS[resolved];
    const { allowed, retryAfterMs } = await checkRateLimit(
      `public-read:${resolved}:${callerKey(ctx)}`,
      max,
      windowMs,
      { onStoreError: 'allow' },
    );
    if (!allowed) {
      ctx.header(
        'Retry-After',
        String(Math.max(1, Math.ceil(retryAfterMs / 1000))),
      );
      return ctx.json({ success: false, error: RATE_LIMITED_ERROR }, 429);
    }
    await next();
  };
