// apps/api/src/lib/missing-show-match.ts
//
// The duplicate check behind Missing a show? (plan 2026-12-01-missing-show,
// decision 3). Reads only rows the crawl already wrote: it never fetches the
// fan's link and never queues a crawl (`missing-show-never-fetch.test.ts`
// holds that to the imports).

import { and, desc, eq, sql } from 'drizzle-orm';
import {
  db,
  events,
  MISSING_SHOW_MATCH_THRESHOLD,
  missingShowScore,
  venues,
} from '@concert-crawl/db';
import { listedOrDelisted } from '@concert-crawl/db/upcoming-events';
import { canonicalizeArtist } from '@concert-crawl/types';

// The score and threshold live in `@concert-crawl/db`, shared with the crawl's
// Done by itself matcher; re-exported for the admin panel's reads.
export { MISSING_SHOW_MATCH_THRESHOLD };

interface ReportedShow {
  venueId: string;
  artist: string;
  eventDate: string;
}

/**
 * The listed show at that venue on that date whose headliner or bill best
 * matches the reported artist, or null. "Listed" is what the event page will
 * open (its own predicate), so the duplicate answer never links to a 404.
 */
export const findListedShow = async ({
  venueId,
  artist,
  eventDate,
}: ReportedShow): Promise<string | null> => {
  const reported = canonicalizeArtist(artist);
  if (reported.length === 0) return null;

  const score = missingShowScore(reported);

  const [match] = await db
    .select({ id: events.id })
    .from(events)
    .innerJoin(venues, eq(events.venueId, venues.id))
    .where(
      and(
        eq(events.venueId, venueId),
        eq(events.date, eventDate),
        eq(venues.active, true),
        eq(events.hiddenFromConsumer, false),
        listedOrDelisted(),
        sql`${score} >= ${MISSING_SHOW_MATCH_THRESHOLD}`,
      ),
    )
    .orderBy(desc(score))
    .limit(1);

  return match?.id ?? null;
};
