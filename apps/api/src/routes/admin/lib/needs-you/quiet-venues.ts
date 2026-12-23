// Fewer shows than usual (`venue-quiet`): a venue whose latest successful run
// was low (lib/low-runs.ts), with a likely cause for the admin to confirm.

import { and, desc, eq, gte, inArray, lte, sql } from 'drizzle-orm';
import { crawlRuns, db, events } from '@concert-crawl/db';
import type { NeedsYouItem, NeedsYouQuiet } from '@concert-crawl/types';
import { LOW_BASELINE_RUN_COUNT } from '@concert-crawl/crawler-core/triage-conditions';
import type { TriageRunRow } from '../triage.js';
import { readingsAgainstUsual } from '../low-runs.js';
import { answer } from './item-parts.js';
import { denverDate } from './keys.js';

export interface QuietVenueRow {
  id: string;
  name: string;
  active: boolean;
  blockedAt: Date | null;
  crawlPausedAt: Date | null;
  venueType: string | null;
  robotsTxtAllowed: boolean | null;
  createdAt: Date;
}

/** Counts a calendar page tends to stop at when it only shows its first page. */
const PAGE_SIZES: ReadonlySet<number> = new Set([
  10, 12, 20, 24, 25, 30, 50, 100,
]);

/** October to March: the months an outdoor venue is expected to be dark. */
const COLD_MONTHS: ReadonlySet<number> = new Set([10, 11, 12, 1, 2, 3]);

/** When an outdoor venue's season opens, with no year of its own to go by. */
const SEASON_OPENS_MONTH = 4;

/**
 * The words the web files a free-text venue type under Outdoor by
 * (`CAPACITY_TYPE_WORDS`). Not `hero_setting`: that is only the art's
 * backdrop, and an indoor venue can wear the outdoor one.
 */
export const isOutdoor = (venueType: string | null): boolean =>
  /\b(?:outdoors?|amphithea\w*|pavilions?|parks?|gardens?|lawns?)\b/i.test(
    venueType ?? '',
  );

/** The first of the next `month` (1 to 12) after `today`, as YYYY-MM-DD. */
const firstOfNext = (month: number, today: string): string => {
  const year = Number(today.slice(0, 4));
  const current = Number(today.slice(5, 7));
  const at = month > current ? year : year + 1;
  return `${at}-${String(month).padStart(2, '0')}-01`;
};

/**
 * When a quiet season would end, or null when this does not look like one.
 * Last year's own months decide when we have them all; without them, an outdoor
 * venue in the cold months reads as off-season until April.
 */
export const offSeasonUntil = ({
  outdoor,
  monthsLastYear,
  today,
}: {
  outdoor: boolean;
  /** Shows in each month of last year, January first; null when not known. */
  monthsLastYear: readonly number[] | null;
  today: string;
}): string | null => {
  const month = Number(today.slice(5, 7));
  if (monthsLastYear !== null) {
    if ((monthsLastYear[month - 1] ?? 0) > 0) return null;
    for (let ahead = 1; ahead < 12; ahead += 1) {
      const next = ((month - 1 + ahead) % 12) + 1;
      if ((monthsLastYear[next - 1] ?? 0) > 0) return firstOfNext(next, today);
    }
    return null;
  }
  return outdoor && COLD_MONTHS.has(month)
    ? firstOfNext(SEASON_OPENS_MONTH, today)
    : null;
};

/** The reader most of the earlier runs used, or null when none is recorded. */
const usualReader = (readers: readonly (string | null)[]): string | null => {
  const seen = new Map<string, number>();
  for (const reader of readers) {
    if (reader !== null) seen.set(reader, (seen.get(reader) ?? 0) + 1);
  }
  const [top] = [...seen].sort((left, right) => right[1] - left[1]);
  return top !== undefined && top[1] * 2 > readers.length ? top[0] : null;
};

/**
 * The likely cause, most telling first: a page read another way than usual
 * (seen on the run itself, so it outranks a guess at the season), a season the
 * venue keeps, or a round count a page stops at. Null when the run does not
 * say.
 */
