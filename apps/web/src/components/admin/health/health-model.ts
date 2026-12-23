import {
  scheduledCrawlAt,
  type CrawlPauseReason,
  type CrawlRun,
  type DailyCost,
  type Venue,
  type VenueHideReason,
} from '@concert-crawl/types';
import { deriveVenueStatusChips } from '@/lib/admin/venue-status';
import { formatCost } from '@/components/admin/primitives/utils';
import { ADMIN_COPY } from '@/components/admin/definitions/copy';

// Pure derivations for the Health page (admin 1c). No React, no fetches:
// the page loads, these decide.

const MT = 'America/Denver';
const HOUR_MS = 3_600_000;
/**
 * The daily crawl's cron fires at 09:07 UTC (`apps/api/vercel.json`): 3:07 AM
 * MDT but 2:07 AM MST. Anchoring on a fixed MT hour would miss the first hour
 * of every winter crawl, so the boundary is the cron's UTC hour.
 */
const CRAWL_HOUR_UTC = 9;

/** One row of `GET /v1/admin/crawl/status`: a venue and its newest run. */
export interface HealthStatusRow {
  id: string;
  name: string;
  /**
   * The code of the newest run that blocked the venue (`blocked_http`), null
   * when the venue is not blocked or that run recorded none. Optional so older
   * fixtures keep compiling; the API always sends it.
   */
  blockStatusCode?: number | null;
  lastRun: Pick<
    CrawlRun,
    | 'status'
    | 'reason'
    | 'createdAt'
    | 'eventsFound'
    | 'eventsInserted'
    | 'httpStatusCode'
  > | null;
}

export type GridVenue = Pick<
  Venue,
  | 'id'
  | 'active'
  | 'crawlPausedAt'
  | 'blockedAt'
  | 'consecutiveFailures'
  | 'robotsTxtAllowed'
  | 'robotsTxtCheckedAt'
  | 'wentLiveAt'
  | 'crawlPauseReason'
  | 'crawlPauseNote'
  | 'crawlResumeOn'
  | 'hiddenAt'
  | 'hiddenReason'
  | 'hiddenNote'
> &
  Partial<Pick<Venue, 'removedAt'>>;

interface MtParts {
  year: number;
  month: number;
  day: number;
  hour: number;
}

export const mtParts = (at: Date): MtParts => {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: MT,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    hourCycle: 'h23',
  }).formatToParts(at);
  const get = (type: Intl.DateTimeFormatPartTypes): number =>
    Number(parts.find((part) => part.type === type)?.value);
  return {
    year: get('year'),
    month: get('month'),
    day: get('day'),
    hour: get('hour'),
  };
};

/**
 * The UTC instant of 00:00 MT on a calendar date (day may overflow, as with
 * `Date.UTC`). DST switches at 2 AM, so 07:00Z, which is midnight MST or 1 AM
 * MDT, always reads that midnight's offset.
 */
const mtMidnight = (year: number, month: number, day: number): number => {
  const probe = Date.UTC(year, month - 1, day, 7);
  return probe - mtParts(new Date(probe)).hour * HOUR_MS;
};

export interface Window {
  start: number;
  end: number;
}

/** Today in Mountain Time: its midnight to the next (the Activity log's day). */
export const mtTodayWindow = (now: Date): Window => {
  const parts = mtParts(now);
  return {
    start: mtMidnight(parts.year, parts.month, parts.day),
    end: mtMidnight(parts.year, parts.month, parts.day + 1),
  };
};

/** A Mountain Time calendar day (`YYYY-MM-DD`): its midnight to the next. */
export const mtDayWindow = (iso: string): Window => {
  const [year = 0, month = 0, day = 0] = iso.split('-').map(Number);
  return {
    start: mtMidnight(year, month, day),
    end: mtMidnight(year, month, day + 1),
  };
};

