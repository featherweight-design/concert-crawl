import { Hono } from 'hono';
import {
  HIDING_MATCH_STATUSES,
  artists,
  auditLog,
  crawlRuns,
  db,
  events,
  priceSubmissions,
  venues,
} from '@concert-crawl/db';
import {
  SCHEDULED_STATUSES,
  upcomingEventConditions,
} from '@concert-crawl/db/upcoming-events';
import { and, asc, eq, exists, max, notInArray, sql } from 'drizzle-orm';

import { markPublicRead } from '../lib/edge-cache.js';
import { publicReadLimit } from '../middleware/public-read-limit.js';
import { billsCanonicalName } from '../lib/event-billing.js';
import { apiLogger } from '../lib/logger.js';
import { todayInDenver } from '../lib/time.js';

export const catalogRouter = new Hono();

// The data generation stamp for the web's shared catalog cache (caching skill,
// section 3). It is derived, never stored: the newest crawl run, admin action or
// community price submission, whichever is later. A crawl or an admin edit moves it, so every cached catalog
// read keyed on it retires on its own, with no list of what to invalidate and no
// dependence on a revalidate call having fired. Moving when nothing user-visible
// changed (a skipped crawl, an unrelated admin action) only costs a refetch.
//
// Public and tiny, no personal data. `no-store`: the web reads it through its own
// 60 s cache, and a second cache window here would stack staleness to two
// minutes. A run row is inserted when a venue's crawl finishes, after its events
// are written, so a read that sees the new stamp sees the new events.
catalogRouter.get('/generation', publicReadLimit('list'), async (ctx) => {
  const [[crawl], [audit], [price]] = await Promise.all([
    db.select({ latest: max(crawlRuns.createdAt) }).from(crawlRuns),
    db.select({ latest: max(auditLog.createdAt) }).from(auditLog),
    db
      .select({ latest: max(priceSubmissions.createdAt) })
      .from(priceSubmissions),
  ]);
  const stamps = [crawl?.latest, audit?.latest, price?.latest].flatMap(
    (value) => (value ? [value.getTime()] : []),
  );
  const generation = stamps.length > 0 ? String(Math.max(...stamps)) : '0';
  ctx.header('Cache-Control', 'no-store');
  return ctx.json({ success: true, data: { generation } });
});

/**
 * The most rows each list returns. Sized so the whole answer stays under the
 * web's 2 MB fetch-cache entry limit (about 70 bytes a row) and well under a
 * sitemap's 50,000 URLs. Denver has a few thousand upcoming shows, so a list
 * that reaches its cap is logged rather than silently cut.
 */
export const SITEMAP_LIMITS = {
  events: 10_000,
  venues: 1_000,
  artists: 10_000,
} as const;

const warnIfCapped = (list: keyof typeof SITEMAP_LIMITS, rows: number) => {
  if (rows >= SITEMAP_LIMITS[list]) {
    apiLogger.warn({ list, rows }, 'sitemap list reached its cap');
  }
};

// The public pages a search engine should find (the web's sitemap.xml): every
// scheduled show still to come at an active venue (cancelled and postponed
// included, as the detail page keeps rendering them), every active venue, and
// every visible artist billed on one of those shows. These are the rules the
// detail routes apply, so the sitemap never lists a page that answers 404.
// Ids, slugs and an update time only: no personal data, the same for every
// caller, so the edge may hold it.
catalogRouter.get('/sitemap', publicReadLimit('sitemap'), async (ctx) => {
  const upcomingAtActiveVenue = and(
    ...upcomingEventConditions({
      from: todayInDenver(),
      statuses: SCHEDULED_STATUSES,
    }),
    eq(venues.active, true),
  );
  const [eventRows, venueRows, artistRows] = await Promise.all([
    db
      .select({ id: events.id, updatedAt: events.updatedAt })
      .from(events)
      .innerJoin(venues, eq(events.venueId, venues.id))
      .where(upcomingAtActiveVenue)
      .orderBy(asc(events.date), asc(events.id))
      .limit(SITEMAP_LIMITS.events),
    db
      .select({ slug: venues.slug, updatedAt: venues.updatedAt })
      .from(venues)
      .where(eq(venues.active, true))
      .orderBy(asc(venues.slug))
      .limit(SITEMAP_LIMITS.venues),
    // A semi-join: each artist stops at its first billed show, rather than
    // joining every artist to every show and de-duplicating.
    db
      .select({ slug: artists.slug, updatedAt: artists.updatedAt })
      .from(artists)
      .where(
        and(
          // Either mark keeps a row off the sitemap, as it does in follows
          // (`artist-follows.ts`) and the artist info route.
          eq(artists.hidden, false),
          notInArray(artists.matchStatus, [...HIDING_MATCH_STATUSES]),
          exists(
            db
              .select({ one: sql`1` })
              .from(events)
              .innerJoin(venues, eq(events.venueId, venues.id))
              .where(
                and(
                  billsCanonicalName(artists.canonicalName),
                  upcomingAtActiveVenue,
                ),
              ),
          ),
        ),
      )
      .orderBy(asc(artists.slug))
      .limit(SITEMAP_LIMITS.artists),
  ]);
  warnIfCapped('events', eventRows.length);
  warnIfCapped('venues', venueRows.length);
  warnIfCapped('artists', artistRows.length);
  markPublicRead(ctx);
  return ctx.json({
    success: true,
    data: { events: eventRows, venues: venueRows, artists: artistRows },
  });
});