export const quietCause = ({
  eventsFound,
  until,
  reader,
  readersBefore,
}: {
  eventsFound: number;
  until: string | null;
  reader: string | null;
  readersBefore: readonly (string | null)[];
}): Pick<NeedsYouQuiet, 'cause' | 'reader' | 'usualReader'> => {
  const usual = usualReader(readersBefore);
  if (reader !== null && usual !== null && reader !== usual) {
    return { cause: 'page_change', reader, usualReader: usual };
  }
  if (until !== null) {
    return { cause: 'off_season', reader: null, usualReader: null };
  }
  return {
    cause: PAGE_SIZES.has(eventsFound) ? 'cap' : null,
    reader: null,
    usualReader: null,
  };
};

const monthDay = (date: string): string =>
  new Intl.DateTimeFormat('en-US', {
    timeZone: 'UTC',
    month: 'short',
    day: 'numeric',
  }).format(new Date(`${date}T00:00:00Z`));

/** Newest first: each venue's last readings' `extraction_strategy_used`. */
const readersOf = async (
  venueIds: string[],
): Promise<Map<string, (string | null)[]>> => {
  const ranked = db
    .select({
      venueId: crawlRuns.venueId,
      reader: crawlRuns.extractionStrategyUsed,
      createdAt: crawlRuns.createdAt,
      rn: sql<number>`row_number() over (partition by ${crawlRuns.venueId} order by ${crawlRuns.createdAt} desc)`.as(
        'rn',
      ),
    })
    .from(crawlRuns)
    .where(
      and(
        inArray(crawlRuns.venueId, venueIds),
        eq(crawlRuns.status, 'success'),
        eq(crawlRuns.trial, false),
      ),
    )
    .as('ranked');
  const rows = await db
    .select({ venueId: ranked.venueId, reader: ranked.reader })
    .from(ranked)
    .where(lte(ranked.rn, LOW_BASELINE_RUN_COUNT + 1))
    .orderBy(desc(ranked.createdAt));
  const readers = new Map<string, (string | null)[]>();
  for (const row of rows) {
    const list = readers.get(row.venueId);
    if (list) list.push(row.reader);
    else readers.set(row.venueId, [row.reader]);
  }
  return readers;
};

/** Shows a venue listed in each month of `year`, January first. */
const monthsOf = async (
  venueIds: string[],
  year: number,
): Promise<Map<string, number[]>> => {
  const month = sql<number>`extract(month from ${events.date})::int`;
  const rows = await db
    .select({
      venueId: events.venueId,
      month,
      total: sql<number>`count(*)::int`,
    })
    .from(events)
    .where(
      and(
        inArray(events.venueId, venueIds),
        gte(events.date, `${year}-01-01`),
        lte(events.date, `${year}-12-31`),
        eq(events.hiddenFromConsumer, false),
      ),
    )
    .groupBy(events.venueId, month);
  const months = new Map<string, number[]>();
  for (const row of rows) {
    if (row.venueId === null) continue;
    const list = months.get(row.venueId) ?? Array.from({ length: 12 }, () => 0);
    list[row.month - 1] = row.total;
    months.set(row.venueId, list);
  }
  return months;
};

type VenueItem = Extract<
  NeedsYouItem,
  { kind: 'venue-failing' | 'venue-blocked' | 'venue-quiet' }
>;
/** What every venue card carries, built by the caller for all three kinds. */
type VenueCommon = Omit<
  VenueItem,
  'key' | 'kind' | 'title' | 'cause' | 'evidence' | 'answers' | 'quiet'
>;

/** A run that read the page, even when it listed no shows. */
const isRead = (run: TriageRunRow): boolean =>
  run.status === 'success' ||
  (run.status === 'partial' && run.eventsFound === 0);

export interface QuietVenue {
  venue: QuietVenueRow;
  quiet: NeedsYouQuiet;
}