/**
 * "Last night": the MT calendar day of the newest daily crawl that has
 * started. Before the cron hour (2 AM MST, 3 AM MDT) that is yesterday. MT day
 * D's 09:00Z always falls inside D (its midnight is 06:00Z or 07:00Z). A
 * by-hand run later the same day falls inside it too (gap G2).
 */
export const lastNightWindow = (now: Date): Window => {
  const parts = mtParts(now);
  const cronAt = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    CRAWL_HOUR_UTC,
  );
  const day = now.getTime() < cronAt ? parts.day - 1 : parts.day;
  return {
    start: mtMidnight(parts.year, parts.month, day),
    end: mtMidnight(parts.year, parts.month, day + 1),
  };
};

const inWindow = (iso: string, window: Window): boolean => {
  const at = Date.parse(iso);
  return at >= window.start && at < window.end;
};

const runLastNight = (row: HealthStatusRow, window: Window) =>
  row.lastRun &&
  row.lastRun.status !== 'in_progress' &&
  inWindow(row.lastRun.createdAt, window)
    ? row.lastRun
    : null;

/**
 * A run that stopped at robots.txt: it could not be read, it asks for a longer
 * delay than we keep, or it disallows us. The run is only `skipped`, but no
 * page was fetched, so it is never an OK (Crawl runs counts it as not OK too).
 */
const stoppedAtRobots = (run: HealthStatusRow['lastRun']): boolean =>
  run?.reason === 'robots_unreachable' ||
  run?.reason === 'robots_crawl_delay' ||
  run?.reason === 'robots_disallowed';

const hiddenIds = (venues: GridVenue[]): Set<string> =>
  new Set(
    venues
      .filter((venue) => deriveVenueStatusChips(venue).onSite === 'hidden')
      .map((venue) => venue.id),
  );

export interface CrawlSummary {
  ok: number;
  total: number;
  failed: number;
  finishedAt: string | null;
  shows: number;
  added: number;
}

export const summarizeCrawl = (
  rows: HealthStatusRow[],
  window: Window,
  venues: GridVenue[],
): CrawlSummary => {
  const summary: CrawlSummary = {
    ok: 0,
    total: 0,
    failed: 0,
    finishedAt: null,
    shows: 0,
    added: 0,
  };
  // `03/g6-venue-groups`: a hidden venue isn't crawled, so it never counts
  // toward the night's total or its failures.
  const hidden = hiddenIds(venues);
  for (const row of rows) {
    if (hidden.has(row.id)) continue;
    const run = runLastNight(row, window);
    if (!run) continue;
    summary.total += 1;
    if (run.status === 'failed') summary.failed += 1;
    else if (!stoppedAtRobots(run)) summary.ok += 1;
    summary.shows += run.eventsFound;
    summary.added += run.eventsInserted;
    if (!summary.finishedAt || run.createdAt > summary.finishedAt) {
      summary.finishedAt = run.createdAt;
    }
  }
  return summary;
};

/**
 * Built states only: "Running" waits on 1d, and off-season "Quiet" is open.
 * Any failure reads "N failed" (gap G1 asks where the line is). `missed` is
 * the nightly that never started (`03/tiles-in-each-state`, "Didn't run"); it
 * outranks by-hand runs in the same window, since the job itself did not run.
 */
export type CrawlTileState = 'onTime' | 'failed' | 'noRuns' | 'missed';

export const crawlTileState = (
  summary: CrawlSummary,
  missedAt: string | null = null,
): CrawlTileState => {
  if (missedAt !== null) return 'missed';
  if (summary.total === 0) return 'noRuns';
  return summary.failed > 0 ? 'failed' : 'onTime';
};

