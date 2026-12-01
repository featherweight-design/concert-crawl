import { artists, db, events } from '@concert-crawl/db';
import {
  SCHEDULED_STATUSES,
  upcomingEventConditions,
} from '@concert-crawl/db/upcoming-events';
import { and, countDistinct, eq, sql, type SQL } from 'drizzle-orm';
import type { EventSeries } from '@concert-crawl/types';
import { displayHeadliner, portraitCanonicalName } from './event-billing.js';
import { todayInDenver } from './time.js';

/**
 * What a page row must carry for its series to be resolved: the id it hangs the
 * answer on, and the headliner's identity. `seriesCanonical` is non-null only
 * when the headliner's `artists` row carries the `series` verdict, so the
 * caller's existing portrait join decides who is a series and this module only
 * measures it.
 */
export interface SeriesCandidate {
  id: string;
  venueId: string | null;
  seriesName: string | null;
  seriesCanonical: string | null;
}

/**
 * The series columns a page query adds to its select list, off the `artists`
 * row its portrait join already reads. One expression each, no extra join.
 */
export const seriesSelect = () => ({
  seriesName: sql<
    string | null
  >`CASE WHEN ${artists.matchStatus} = 'series' THEN ${displayHeadliner()} END`,
  seriesCanonical: sql<
    string | null
  >`CASE WHEN ${artists.matchStatus} = 'series' THEN ${portraitCanonicalName()} END`,
});

/**
 * `series` for each candidate event, from ONE grouped query keyed by the
 * page's (venue, canonical name) pairs, never one per row. A bingo night's
 * weekday is the ISO day of the Denver calendar date (`events.date` is a
 * calendar date, so a late show whose UTC time falls on the next day still
 * lands on its own night). The weekday is shared only when every upcoming night
 * at that venue falls on it; a single upcoming night reads as no weekday,
 * because one night cannot say what repeats.
 *
 * Reads only events the crawl already stored. Never fetches, never queues.
 */
export async function loadSeriesByEventId(
  candidates: readonly SeriesCandidate[],
): Promise<Map<string, EventSeries>> {
  const result = new Map<string, EventSeries>();
  const pairs = new Map<string, { venueId: string; canonical: string }>();
  for (const candidate of candidates) {
    if (candidate.venueId === null || candidate.seriesCanonical === null)
      continue;
    pairs.set(`${candidate.venueId}\u0000${candidate.seriesCanonical}`, {
      venueId: candidate.venueId,
      canonical: candidate.seriesCanonical,
    });
  }
  if (pairs.size === 0) return result;

  const canonical = portraitCanonicalName();
  const pairList = sql.join(
    [...pairs.values()].map(
      (pair) => sql`(${pair.venueId}::uuid, ${pair.canonical})`,
    ),
    sql`, `,
  );
  const isoDay = sql<number>`EXTRACT(ISODOW FROM ${events.date})::int`;
  const groups = await db
    .select({
      venueId: events.venueId,
      canonical,
      nights: countDistinct(events.date),
      firstDay: sql<number>`MIN(${isoDay})`,
      lastDay: sql<number>`MAX(${isoDay})`,
    })
    .from(events)
    .where(
      and(
        ...upcomingEventConditions({
          from: todayInDenver(),
          statuses: SCHEDULED_STATUSES,
        }),
        sql`(${events.venueId}, ${canonical}) IN (${pairList})`,
      ),
    )
    .groupBy(events.venueId, canonical);

  const weekdayByPair = new Map<string, number | null>();
  for (const group of groups) {
    weekdayByPair.set(
      `${group.venueId}\u0000${group.canonical}`,
      group.nights > 1 && group.firstDay === group.lastDay
        ? group.firstDay
        : null,
    );
  }

  for (const candidate of candidates) {
    if (
      candidate.venueId === null ||
      candidate.seriesCanonical === null ||
      candidate.seriesName === null
    )
      continue;
    result.set(candidate.id, {
      name: candidate.seriesName,
      weekday:
        weekdayByPair.get(
          `${candidate.venueId}\u0000${candidate.seriesCanonical}`,
        ) ?? null,
    });
  }
  return result;
}

/** The other upcoming nights of an event's series at its venue. */
export const seriesNightsCondition = (
  venueId: string,
  canonical: string,
  excludeEventId: string,
): SQL[] => [
  eq(events.venueId, venueId),
  sql`${portraitCanonicalName()} = ${canonical}`,
  sql`${events.id} != ${excludeEventId}`,
];
