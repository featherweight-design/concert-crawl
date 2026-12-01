import { db, events, venues } from '@concert-crawl/db';
import {
  SCHEDULED_STATUSES,
  upcomingEventConditions,
} from '@concert-crawl/db/upcoming-events';
import { and, countDistinct, eq, sql } from 'drizzle-orm';
import { portraitCanonicalName } from './event-billing.js';
import { todayInDenver } from './time.js';

/**
 * The one place the crawl's "Looks like a series" rule lives (series plan
 * decision 8). A name is suggested when ONE canonical name has at least
 * `minNights` upcoming nights at ONE venue, all on the same ISO weekday (the
 * Denver calendar date, never a UTC timestamp), and its `artists` row is not
 * matched and carries no Spotify id. Nothing is stored: an admin's tap writes
 * the verdict, and the suggestion is recomputed on every list read.
 *
 * Reads events the crawl already stored. This module must never import a fetch
 * helper or queue a crawl; `series-suggestion.test.ts` asserts that.
 */
export const SERIES_SUGGESTION = {
  minNights: 3,
} as const;

/** What the admin Artists list shows for a series row or a suggestion. */
export interface ArtistSeriesStats {
  venueName: string;
  /** ISO weekday (1 Monday to 7 Sunday) every upcoming night shares, else null. */
  weekday: number | null;
  nights: number;
  /** The next upcoming night, a Denver calendar date. */
  nextDate: string;
}

interface VenueGroup extends ArtistSeriesStats {
  canonical: string;
}

/** Whether the rule above holds for one venue's group of nights. */
export const meetsSeriesRule = (group: ArtistSeriesStats): boolean =>
  group.nights >= SERIES_SUGGESTION.minNights && group.weekday !== null;

/**
 * The upcoming nights of each canonical name, grouped by venue, in ONE query
 * for the whole page. Per name the biggest venue group wins (ties go to the
 * sooner next night), because a series is the night at one venue.
 */
export async function loadSeriesStatsByCanonical(
  canonicalNames: readonly string[],
): Promise<Map<string, { best: ArtistSeriesStats; suggested: boolean }>> {
  const result = new Map<
    string,
    { best: ArtistSeriesStats; suggested: boolean }
  >();
  const names = [...new Set(canonicalNames)];
  if (names.length === 0) return result;

  const canonical = portraitCanonicalName();
  const isoDay = sql<number>`EXTRACT(ISODOW FROM ${events.date})::int`;
  const groups = await db
    .select({
      canonical,
      venueName: venues.name,
      nights: countDistinct(events.date),
      firstDay: sql<number>`MIN(${isoDay})`,
      lastDay: sql<number>`MAX(${isoDay})`,
      nextDate: sql<string>`MIN(${events.date})`,
    })
    .from(events)
    .innerJoin(venues, eq(venues.id, events.venueId))
    .where(
      and(
        ...upcomingEventConditions({
          from: todayInDenver(),
          statuses: SCHEDULED_STATUSES,
        }),
        sql`${canonical} IN (${sql.join(
          names.map((name) => sql`${name}`),
          sql`, `,
        )})`,
      ),
    )
    .groupBy(canonical, events.venueId, venues.name);

  const byName = new Map<string, VenueGroup[]>();
  for (const group of groups) {
    const entry: VenueGroup = {
      canonical: group.canonical,
      venueName: group.venueName,
      nights: group.nights,
      weekday: group.firstDay === group.lastDay ? group.firstDay : null,
      nextDate: group.nextDate,
    };
    byName.set(group.canonical, [
      ...(byName.get(group.canonical) ?? []),
      entry,
    ]);
  }
  for (const [name, venueGroups] of byName) {
    const qualifying = venueGroups.filter(meetsSeriesRule);
    const pool = qualifying.length > 0 ? qualifying : venueGroups;
    const best = [...pool].sort(
      (left, right) =>
        right.nights - left.nights ||
        left.nextDate.localeCompare(right.nextDate),
    )[0];
    if (!best) continue;
    result.set(name, {
      best: {
        venueName: best.venueName,
        weekday: best.weekday,
        nights: best.nights,
        nextDate: best.nextDate,
      },
      suggested: qualifying.length > 0,
    });
  }
  return result;
}

/** The fields a list row needs to be a suggestion candidate. */
export interface SuggestionRow {
  canonicalName: string;
  matchStatus: string;
  spotifyArtistId: string | null;
}

/** A row may be suggested only when it is unresolved and has no Spotify id. */
export const isSuggestionCandidate = (row: SuggestionRow): boolean =>
  row.matchStatus !== 'matched' &&
  row.matchStatus !== 'series' &&
  row.matchStatus !== 'not_an_artist' &&
  row.spotifyArtistId === null;