/** The Mountain Time date (`YYYY-MM-DD`) a last-night window covers. */
export const windowNight = (window: Window): string => {
  const { year, month, day } = mtParts(new Date(window.start));
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${year}-${pad(month)}-${pad(day)}`;
};

/** The newest nightly batch, as `/v1/admin/crawl/batches` reports it. */
export interface NightlyBatch {
  night: string | null;
  didntStart: boolean;
}

/**
 * When last night's crawl was due, ISO, if it never started; else null. Only
 * the batch for the window's own night counts: an older miss is not "last
 * night", and before the API's deadline tonight is not due yet.
 */
export const missedCrawlAt = (
  newest: NightlyBatch | null,
  window: Window,
): string | null =>
  newest?.didntStart === true &&
  newest.night !== null &&
  newest.night === windowNight(window)
    ? scheduledCrawlAt(newest.night)
    : null;

/**
 * Last night's failed venues that have an open Needs you item (venue-failing
 * or venue-blocked): the crawl tile's "The {m} new failures are in Needs you"
 * (1c Q5). It reads the footer's set, so the two never disagree.
 */
export const newFailuresInNeedsYou = (
  failed: GridCell[],
  venueIds: ReadonlySet<string>,
): number => failed.filter((cell) => venueIds.has(cell.id)).length;

/**
 * The grid's Failed, Blocked and Paused venues that are in Needs you (failing or
 * blocked), worst group first: the footer's "Only {name} is in Needs you."
 */
export const gridVenuesInNeedsYou = (
  groups: Record<GridGroup, GridCell[]>,
  venueIds: ReadonlySet<string>,
): string[] =>
  [...groups.failed, ...groups.blocked, ...groups.paused]
    .filter((cell) => venueIds.has(cell.id))
    .map((cell) => cell.name);

export interface MonthToDate {
  year: number;
  month: number;
  dayOfMonth: number;
  daysInMonth: number;
}

export const monthToDate = (now: Date): MonthToDate => {
  const parts = mtParts(now);
  return {
    year: parts.year,
    month: parts.month,
    dayOfMonth: parts.day,
    daysInMonth: new Date(Date.UTC(parts.year, parts.month, 0)).getUTCDate(),
  };
};

/** The month before, as a whole month (its "day of month" is its last day). */
export const previousMonth = (month: MonthToDate): MonthToDate => {
  const year = month.month === 1 ? month.year - 1 : month.year;
  const number = month.month === 1 ? 12 : month.month - 1;
  const daysInMonth = new Date(Date.UTC(year, number, 0)).getUTCDate();
  return { year, month: number, dayOfMonth: daysInMonth, daysInMonth };
};

/** What the days of `month` add up to, a day with no spend counting as $0. */
export const monthTotal = (days: DailyCost[], month: MonthToDate): number =>
  monthSeries(days, month).reduce((sum, day) => sum + (day.costUsd ?? 0), 0);

/** `noBudget` is gap G5: no budget set, so no pill and no budget line. */
export type CostTileState = 'under' | 'willGoOver' | 'over' | 'noBudget';

export const costTile = (
  mtdUsd: number,
  budgetUsd: number | null,
  month: MonthToDate,
): { state: CostTileState; paceUsd: number } => {
  const paceUsd = (mtdUsd / month.dayOfMonth) * month.daysInMonth;
  if (budgetUsd === null) return { state: 'noBudget', paceUsd };
  if (mtdUsd > budgetUsd) return { state: 'over', paceUsd };
  return { state: paceUsd > budgetUsd ? 'willGoOver' : 'under', paceUsd };
};

/** Every day of the month; days still to come carry `costUsd: null`. */
export const monthSeries = (
  days: DailyCost[],
  month: MonthToDate,
): Array<{ date: string; costUsd: number | null }> => {
  const byDate = new Map(days.map((day) => [day.date, day.costUsd]));
  const prefix = `${month.year}-${String(month.month).padStart(2, '0')}`;
  return Array.from({ length: month.daysInMonth }, (_, i) => {
    const date = `${prefix}-${String(i + 1).padStart(2, '0')}`;
    return {
      date,
      costUsd: i < month.dayOfMonth ? (byDate.get(date) ?? 0) : null,
    };
  });
};

export interface ArtistCounts {
  matched: number;
  auto_matched: number;
  /** The Artists To check tab's own count, and its "shows soon" chip. */
  to_check: number;
  to_check_soon: number;
  /** To check with a show later than the soon window, and with no show. */
  to_check_later: number;
  to_check_none: number;
  no_match: number;
}

/** Artist sync's four rows, in the board's order. */
export const artistSyncRows = (counts: ArtistCounts) => {
  const copy = ADMIN_COPY.health.artistSync;
  return [
    {
      key: 'matched',
      label: copy.matched,
      hint: copy.matchedHint,
      count: counts.matched + counts.auto_matched,
    },
    {
      key: 'none',
      label: copy.noMatch,
      hint: copy.noMatchHint,
      count: counts.no_match,
    },
    {
      key: 'soon',
      label: copy.unsureSoon,
      hint: copy.unsureSoonHint,
      count: counts.to_check_soon,
    },
    {
      key: 'later',
      label: copy.unsureLater,
      hint: copy.unsureLaterHint,
      count: counts.to_check_later + counts.to_check_none,
    },
  ] as const;
};

/**
 * The Artists tile (`03/g3-artists`): counts only. `soon` is null with no
 * unsure artist showing within 60 days, and the line then drops that clause.
 */
export const artistsTile = (counts: ArtistCounts) => ({
  matched: counts.matched + counts.auto_matched,
  noMatch: counts.no_match,
  soon: counts.to_check_soon > 0 ? counts.to_check_soon : null,
});

export type GridGroup =
  'failed' | 'blocked' | 'paused' | 'robots' | 'quiet' | 'ok' | 'hidden';
/** The groups drawn as sections; Hidden is the one collapsed row after them. */
export const GRID_GROUPS: Exclude<GridGroup, 'hidden'>[] = [
  'failed',
  'blocked',
  'paused',
  'robots',
  'quiet',
  'ok',
];

export interface GridCell {
  id: string;
  name: string;
  failures: number;
  autoPaused: boolean;
  /** Blocked: the status the blocking run kept (403 or 429), else null. */
  blockStatus: number | null;
  blockedAt: string | null;
  pausedAt: string | null;
  pauseReason: CrawlPauseReason | null;
  pauseNote: string | null;
  resumeOn: string | null;
  robotsCheckedAt: string | null;
  /** Last night stopped at a robots.txt we could not read. */
  robotsUnread?: boolean;
  /** Hidden venues: why and when they came off the site, or when they were removed. */
  hiddenReason: VenueHideReason | null;
  hiddenNote: string | null;
  hiddenAt: string | null;
  removedAt: string | null;
}

/**
 * Last night's venues, worst group first and by name within a group: Failed,
 * Blocked, Paused, Robots.txt says no, Quiet on purpose, OK (`03/g6`). A failed
 * run outranks a pause or a block, so the venue its 3rd failure just paused
 * reads Failed and the tile's "N failed" matches the group. Hidden venues are
 * not crawled: they sit apart as one collapsed row and never count as failing.
 * Quiet on purpose is "Page unchanged" only (gap G7).
 */
export const groupVenues = (
  rows: HealthStatusRow[],
  venues: GridVenue[],
  window: Window,
): Record<GridGroup, GridCell[]> => {
  const groups: Record<GridGroup, GridCell[]> = {
    failed: [],
    blocked: [],
    paused: [],
    robots: [],
    quiet: [],
    ok: [],
    hidden: [],
  };
  const venuesById = new Map(venues.map((venue) => [venue.id, venue]));
  for (const row of rows) {
    const venue = venuesById.get(row.id);
    if (!venue) continue;
    const { onSite, crawling } = deriveVenueStatusChips(venue);
    const run = runLastNight(row, window);
    const cell: GridCell = {
      id: row.id,
      name: row.name,
      // A failed run last night is at least the 1st failure, whatever the
      // counter says (a 403 blocks without waiting for three).
      failures:
        run?.status === 'failed'
          ? Math.max(1, venue.consecutiveFailures)
          : venue.consecutiveFailures,
      autoPaused: crawling === 'auto_paused',
      // The code of the run that blocked the venue, not last night's run: a
      // blocked venue is skipped, so last night has none (addendum 7, item 1).
      blockStatus:
        row.blockStatusCode === 403 || row.blockStatusCode === 429
          ? row.blockStatusCode
          : null,
      blockedAt: venue.blockedAt,
      pausedAt: venue.crawlPausedAt,
      pauseReason: venue.crawlPauseReason ?? null,
      pauseNote: venue.crawlPauseNote ?? null,
      resumeOn: venue.crawlResumeOn ?? null,
      robotsCheckedAt: venue.robotsTxtCheckedAt,
      robotsUnread: run?.reason === 'robots_unreachable',
      hiddenReason: venue.hiddenReason ?? null,
      hiddenNote: venue.hiddenNote ?? null,
      hiddenAt: venue.hiddenAt ?? null,
      removedAt: venue.removedAt ?? null,
    };
    if (onSite === 'hidden') {
      groups.hidden.push(cell);
      continue;
    }
    // A draft isn't crawled and has no drawn group, so it stays off the grid.
    if (onSite !== 'live') continue;
    if (run?.status === 'failed') {
      groups.failed.push(cell);
    } else if (crawling === 'blocked') {
      groups.blocked.push(cell);
    } else if (crawling === 'robots_disallowed') {
      groups.robots.push(cell);
    } else if (crawling === 'paused' || crawling === 'auto_paused') {
      groups.paused.push(cell);
    } else if (!run) {
      // No run last night and not paused is "Didn't run", which waits on 1d.
      continue;
    } else if (stoppedAtRobots(run)) {
      groups.robots.push(cell);
    } else if (run.reason === 'page_unchanged') groups.quiet.push(cell);
    else groups.ok.push(cell);
  }
  for (const cells of Object.values(groups)) {
    cells.sort((left, right) => left.name.localeCompare(right.name));
  }
  return groups;
};

/**
 * The venues the More page's Health row counts (addendum 10): Failed last
 * night, Blocked, and Paused by the crawler after 3 failures. A hand pause
 * (one with a reason) is an admin's choice and leaves nothing to do on Health,
 * so it is not counted. Hidden and draft venues are already off these groups.
 */
export const healthVenueCount = (
  groups: Record<GridGroup, GridCell[]>,
): number =>
  groups.failed.length +
  groups.blocked.length +
  groups.paused.filter((cell) => cell.autoPaused).length;

/**
 * Board money: "$15", "$4.12", "$0.37". Real spend under a cent falls back to
 * the admin `formatCost` ("$0.0042") so it never reads as "$0.00" (#874).
 */
export const formatUsd = (value: number): string => {
  if (Number.isInteger(value)) return `$${value}`;
  if (value > 0 && value < 0.005) return formatCost(value);
  return `$${value.toFixed(2)}`;
};

export const formatMtTime = (iso: string): string =>
  new Intl.DateTimeFormat('en-US', {
    timeZone: MT,
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(iso));

/** "Nov 19" in Mountain Time. */
export const formatMtDate = (iso: string): string =>
  new Intl.DateTimeFormat('en-US', {
    timeZone: MT,
    month: 'short',
    day: 'numeric',
  }).format(new Date(iso));

/** "Nov 19, 2:10 PM" in Mountain Time. */
export const formatMtDateTime = (iso: string): string =>
  `${formatMtDate(iso)}, ${formatMtTime(iso)}`;

/** "Nov" for a 1-based month. */
export const formatMonth = (month: number): string =>
  new Intl.DateTimeFormat('en-US', { month: 'short', timeZone: 'UTC' }).format(
    new Date(Date.UTC(2000, month - 1, 1)),
  );
