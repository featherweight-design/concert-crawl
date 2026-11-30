import { Hono } from 'hono';
import {
  artists,
  auditLog,
  crawlRuns,
  db,
  events,
  priceSubmissions,
  venues,
} from '@concert-crawl/db';
import { upcomingEventConditions } from '@concert-crawl/db/upcoming-events';
import { and, asc, eq, max } from 'drizzle-orm';

import { markPublicRead } from '../lib/edge-cache.js';
import { billsCanonicalName } from '../lib/event-billing.js';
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
catalogRouter.get('/generation', async (ctx) => {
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
 * The most rows each list returns. A sitemap holds at most 50,000 URLs, so
 * three lists of this size, plus the handful of fixed pages, always fit in one.
 */
export const SITEMAP_LIST_LIMIT = 15_000;

// The public pages a search engine should find (the web's sitemap.xml): every
// show still to come at an active venue, every active venue, and every artist
// billed on one of those shows. The same visibility rules the detail routes and
// the browse lists apply, so the sitemap never lists a page that answers 404.
// Ids, slugs and an update time only: no personal data, the same for every
// caller, so the edge may hold it.
catalogRouter.get('/sitemap', async (ctx) => {
  const today = todayInDenver();
  const upcomingAtActiveVenue = and(
    ...upcomingEventConditions({ from: today }),
    eq(venues.active, true),
  );
  const [eventRows, venueRows, artistRows] = await Promise.all([
    db
      .select({ id: events.id, updatedAt: events.updatedAt })
      .from(events)
      .innerJoin(venues, eq(events.venueId, venues.id))
      .where(upcomingAtActiveVenue)
      .orderBy(asc(events.date), asc(events.id))
      .limit(SITEMAP_LIST_LIMIT),
    db
      .select({ slug: venues.slug, updatedAt: venues.updatedAt })
      .from(venues)
      .where(eq(venues.active, true))
      .orderBy(asc(venues.slug))
      .limit(SITEMAP_LIST_LIMIT),
    db
      .selectDistinct({ slug: artists.slug, updatedAt: artists.updatedAt })
      .from(artists)
      .innerJoin(events, billsCanonicalName(artists.canonicalName))
      .innerJoin(venues, eq(events.venueId, venues.id))
      .where(and(eq(artists.hidden, false), upcomingAtActiveVenue))
      .orderBy(asc(artists.slug))
      .limit(SITEMAP_LIST_LIMIT),
  ]);
  markPublicRead(ctx);
  return ctx.json({
    success: true,
    data: { events: eventRows, venues: venueRows, artists: artistRows },
  });
});
