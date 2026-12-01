// apps/api/src/lib/missing-show-context.ts
//
// What the admin Feedback panel shows beside a Missing a show? report (plan
// 2026-12-01-missing-show, PR 5): the venue, its last crawl, what it lists that
// night, and the other fans who reported the same show. Every read is of rows
// we already hold. It never fetches the fan's link and never queues a crawl
// (`missing-show-never-fetch.test.ts` holds that to the imports).

import { and, asc, count, eq, gte, ne, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, events, feedback, userProfiles, venues } from '@concert-crawl/db';
import { listedOrDelisted } from '@concert-crawl/db/upcoming-events';
import {
  canonicalizeArtist,
  type AdminMissingShow,
} from '@concert-crawl/types';
import {
  findListedShow,
  MISSING_SHOW_MATCH_THRESHOLD,
} from './missing-show-match.js';
import { isRecord } from './is-record.js';
import { todayInDenver } from './time.js';

/** `metadata.show` as stored by POST /v1/feedback; a row that fails reads as none. */
const storedShowSchema = z.object({
  venueId: z.uuid(),
  artist: z.string(),
  eventDate: z.string(),
  link: z.string().optional(),
});

/** `metadata.listedByCrawl` as the crawl's Done by itself matcher writes it. */
const listedByCrawlSchema = z.object({ crawledAt: z.iso.datetime() });

/** A bare reported name this whole inside a longer stored bill counts as the same show. */
const CONTAINED_NAME_THRESHOLD = 0.9;

const storedArtist = () => sql`${feedback.metadata} -> 'show' ->> 'artist'`;

/** The shows a venue lists that night, as the consumer page would show them. */
const listedAtVenue = (venueId: string) =>
  and(
    eq(events.venueId, venueId),
    eq(events.hiddenFromConsumer, false),
    listedOrDelisted(),
  );

/**
 * The panel's data for one report, or null when its `metadata.show` does not
 * read (a row from before the payload was checked). `reportId` is left out of
 * Also told us.
 */
export const missingShowContext = async (
  reportId: string,
  metadata: unknown,
): Promise<AdminMissingShow | null> => {
  const stored = storedShowSchema.safeParse(
    isRecord(metadata) ? metadata['show'] : undefined,
  ).data;
  if (!stored) return null;
  const { venueId, artist, eventDate, link } = stored;
  const reported = canonicalizeArtist(artist);

  const [venueRows, upcoming, nightRows, listedId, others] = await Promise.all([
    db
      .select({ name: venues.name, lastCrawledAt: venues.lastCrawledAt })
      .from(venues)
      .where(eq(venues.id, venueId))
      .limit(1),
    db
      .select({ total: count() })
      .from(events)
      .where(and(listedAtVenue(venueId), gte(events.date, todayInDenver()))),
    db
      .select({ title: events.title })
      .from(events)
      .where(and(listedAtVenue(venueId), eq(events.date, eventDate)))
      .orderBy(asc(events.title)),
    findListedShow({ venueId, artist, eventDate }),
    // The same (venue, date) key the partial index on `metadata -> 'show'`
    // serves, then a close artist name. A report with no canonical name
    // matches nobody.
    reported.length === 0
      ? Promise.resolve([])
      : db
          .select({
            handle: userProfiles.handle,
            createdAt: feedback.createdAt,
          })
          .from(feedback)
          .leftJoin(userProfiles, eq(userProfiles.userId, feedback.userId))
          .where(
            and(
              sql`${feedback.metadata} ? 'show'`,
              sql`${feedback.metadata} -> 'show' ->> 'venueId' = ${venueId}`,
              sql`${feedback.metadata} -> 'show' ->> 'eventDate' = ${eventDate}`,
              // The reported side is canonical (headliner only), the stored side
              // is what the other fan typed. Word similarity takes a bare name
              // inside a longer bill, so the match reads the same from either
              // report's panel.
              sql`(similarity(lower(${storedArtist()}), ${reported}) >= ${MISSING_SHOW_MATCH_THRESHOLD} or word_similarity(${reported}, lower(${storedArtist()})) >= ${CONTAINED_NAME_THRESHOLD})`,
              ne(feedback.id, reportId),
            ),
          )
          .orderBy(asc(feedback.createdAt)),
  ]);

  const venue = venueRows[0];
  const listedByCrawl = listedByCrawlSchema.safeParse(
    isRecord(metadata) ? metadata['listedByCrawl'] : undefined,
  ).data;
  return {
    venueId,
    venueName: venue?.name ?? null,
    artist,
    eventDate,
    link: link ?? null,
    lastCrawledAt: venue?.lastCrawledAt?.toISOString() ?? null,
    upcomingCount: upcoming[0]?.total ?? 0,
    listed: listedId !== null,
    listedThatNight: nightRows.map((row) => row.title),
    alsoToldUs: others.map((row) => ({
      handle: row.handle ?? null,
      createdAt: row.createdAt.toISOString(),
    })),
    listedByCrawlAt: listedByCrawl?.crawledAt ?? null,
  };
};