/**
 * The venues to ask about: live, being crawled, with no harder fault, and low
 * the last time their page was read. A read that found no shows at all is a
 * partial run, and the lowest of all. A run since then that found the page
 * unchanged leaves the question open: the page still lists that few.
 */
export const findQuietVenues = async ({
  venues,
  runs,
  faultVenueIds,
  now,
}: {
  venues: readonly QuietVenueRow[];
  runs: readonly TriageRunRow[];
  faultVenueIds: ReadonlySet<string>;
  now: Date;
}): Promise<QuietVenue[]> => {
  const latest = new Map<string, TriageRunRow>();
  for (const run of runs) {
    if (!isRead(run)) continue;
    const seen = latest.get(run.venueId);
    if (seen === undefined || run.createdAt > seen.createdAt) {
      latest.set(run.venueId, run);
    }
  }
  const asked = venues.filter(
    (venue) =>
      venue.active &&
      venue.blockedAt === null &&
      venue.crawlPausedAt === null &&
      // Re-crawl now would be refused, and there is nothing to ask until then.
      venue.robotsTxtAllowed !== false &&
      !faultVenueIds.has(venue.id) &&
      latest.has(venue.id),
  );
  const readings = await readingsAgainstUsual(
    asked.flatMap((venue) => latest.get(venue.id) ?? []),
  );
  const low = asked.flatMap((venue) => {
    const run = latest.get(venue.id);
    const reading = run && readings.get(run.id);
    return run && reading?.low && reading.usual !== null
      ? [{ venue, run, usual: reading.usual }]
      : [];
  });
  if (low.length === 0) return [];

  const today = denverDate(now);
  const lastYear = Number(today.slice(0, 4)) - 1;
  const ids = low.map(({ venue }) => venue.id);
  const [readers, months] = await Promise.all([
    readersOf(ids),
    monthsOf(ids, lastYear),
  ]);
  return low.map(({ venue, run, usual }) => {
    // A venue added during last year has empty months that mean nothing.
    const monthsLastYear =
      denverDate(venue.createdAt) <= `${lastYear}-01-01`
        ? (months.get(venue.id) ?? null)
        : null;
    const outdoor = isOutdoor(venue.venueType);
    const until = offSeasonUntil({ outdoor, monthsLastYear, today });
    const used = readers.get(venue.id) ?? [];
    // A read that found nothing records no reader that worked.
    const reader = run.status === 'success' ? (used[0] ?? null) : null;
    const readersBefore = used.slice(1);
    return {
      venue,
      quiet: {
        ...quietCause({
          eventsFound: run.eventsFound,
          until,
          reader,
          readersBefore,
        }),
        eventsFound: run.eventsFound,
        usual,
        venueType: venue.venueType,
        outdoor,
        monthsLastYear,
        offSeasonUntil: until,
      },
    };
  });
};

export const quietVenueItem = (
  { venue, quiet }: QuietVenue,
  common: VenueCommon,
): VenueItem => {
  const { eventsFound, usual, offSeasonUntil: until } = quiet;
  return {
    ...common,
    // No date: nothing is lost for fans yet, so it ranks after the dated items.
    fanDate: null,
    // The venue and the kind only, so Off-season holds until its date however
    // the count moves (`01-snooze/snooze-until-a-date-d`).
    key: `venue-quiet:${venue.id}`,
    kind: 'venue-quiet',
    title: `${venue.name} found ${eventsFound} ${eventsFound === 1 ? 'show' : 'shows'}, usually ${usual}`,
    cause: null,
    quiet,
    evidence: [],
    answers: [
      // A snooze until the season opens. The queue writes it through the
      // snooze route, so the answer route refuses it.
      ...(until === null
        ? []
        : [
            answer('off_season', `Off-season until ${monthDay(until)}`, {
              suggested: quiet.cause === 'off_season',
            }),
          ]),
      answer('re_crawl_now', 'Re-crawl now', {
        suggested: quiet.cause !== 'off_season',
      }),
    ],
  };
};
