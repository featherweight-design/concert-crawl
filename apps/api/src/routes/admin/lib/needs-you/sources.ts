// One adapter per Needs you kind. Each reads the same population as the admin
// surface it replaces and returns display-ready items; none of them mutates.
// Ranking and snooze filtering happen in index.ts, not here.

import { createHash } from 'node:crypto';
import {
  and,
  asc,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  lte,
  max,
  ne,
  or,
  sql,
} from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import {
  artistReports,
  artists,
  crawlRunPages,
  crawlRuns,
  crawlTriggers,
  db,
  emailSendLog,
  eventReportConfirms,
  eventReports,
  events,
  feedback,
  priceSubmissions,
  userEvents,
  userProfiles,
  venues,
  type SpotifyCandidateSnapshot,
} from '@concert-crawl/db';
import { AUTO_APPROVE_THRESHOLD } from '@concert-crawl/crawler-core';
import {
  MAX_QUEUE_SCREENSHOT_CHARS,
  canonicalizeArtist,
  feedbackScreenshotOf,
} from '@concert-crawl/types';
import type {
  NeedsYouArtistCandidate,
  NeedsYouItem,
  NeedsYouKind,
  NeedsYouRobotsResult,
  ShowReportStatus,
} from '@concert-crawl/types';
import {
  hasUpcomingShowExpr,
  nextShowDateExpr,
  nextShowVenueExpr,
} from '../../../../lib/artist-upcoming.js';
import { servableSpotifyCandidates } from '../../../../lib/artist-candidates.js';
import {
  EXHAUSTIBLE_STATUSES,
  isNotExhaustedExpr,
} from '../../../../lib/artist-exhaustion.js';
import { isLeadingCounter } from '../../../../lib/price-check.js';
import { ticketPageChecksFor } from '../../../../lib/ticket-page/check.js';
import {
  missingEventsSelect,
  missingEventsWhere,
  withMissingClassification,
} from '../missing-events.js';
import { TRIAGE_HISTORY_RUN_COUNT, deriveFaults } from '../triage.js';
import { parseRunRows } from '../../triage.js';
import { parseSuggestion, venueNameKey } from '../../venue-go-live.js';
import { answer, line } from './item-parts.js';
import { denverDate } from './keys.js';
import { lowReadingsOf, readingOf } from '../low-runs.js';
import { findQuietVenues, quietVenueItem } from './quiet-venues.js';
import { groupVenueNotices, type DroppedItem } from './venue-notices.js';
import {
  EMAIL_FAILING_STREAK,
  EMAIL_HEALTH_RECENT_LIMIT,
  EMAIL_QUIET_AFTER_MS,
  IN_FLIGHT_SEND_GRACE_MS,
  deriveEmailHealth,
  failureHttpStatus,
} from '../email-health.js';
import {
  PRICE_BATCH_MAX_DAYS,
  PRICE_BATCH_MIN_CORROBORATIONS,
  PRICE_BATCH_MIN_DAYS,
  forAdminClause,
} from '../price-for-admin.js';
import {
  loadPriceByTierByEventId,
  lowestHeadline,
} from '../../../../lib/price-aggregation/index.js';

// How far out an artist's next show may be for the artist to be worth a human's
// time, and the price-batch window. Both are product calls from the brief.
export const ARTIST_HORIZON_DAYS = 60;
export {
  PRICE_BATCH_MAX_DAYS,
  PRICE_BATCH_MIN_CORROBORATIONS,
  PRICE_BATCH_MIN_DAYS,
} from '../price-for-admin.js';

export interface SourceContext {
  now: Date;
}

type Adapter = (ctx: SourceContext) => Promise<NeedsYouItem[]>;

// ---------------------------------------------------------------------------
// Watchers
// ---------------------------------------------------------------------------

// Bind parameters per query stay far below Postgres's 65,535 limit however many
// events a bad crawl leaves unverified.
const WATCHER_CHUNK = 1000;

/** Watching rows per event. Events nobody watches are absent. */
export const watcherCounts = async (
  eventIds: string[],
): Promise<Map<string, number>> => {
  const counts = new Map<string, number>();
  for (let start = 0; start < eventIds.length; start += WATCHER_CHUNK) {
    const rows = await db
      .select({
        eventId: userEvents.eventId,
        total: sql<number>`count(*)::int`,
      })
      .from(userEvents)
      .where(
        and(
          inArray(
            userEvents.eventId,
            eventIds.slice(start, start + WATCHER_CHUNK),
          ),
          eq(userEvents.status, 'watching'),
        ),
      )
      .groupBy(userEvents.eventId);
    for (const row of rows) counts.set(row.eventId, row.total);
  }
  return counts;
};

// ---------------------------------------------------------------------------
// Missing shows: show-dropped, show-moved and venue-notice
// ---------------------------------------------------------------------------

const missingItems: Adapter = async ({ now }) => {
  const today = denverDate(now);
  const rows = withMissingClassification(
    await missingEventsSelect(today)
      .where(missingEventsWhere(today))
      .orderBy(asc(events.date)),
  );
  const watchers = await watcherCounts(rows.map((row) => row.id));
  // The new listing's time and last crawl, for the moved card's meta. A row of
  // our own events table: no request to any venue.
  const targetIds = rows.flatMap((row) =>
    row.classification === 'moved' && row.movedCandidate
      ? [row.movedCandidate.id]
      : [],
  );
  const targets = new Map(
    targetIds.length === 0
      ? []
      : (
          await db
            .select({
              id: events.id,
              showTime: events.showTime,
              lastSeenAt: events.lastSeenAt,
            })
            .from(events)
            .where(inArray(events.id, targetIds))
        ).map((target) => [target.id, target] as const),
  );
  const crawledFine = await otherShowsCrawledFineByVenue(
    [
      ...new Set(
        rows.flatMap((row) => (row.venueId === null ? [] : [row.venueId])),
      ),
    ],
    today,
  );

  const moved: NeedsYouItem[] = [];
  const dropped: DroppedItem[] = [];
  for (const row of rows) {
    const common = {
      title: row.title,
      venueId: row.venueId,
      venueName: row.venueName,
      fanDate: row.date,
      showTime: row.showTime,
      watchers: watchers.get(row.id) ?? 0,
    };
    const evidence = [
      ...line('Show date', row.date),
      ...line('Last seen', row.lastSeenAt?.toISOString().slice(0, 10)),
      ...line('Missing since', row.firstMissingAt?.toISOString().slice(0, 10)),
      ...line('Missing at this venue', row.clusterCount),
    ];
    const since = row.firstMissingAt?.getTime() ?? 0;

    // A live sibling (duplicate) outranks a moved candidate, as in
    // classifyMissing, so only a row classified `moved` becomes show-moved.
    if (row.classification === 'moved' && row.movedCandidate) {
      const target = row.movedCandidate;
      moved.push({
        ...common,
        key: `show-moved:${row.id}:${target.id}`,
        kind: 'show-moved',
        eventId: row.id,
        moveTo: {
          eventId: target.id,
          title: target.title,
          venueName: target.venueName,
          showTime: targets.get(target.id)?.showTime ?? null,
          crawledAt: targets.get(target.id)?.lastSeenAt?.toISOString() ?? null,
        },
        evidence: [
          ...evidence,
          ...line('Looks like', `${target.title} on ${target.date}`),
          ...line('At', target.venueName),
        ],
        answers: [
          answer('move_to', `Move to ${target.venueName ?? target.title}`, {
            notifiesFans: true,
            suggested: true,
          }),
          answer('cancelled', 'Cancelled', { notifiesFans: true }),
          answer('still_on', 'Still on', { undoable: true }),
        ],
      });
      continue;
    }

    dropped.push({
      ...common,
      key: `show-dropped:${row.id}:${since}`,
      kind: 'show-dropped',
      eventId: row.id,
      classification: row.classification,
      lastSeenAt: row.lastSeenAt?.toISOString() ?? null,
      otherShowsCrawledFine:
        row.venueId === null ? null : (crawledFine.get(row.venueId) ?? null),
      evidence: [...evidence, ...line('Looks like', row.classification)],
      answers: [
        answer('still_on', 'Still on', {
          undoable: true,
          suggested: row.classification === 'crawl_gap',
        }),
        answer('postponed', 'Postponed', { notifiesFans: true }),
        answer('cancelled', 'Cancelled', { notifiesFans: true }),
        answer('moved', 'Moved', { notifiesFans: true }),
      ],
      firstMissingAt: row.firstMissingAt,
    });
  }
  return [...moved, ...(await groupVenueNotices(dropped, crawledFine, now))];
};

// ---------------------------------------------------------------------------
// Venues: failing and blocked
// ---------------------------------------------------------------------------

// How many runs per venue the okStreakBefore scan reads, so the streak tops
// out at this number.
export const OK_STREAK_SCAN_RUNS = 100;

/**
 * Per failing venue: OK readings in a row immediately before the current
 * failure streak. As in triage (`isReading`, `findSubjectIndex`), skipped runs
 * carry no reading and are ignored, and an OK reading is a `success` or
 * `partial` run. One windowed query for all venues. A venue whose last 100
 * runs are all failures maps to 0.
 */
const okStreakBeforeFailure = async (
  venueIds: string[],
): Promise<Map<string, number>> => {
  const result = new Map<string, number>();
  if (venueIds.length === 0) return result;
  const ranked = db
    .select({
      venueId: crawlRuns.venueId,
      status: crawlRuns.status,
      createdAt: crawlRuns.createdAt,
      rn: sql<number>`row_number() over (partition by ${crawlRuns.venueId} order by ${crawlRuns.createdAt} desc, ${crawlRuns.id} desc)`.as(
        'rn',
      ),
    })
    .from(crawlRuns)
    // Test re-crawls are not readings of the venue's own streak.
    .where(
      and(inArray(crawlRuns.venueId, venueIds), eq(crawlRuns.trial, false)),
    )
    .as('ranked');
  const rows = await db
    .select({ venueId: ranked.venueId, status: ranked.status })
    .from(ranked)
    .where(lte(ranked.rn, OK_STREAK_SCAN_RUNS))
    .orderBy(asc(ranked.venueId), asc(ranked.rn));
  // rn is unique per venue (the window orders by created_at then id), so the
  // row order above is deterministic.

  // Rows are newest first per venue. Each venue starts in the failure streak,
  // moves to counting OK readings at its first non-failed reading, and is done
  // at the next reading that is not OK.
  const phase = new Map<string, 'failing' | 'counting' | 'done'>();
  for (const id of venueIds) result.set(id, 0);
  for (const row of rows) {
    if (row.status === 'skipped') continue;
    const current = phase.get(row.venueId) ?? 'failing';
    if (current === 'done') continue;
    if (current === 'failing' && row.status === 'failed') continue;
    if (row.status === 'success' || row.status === 'partial') {
      phase.set(row.venueId, 'counting');
      result.set(row.venueId, (result.get(row.venueId) ?? 0) + 1);
    } else {
      phase.set(row.venueId, 'done');
    }
  }
  return result;
};

/**
 * Per run id: pages fetched (crawl_run_pages rows; absent when none were
 * recorded) and the run's robots.txt result (crawl_runs.robots_txt_blocked).
 */
const ROBOTS_RESULTS: readonly NeedsYouRobotsResult[] = [
  'yes',
  'no',
  'unchecked',
];
const toRobotsResult = (value: string | null): NeedsYouRobotsResult | null =>
  ROBOTS_RESULTS.find((known) => known === value) ?? null;

const blockedRunDetails = async (
  runIds: string[],
): Promise<
  Map<string, { pages: number | null; robots: NeedsYouRobotsResult | null }>
> => {
  const result = new Map<
    string,
    { pages: number | null; robots: NeedsYouRobotsResult | null }
  >();
  if (runIds.length === 0) return result;
  const [runRows, pageRows] = await Promise.all([
    db
      .select({ id: crawlRuns.id, robots: crawlRuns.robotsTxtBlocked })
      .from(crawlRuns)
      .where(inArray(crawlRuns.id, runIds)),
    db
      .select({
        runId: crawlRunPages.crawlRunId,
        total: sql<number>`count(*)::int`,
      })
      .from(crawlRunPages)
      .where(inArray(crawlRunPages.crawlRunId, runIds))
      .groupBy(crawlRunPages.crawlRunId),
  ]);
  const pages = new Map(pageRows.map((row) => [row.runId, row.total] as const));
  for (const row of runRows) {
    result.set(row.id, {
      pages: pages.get(row.id) ?? null,
      robots: toRobotsResult(row.robots),
    });
  }
  return result;
};

/**
 * Per venue: other upcoming shows the venue's latest successful run still saw.
 * Run start is not stored, so it is approximated as created_at minus
 * duration_ms (a run row is written when the run ends; last_seen_at is bumped
 * during it). A venue with no successful run, or whose latest one has no
 * duration_ms, is absent (the caller reads that as null, never a guessed 0).
 */
const otherShowsCrawledFineByVenue = async (
  venueIds: string[],
  today: string,
): Promise<Map<string, number>> => {
  const result = new Map<string, number>();
  if (venueIds.length === 0) return result;
  const latest = db
    .selectDistinctOn([crawlRuns.venueId], {
      venueId: crawlRuns.venueId,
      runStart: sql<
        string | null
      >`(${crawlRuns.createdAt} - ${crawlRuns.durationMs} * interval '1 millisecond')`.as(
        'run_start',
      ),
    })
    .from(crawlRuns)
    .where(
      and(
        inArray(crawlRuns.venueId, venueIds),
        eq(crawlRuns.status, 'success'),
        // The venue's own latest crawl, as everywhere a fault is judged.
        eq(crawlRuns.trial, false),
      ),
    )
    .orderBy(
      asc(crawlRuns.venueId),
      desc(crawlRuns.createdAt),
      desc(crawlRuns.id),
    )
    .as('latest');
  const rows = await db
    .select({
      venueId: latest.venueId,
      total: sql<number>`count(${events.id})::int`,
    })
    .from(latest)
    .leftJoin(
      events,
      and(
        eq(events.venueId, latest.venueId),
        eq(events.status, 'upcoming'),
        gte(events.date, today),
        isNull(events.firstMissingAt),
        eq(events.hiddenFromConsumer, false),
        gte(events.lastSeenAt, sql`${latest.runStart}`),
      ),
    )
    .where(isNotNull(latest.runStart))
    .groupBy(latest.venueId);
  for (const row of rows) result.set(row.venueId, row.total);
  return result;
};

/** The path of the page we crawl ("/events"), from the stored URL; null if it is not one. */
const pathOf = (url: string | null | undefined): string | null => {
  if (!url) return null;
  try {
    const { pathname, search } = new URL(url);
    return `${pathname === '' ? '/' : pathname}${search}`.slice(0, 200);
  } catch {
    return null;
  }
};

const venueFaultItems: Adapter = async ({ now }) => {
  const today = denverDate(now);

  const [venueRows, rawRuns, nextShows] = await Promise.all([
    db
      .select({
        id: venues.id,
        name: venues.name,
        blockedAt: venues.blockedAt,
        consecutiveFailures: venues.consecutiveFailures,
        lastUrlCoverageAlertAt: venues.lastUrlCoverageAlertAt,
        lastUrlCoverageOkAt: venues.lastUrlCoverageOkAt,
        active: venues.active,
        crawlPausedAt: venues.crawlPausedAt,
        crawlPauseReason: venues.crawlPauseReason,
        // The stored robots.txt check and the page we crawl: never fetched here.
        robotsTxtAllowed: venues.robotsTxtAllowed,
        websiteUrl: venues.websiteUrl,
        venueType: venues.venueType,
        createdAt: venues.createdAt,
      })
      .from(venues)
      // A removed venue is never crawled again, so a fault on it is nothing
      // to answer, and its re-crawl answer could only be refused. The venue
      // list leaves it out the same way.
      .where(and(eq(venues.verified, true), isNull(venues.removedAt))),
    // A test re-crawl's run never moves the venue's streak, so it raises no
    // fault and is no reading here.
    db.execute(sql`
      SELECT id, venue_id, status, reason, http_status_code, error_message,
             events_found, events_usable, events_inserted, events_updated,
             furthest_event_date, created_at
      FROM (
        SELECT cr.id, cr.venue_id, cr.status, cr.reason, cr.http_status_code,
               cr.error_message, cr.events_found, cr.events_usable,
               cr.events_inserted, cr.events_updated, cr.furthest_event_date,
               cr.created_at,
               row_number() OVER (
                 PARTITION BY cr.venue_id ORDER BY cr.created_at DESC
               ) AS rn
        FROM ${crawlRuns} cr
        JOIN ${venues} vn ON vn.id = cr.venue_id AND vn.verified = true
          AND vn.removed_at IS NULL
        WHERE cr.trial = false
      ) ranked
      WHERE rn <= ${TRIAGE_HISTORY_RUN_COUNT}
    `),
    db
      .select({
        venueId: events.venueId,
        soonest: sql<string>`min(${events.date})`,
        total: sql<number>`count(*)::int`,
      })
      .from(events)
      .where(
        and(
          eq(events.status, 'upcoming'),
          gte(events.date, today),
          isNull(events.firstMissingAt),
          eq(events.hiddenFromConsumer, false),
        ),
      )
      .groupBy(events.venueId),
  ]);

  const runs = parseRunRows(rawRuns);
  // Only the two hard-band conditions this queue carries. Coverage is not
  // read, so an empty list is the honest input for it.
  const faults = deriveFaults({ venues: venueRows, runs, coverage: [], now });

  const soonestByVenue = new Map(
    nextShows.flatMap((row) =>
      row.venueId === null ? [] : [[row.venueId, row.soonest] as const],
    ),
  );

  const showCountByVenue = new Map(
    nextShows.flatMap((row) =>
      row.venueId === null ? [] : [[row.venueId, row.total] as const],
    ),
  );
  const venueById = new Map(venueRows.map((row) => [row.id, row] as const));

  const hardFaults = faults.filter(
    (fault) => fault.condition === 'failed' || fault.condition === 'blocked',
  );
  // Both kinds read the OK streak: "Before this: 62 OK runs in a row" is drawn
  // on the blocked panel, the failing one carries it too.
  const faultVenueIds = hardFaults.map((fault) => fault.venueId);
  const blockedRunIds = hardFaults.flatMap((fault) =>
    fault.condition === 'blocked' && fault.crawlRunId !== null
      ? [fault.crawlRunId]
      : [],
  );
  const quietVenues = await findQuietVenues({
    venues: venueRows,
    runs,
    faultVenueIds: new Set(faultVenueIds),
    now,
  });
  const shownVenueIds = new Set([
    ...faultVenueIds,
    ...quietVenues.map(({ venue }) => venue.id),
  ]);
  const [okStreaks, blockedRunExtras, readings] = await Promise.all([
    okStreakBeforeFailure(faultVenueIds),
    blockedRunDetails(blockedRunIds),
    lowReadingsOf(runs.filter((run) => shownVenueIds.has(run.venueId))),
  ]);

  const commonOf = (venueId: string, venueName: string) => {
    const venueRow = venueById.get(venueId);
    const lastRuns = runs
      .filter((run) => run.venueId === venueId)
      .sort(
        (left, right) => right.createdAt.getTime() - left.createdAt.getTime(),
      )
      .slice(0, 14)
      .map((run) => ({
        at: run.createdAt.toISOString(),
        status: run.status,
        reason: run.reason ?? null,
        errorMessage: run.errorMessage,
        eventsFound: run.eventsFound,
        httpStatus: run.httpStatusCode,
        low: readingOf(readings, run.id).low,
      }));
    return {
      venueId,
      venueName,
      fanDate: soonestByVenue.get(venueId) ?? null,
      watchers: 0,
      lastRuns,
      venueLive: venueRow?.active ?? false,
      pausedAt: venueRow?.crawlPausedAt?.toISOString() ?? null,
      pauseReason: venueRow?.crawlPauseReason ?? null,
      blockedAt: venueRow?.blockedAt?.toISOString() ?? null,
      consecutiveFailures: venueRow?.consecutiveFailures ?? 0,
      robotsTxtAllowed: venueRow?.robotsTxtAllowed ?? null,
      robotsPath: pathOf(venueRow?.websiteUrl),
      showCount: showCountByVenue.get(venueId) ?? 0,
    };
  };

  const items: NeedsYouItem[] = quietVenues.map((found) =>
    quietVenueItem(found, commonOf(found.venue.id, found.venue.name)),
  );
  for (const fault of faults) {
    if (fault.condition !== 'failed' && fault.condition !== 'blocked') continue;
    // The key is the venue and the kind of fault, with no timestamp. The
    // "since" of a streak is read from a 30-run window and slides forward as
    // old runs fall out of it, which would make a snoozed fault reappear.
    const common = commonOf(fault.venueId, fault.venue);

    if (fault.condition === 'failed') {
      items.push({
        ...common,
        key: `venue-failing:${fault.venueId}`,
        kind: 'venue-failing',
        title: `${fault.venue} crawl is failing`,
        cause: fault.evidence.errorClass,
        okStreakBefore: okStreaks.get(fault.venueId) ?? null,
        evidence: [
          ...line('Consecutive failures', fault.evidence.failures),
          ...line('Failing for', fault.dur),
          ...line('Error', fault.evidence.errorClass),
        ],
        answers: [
          answer('re_crawl_now', 'Re-crawl now'),
          // The "..." says it opens the Pause panel first (A3 2c #16).
          answer('keep_paused', 'Keep paused...'),
        ],
      });
    } else {
      items.push({
        ...common,
        key: `venue-blocked:${fault.venueId}`,
        kind: 'venue-blocked',
        title: `${fault.venue} is blocking the crawler`,
        cause:
          fault.evidence.status === null
            ? null
            : `HTTP ${fault.evidence.status}`,
        okStreakBefore: okStreaks.get(fault.venueId) ?? null,
        pagesThisRun:
          fault.crawlRunId === null
            ? null
            : (blockedRunExtras.get(fault.crawlRunId)?.pages ?? null),
        robots:
          fault.crawlRunId === null
            ? null
            : (blockedRunExtras.get(fault.crawlRunId)?.robots ?? null),
        evidence: [
          ...line('Blocked for', fault.dur),
          ...line('HTTP status', fault.evidence.status),
          ...line('Refusals', fault.evidence.refusals),
          ...line('Last success', fault.evidence.lastSuccess),
        ],
        answers: [
          answer('re_crawl_once', 'Re-crawl once'),
          answer('pause_crawling', 'Pause crawling...'),
        ],
      });
    }
  }
  return items;
};

// ---------------------------------------------------------------------------
// Venues that have not answered
// ---------------------------------------------------------------------------

/** Days a permission note waits before it comes back as a decision (D7a). */
export const NO_REPLY_DAYS = 14;

const NO_REPLY_MS = NO_REPLY_DAYS * 24 * 60 * 60 * 1000;

const askedDay = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Denver',
  month: 'short',
  day: 'numeric',
});

/**
 * A draft whose permission note has gone unanswered for 14 days. It reads
 * `permission_asked_at` only: nothing here pauses the venue or sets a resume
 * date, so `venue-auto-resume.ts` never touches it.
 */
const venueNoReplyItems: Adapter = async ({ now }) => {
  const cutoff = new Date(now.getTime() - NO_REPLY_MS);
  const drafts = await db
    .select({
      id: venues.id,
      name: venues.name,
      contactEmail: venues.contactEmail,
      robotsTxtAllowed: venues.robotsTxtAllowed,
      permissionAskedAt: venues.permissionAskedAt,
    })
    .from(venues)
    .where(
      and(
        eq(venues.active, false),
        isNull(venues.wentLiveAt),
        isNull(venues.removedAt),
        isNotNull(venues.permissionAskedAt),
        lte(venues.permissionAskedAt, cutoff),
      ),
    );
  if (drafts.length === 0) return [];

  const [tests, suggestions] = await Promise.all([
    db
      .selectDistinctOn([crawlTriggers.venueId], {
        venueId: crawlTriggers.venueId,
        result: crawlTriggers.testResult,
      })
      .from(crawlTriggers)
      .where(
        and(
          eq(crawlTriggers.mode, 'test'),
          isNotNull(crawlTriggers.testResult),
          inArray(
            crawlTriggers.venueId,
            drafts.map((draft) => draft.id),
          ),
        ),
      )
      .orderBy(crawlTriggers.venueId, desc(crawlTriggers.createdAt)),
    db
      .select({
        id: feedback.id,
        userId: feedback.userId,
        message: feedback.message,
      })
      .from(feedback)
      .where(eq(feedback.category, 'venue_suggestion')),
  ]);

  // One row per venue: its latest test.
  const foundByVenue = new Map<string, number>();
  for (const test of tests) {
    if (!foundByVenue.has(test.venueId) && test.result) {
      foundByVenue.set(test.venueId, test.result.found);
    }
  }
  const fansByName = new Map<string, Set<string>>();
  for (const row of suggestions) {
    const parsed = parseSuggestion(row.message);
    if (!parsed) continue;
    const key = venueNameKey(parsed.name);
    const fans = fansByName.get(key) ?? new Set<string>();
    fans.add(row.userId ?? row.id);
    fansByName.set(key, fans);
  }

  return drafts.flatMap((draft): NeedsYouItem[] => {
    if (draft.permissionAskedAt === null) return [];
    const asked = draft.permissionAskedAt;
    const found = foundByVenue.get(draft.id) ?? null;
    const fans = fansByName.get(venueNameKey(draft.name))?.size ?? 0;
    return [
      {
        key: `venue-no-reply:${draft.id}`,
        kind: 'venue-no-reply',
        title: `${draft.name} hasn't answered in ${NO_REPLY_DAYS} days`,
        venueId: draft.id,
        venueName: draft.name,
        fanDate: null,
        watchers: 0,
        evidence: [
          ...line('Asked', askedDay.format(asked)),
          ...line('Sent to', draft.contactEmail),
          ...line('Shows found', found),
          ...line(
            'robots.txt',
            draft.robotsTxtAllowed === null
              ? null
              : draft.robotsTxtAllowed
                ? 'Allows us'
                : 'Disallows us',
          ),
          ...line('Asked for by', fans > 0 ? fans : null),
        ],
        answers: [
          answer('they_said_yes', 'They said yes', { suggested: true }),
          answer('ask_again', 'Ask again'),
        ],
      },
    ];
  });
};

// ---------------------------------------------------------------------------
// Artists
// ---------------------------------------------------------------------------

const MAX_CANDIDATES = 5;

/** The reasons on each artist's open reports, in one query. */
const openReportReasons = async (
  artistIds: string[],
): Promise<Map<string, string[]>> => {
  const reasons = new Map<string, string[]>();
  if (artistIds.length === 0) return reasons;
  const rows = await db
    .select({ artistId: artistReports.artistId, reason: artistReports.reason })
    .from(artistReports)
    .where(
      and(
        inArray(artistReports.artistId, artistIds),
        eq(artistReports.status, 'open'),
      ),
    );
  for (const row of rows) {
    const seen = reasons.get(row.artistId);
    if (!seen) reasons.set(row.artistId, [row.reason]);
    else if (!seen.includes(row.reason)) seen.push(row.reason);
  }
  return reasons;
};

/**
 * Which of these Spotify ids belong to an artist we have shows for (an event
 * under that artist's name), in one query: "Plays Denver" is our own events.
 */
const spotifyIdsWithShows = async (
  spotifyIds: string[],
): Promise<Set<string>> => {
  const unique = [...new Set(spotifyIds)];
  if (unique.length === 0) return new Set();
  const rows = await db
    .select({ spotifyArtistId: artists.spotifyArtistId })
    .from(artists)
    .where(
      and(
        inArray(artists.spotifyArtistId, unique),
        // Any show we list for them, past or coming: a fan-visible event under
        // the artist's own name (the headliner, as the lists key it).
        sql`exists (select 1 from ${events} where ${events.canonicalArtist} = ${artists.canonicalName} and ${events.hiddenFromConsumer} = false)`,
      ),
    );
  return new Set(
    rows.flatMap((row) => (row.spotifyArtistId ? [row.spotifyArtistId] : [])),
  );
};

/** The stored candidates, the artist's own name first, then the stored order. */
const artistCandidates = (
  row: {
    canonicalName: string;
    spotifyArtistId: string | null;
    candidates: SpotifyCandidateSnapshot[] | null;
  },
  withShows: Set<string>,
): NeedsYouArtistCandidate[] =>
  (row.candidates ?? [])
    .map((cand): NeedsYouArtistCandidate => ({
      id: cand.id,
      name: cand.name,
      imageUrl: cand.imageUrl,
      genres: cand.genres,
      spotifyUrl: cand.spotifyUrl,
      current: cand.id === row.spotifyArtistId,
      // The same normaliser that made the artist's canonical name, so a
      // name with a diacritic or an ampersand still counts as the same act.
      exact: canonicalizeArtist(cand.name) === row.canonicalName,
      playsDenver: withShows.has(cand.id),
    }))
    .sort((left, right) => Number(right.exact) - Number(left.exact))
    .slice(0, MAX_CANDIDATES);

const artistItems: Adapter = async () => {
  const openReports = sql<number>`(
    select count(*)::int from ${artistReports}
    where ${artistReports.artistId} = ${artists.id}
      and ${artistReports.status} = 'open'
  )`;

  const rows = await db
    .select({
      id: artists.id,
      name: artists.name,
      matchStatus: artists.matchStatus,
      // "Keep this match" confirms an unconfirmed auto-match or dismisses open
      // reports; with neither, the API refuses it (422), so it is not offered.
      // Mirrors `keepThisMatch` in answers-artists.ts: change them together.
      confirmable: sql<boolean>`(${artists.autoMatchedAt} is not null and ${artists.spotifyArtistId} is not null)`,
      reportCount: openReports,
      nextShow: nextShowDateExpr(ARTIST_HORIZON_DAYS),
      nextShowVenue: nextShowVenueExpr(ARTIST_HORIZON_DAYS),
      canonicalName: artists.canonicalName,
      spotifyArtistId: artists.spotifyArtistId,
      photoUrl: artists.photoUrl,
      candidates: servableSpotifyCandidates(),
    })
    .from(artists)
    .where(
      and(
        eq(artists.hidden, false),
        hasUpcomingShowExpr(ARTIST_HORIZON_DAYS),
        sql`(
          (${inArray(artists.matchStatus, [...EXHAUSTIBLE_STATUSES])}
            and ${isNotExhaustedExpr()})
          or ${openReports} > 0
        )`,
      ),
    );

  const reasons = await openReportReasons(rows.map((row) => row.id));
  const denver = await spotifyIdsWithShows(
    rows.flatMap((row) => (row.candidates ?? []).map((cand) => cand.id)),
  );

  return rows.map((row): NeedsYouItem => ({
    key: `artist:${row.id}:${row.matchStatus}`,
    kind: 'artist',
    title: row.name,
    venueId: null,
    venueName: null,
    fanDate: row.nextShow,
    watchers: 0,
    artistId: row.id,
    matchStatus: row.matchStatus,
    reportCount: row.reportCount,
    nextShowVenue: row.nextShowVenue,
    spotifyArtistId: row.spotifyArtistId,
    photoUrl: row.photoUrl,
    reportReasons: reasons.get(row.id) ?? [],
    candidates: artistCandidates(row, denver),
    evidence: [
      ...line('Match status', row.matchStatus),
      ...line('Open reports', row.reportCount > 0 ? row.reportCount : null),
      ...line('Next show', row.nextShow),
    ],
    answers: [
      answer('pick_the_right_artist', 'Pick the right artist'),
      ...(row.confirmable || row.reportCount > 0
        ? [answer('keep_this_match', 'Keep this match', { undoable: true })]
        : []),
      answer('no_photo', 'No photo'),
    ],
  }));
};

// ---------------------------------------------------------------------------
// Low-confidence events
// ---------------------------------------------------------------------------

/** A numeric column (a string off the driver) as a number, null if it isn't one. */
const finiteOrNull = (value: string | number | null): number | null => {
  if (value === null) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

const lowConfidenceItems: Adapter = async ({ now }) => {
  const today = denverDate(now);
  const rows = await db
    .select({
      id: events.id,
      title: events.title,
      date: events.date,
      showTime: events.showTime,
      venueId: events.venueId,
      venueName: venues.name,
      confidence: events.confidenceScore,
      strategy: events.extractionStrategy,
      artist: events.artist,
      description: events.description,
    })
    .from(events)
    .leftJoin(venues, eq(events.venueId, venues.id))
    .where(
      and(
        eq(events.verified, false),
        // An event an admin ruled Not a concert is answered, not undecided.
        eq(events.hiddenFromConsumer, false),
        // A show the crawler stopped seeing is a show-dropped item already,
        // and a cancelled or postponed one has been decided: neither is also
        // a low-confidence question.
        eq(events.status, 'upcoming'),
        isNull(events.firstMissingAt),
        gte(events.date, today),
      ),
    );
  const ids = rows.map((row) => row.id);
  const watchers = await watcherCounts(ids);
  // The price is read through the shared tier loader, never from the event's
  // own price columns, so this panel and Browse agree on what is listed.
  const tiers = await loadPriceByTierByEventId(ids);
  const listedOf = (eventId: string) => {
    // The pipeline's own pick, so this panel and Browse cannot disagree.
    const headline = lowestHeadline(tiers.get(eventId) ?? []);
    return headline
      ? { priceMin: headline.priceMin, priceMax: headline.priceMax }
      : { priceMin: null, priceMax: null };
  };

  return rows.map((row): NeedsYouItem => ({
    key: `event-low-confidence:${row.id}`,
    kind: 'event-low-confidence',
    title: row.title,
    venueId: row.venueId,
    venueName: row.venueName,
    fanDate: row.date,
    showTime: row.showTime,
    watchers: watchers.get(row.id) ?? 0,
    eventId: row.id,
    artist: row.artist,
    ...listedOf(row.id),
    description: row.description,
    confidence: finiteOrNull(row.confidence),
    autoApproveBar: AUTO_APPROVE_THRESHOLD,
    evidence: [
      ...line('Show date', row.date),
      ...line('Confidence', row.confidence),
      ...line('Extracted by', row.strategy),
    ],
    answers: [
      answer('not_a_concert', 'Not a concert', { undoable: true }),
      answer('its_a_show', "It's a show", { undoable: true }),
      answer('edit_then_list', 'Edit, then list'),
    ],
  }));
};

// ---------------------------------------------------------------------------
// Fan show reports held for the admin
// ---------------------------------------------------------------------------

const REPORT_APPROVE_LABEL: Record<ShowReportStatus, string> = {
  'sold-out': 'Mark sold out',
  cancelled: 'Mark cancelled',
  postponed: 'Mark postponed',
  available: 'Mark tickets available',
};

const showReportItems: Adapter = async ({ now }) => {
  const rows = await db
    .select({
      reportId: eventReports.id,
      status: eventReports.status,
      evidenceMethod: eventReports.evidenceMethod,
      evidenceUrl: eventReports.evidenceUrl,
      note: eventReports.note,
      createdAt: eventReports.createdAt,
      handle: userProfiles.handle,
      eventId: events.id,
      title: events.title,
      date: events.date,
      showTime: events.showTime,
      venueName: venues.name,
      confirms: sql<number>`(select count(*)::int from ${eventReportConfirms} where ${eventReportConfirms.reportId} = ${eventReports.id})`,
    })
    .from(eventReports)
    .innerJoin(events, eq(events.id, eventReports.eventId))
    .leftJoin(venues, eq(venues.id, events.venueId))
    .leftJoin(userProfiles, eq(userProfiles.userId, eventReports.reporterId))
    .where(
      and(
        isNotNull(eventReports.heldForAdminAt),
        isNull(eventReports.resolvedAt),
        // A hidden or played show has nobody left to tell.
        eq(events.hiddenFromConsumer, false),
        gte(events.date, denverDate(now)),
      ),
    );
  const watchers = await watcherCounts(rows.map((row) => row.eventId));

  return rows.map((row): NeedsYouItem => ({
    key: `show-report:${row.reportId}`,
    kind: 'show-report',
    title: row.title,
    // No venue id, so it can't be turned off as Not useful for a venue: a
    // held report nobody sees would never reach fans.
    venueId: null,
    venueName: row.venueName,
    fanDate: row.date,
    watchers: watchers.get(row.eventId) ?? 0,
    eventId: row.eventId,
    reportId: row.reportId,
    reportStatus: row.status,
    showTime: row.showTime,
    confirms: row.confirms,
    evidenceMethod: row.evidenceMethod,
    evidenceUrl: row.evidenceUrl,
    note: row.note,
    handle: row.handle,
    reportedAt: row.createdAt.toISOString(),
    evidence: [
      ...line('Show date', row.date),
      ...line('Reported', row.status),
      ...line('Fans who confirmed', row.confirms),
    ],
    answers: [
      answer('approve_report', REPORT_APPROVE_LABEL[row.status], {
        notifiesFans: true,
        suggested: true,
      }),
      answer('turn_down_report', 'Turn it down', { undoable: true }),
    ],
  }));
};

// ---------------------------------------------------------------------------
// Price checks (contests) and the price batch
// ---------------------------------------------------------------------------

/**
 * How many prices each checking fan has submitted, and how many of those are
 * approved (corroborated or verified), in one grouped query.
 */
const checkerCounts = async (
  userIds: string[],
): Promise<Map<string, { all: number; approved: number }>> => {
  const counts = new Map<string, { all: number; approved: number }>();
  const unique = [...new Set(userIds)];
  if (unique.length === 0) return counts;
  const rows = await db
    .select({
      userId: priceSubmissions.userId,
      all: sql<number>`count(*)::int`,
      approved: sql<number>`count(*) filter (where ${priceSubmissions.status} = 'corroborated')::int`,
    })
    .from(priceSubmissions)
    // Their track record: the prices they submitted, not the price checks
    // (which carry a disputed id), so the item in question is not counted.
    .where(
      and(
        inArray(priceSubmissions.userId, unique),
        isNull(priceSubmissions.disputedSubmissionId),
      ),
    )
    .groupBy(priceSubmissions.userId);
  for (const row of rows) {
    if (row.userId)
      counts.set(row.userId, { all: row.all, approved: row.approved });
  }
  return counts;
};

const priceCheckItems: Adapter = async ({ now }) => {
  const today = denverDate(now);
  const parent = alias(priceSubmissions, 'parent');
  const rows = await db
    .select({
      contestId: parent.id,
      counterId: priceSubmissions.id,
      eventId: parent.eventId,
      eventTitle: events.title,
      eventDate: events.date,
      venueId: venues.id,
      venueName: venues.name,
      listedMin: parent.priceMin,
      listedMax: parent.priceMax,
      checkedMin: priceSubmissions.priceMin,
      checkedMax: priceSubmissions.priceMax,
      tier: priceSubmissions.tier,
      listedAt: parent.createdAt,
      checkedAt: priceSubmissions.createdAt,
      checkedFans: priceSubmissions.corroborationCount,
      checkerId: priceSubmissions.userId,
      ticketUrl: events.ticketUrl,
      fans: parent.corroborationCount,
    })
    .from(priceSubmissions)
    .innerJoin(parent, eq(parent.id, priceSubmissions.disputedSubmissionId))
    .innerJoin(events, eq(events.id, parent.eventId))
    .innerJoin(venues, eq(venues.id, events.venueId))
    .where(
      and(
        eq(priceSubmissions.status, 'pending'),
        isNotNull(priceSubmissions.disputedSubmissionId),
        // One item per check, on its leading update, like the contest list:
        // answering decides the whole check.
        isLeadingCounter(),
        // A price check on a show that has happened, or one a fan cannot see,
        // decides nothing anybody reads, and a past one would rank first for
        // being the soonest date. The parent's own status is left to the
        // contest list this mirrors (routes/admin/contests.ts).
        eq(events.hiddenFromConsumer, false),
        gte(events.date, today),
      ),
    );
  const watchers = await watcherCounts(rows.map((row) => row.eventId));
  const checkers = await checkerCounts(
    rows.flatMap((row) => row.checkerId ?? []),
  );
  const ticketChecks = await ticketPageChecksFor(
    rows.map((row) => row.eventId),
    now,
  );

  return rows.map((row): NeedsYouItem => ({
    key: `price-check:${row.contestId}:${row.counterId}`,
    kind: 'price-check',
    title: row.eventTitle,
    venueId: row.venueId,
    venueName: row.venueName,
    fanDate: row.eventDate,
    watchers: watchers.get(row.eventId) ?? 0,
    contestId: row.contestId,
    counterId: row.counterId,
    listedPrice: row.listedMin,
    checkedPrice: row.checkedMin,
    listedMax: row.listedMax,
    checkedMax: row.checkedMax,
    tier: row.tier,
    listedAt: row.listedAt.toISOString(),
    checkedAt: row.checkedAt.toISOString(),
    checkedFans: row.checkedFans,
    eventId: row.eventId,
    ticketUrl: row.ticketUrl,
    ticketCheck: ticketChecks.get(row.eventId) ?? null,
    checkerSubmissions: checkers.get(row.checkerId ?? '')?.all ?? 0,
    checkerApproved: checkers.get(row.checkerId ?? '')?.approved ?? 0,
    evidence: [
      ...line('Show date', row.eventDate),
      ...line('Listed price', row.listedMin),
      ...line('Checked price', row.checkedMin),
      ...line('Fans backing the listed price', row.fans),
    ],
    answers: [
      answer('use_checked_price', 'Use checked price', { notifiesFans: true }),
      answer('keep_listed_price', 'Keep listed price', { notifiesFans: true }),
    ],
  }));
};

const priceBatchItems: Adapter = async ({ now }) => {
  const today = denverDate(now);
  const rows = await db
    .select({
      id: priceSubmissions.id,
      date: events.date,
      heldForAdminAt: priceSubmissions.heldForAdminAt,
    })
    .from(priceSubmissions)
    .innerJoin(events, eq(events.id, priceSubmissions.eventId))
    .where(
      and(
        eq(priceSubmissions.status, 'pending'),
        isNull(priceSubmissions.disputedSubmissionId),
        // Only shows a fan can see: approving a price on a hidden or called-off
        // show changes nothing anybody reads.
        eq(events.hiddenFromConsumer, false),
        eq(events.status, 'upcoming'),
        // A price held for the admin (the "approve prices myself" setting) is
        // always the admin's to decide; any other waits for its corroborations
        // and the product window. Shared with Submitted prices' Waiting for
        // you chip, so every price here is under it.
        forAdminClause(today),
      ),
    )
    .orderBy(asc(events.date), asc(priceSubmissions.id));
  const [first] = rows;
  if (!first) return [];

  return [
    {
      // The key names the exact set of submissions, so a snooze covers the
      // batch the admin saw and a newly corroborated price is a new question.
      key: `price-batch:${createHash('sha256')
        .update(rows.map((row) => row.id).join(','))
        .digest('hex')
        .slice(0, 12)}`,
      kind: 'price-batch',
      title: `${rows.length} new ${rows.length === 1 ? 'price' : 'prices'}`,
      venueId: null,
      venueName: null,
      fanDate: first.date,
      watchers: 0,
      submissionIds: rows.map((row) => row.id),
      // A held price skips the window, so the range is only true of the batch
      // when none is held: otherwise null, and the card names no range.
      fanWindow: rows.some((row) => row.heldForAdminAt !== null)
        ? null
        : { minDays: PRICE_BATCH_MIN_DAYS, maxDays: PRICE_BATCH_MAX_DAYS },
      evidence: [
        ...line('Prices', rows.length),
        ...line('Soonest show', first.date),
        ...line('Corroborations each', `${PRICE_BATCH_MIN_CORROBORATIONS}+`),
      ],
      answers: [
        answer('approve_all', 'Approve all'),
        answer('review', 'Review'),
      ],
    },
  ];
};

// ---------------------------------------------------------------------------
// Bugs
// ---------------------------------------------------------------------------

/**
 * The screenshot a reporter attached, if it is usable. Reporter-controlled,
 * and rows stored before the write check may hold anything: only our own
 * inline image format, under the queue's tighter cap, goes into the queue,
 * never a URL the admin's browser would be sent to fetch. Reads the legacy
 * `screenshotDataUrl` too, so the queue agrees with the Feedback list.
 */
const screenshotOf = (metadata: unknown): string | null =>
  feedbackScreenshotOf(metadata, MAX_QUEUE_SCREENSHOT_CHARS);

/** The device line a reporter's widget sent (`metadata.device`), cut to a safe length. */
const deviceOf = (metadata: unknown): string | null => {
  if (typeof metadata !== 'object' || metadata === null) return null;
  const device = Reflect.get(metadata, 'device');
  // By code point, so an emoji at the cut is never split into a lone surrogate.
  return typeof device === 'string' && device.trim() !== ''
    ? Array.from(device.trim()).slice(0, 120).join('')
    : null;
};

const bugItems: Adapter = async () => {
  const rows = await db
    .select({
      id: feedback.id,
      message: feedback.message,
      pageUrl: feedback.pageUrl,
      createdAt: feedback.createdAt,
      metadata: feedback.metadata,
      issueUrl: feedback.issueUrl,
      handle: userProfiles.handle,
    })
    .from(feedback)
    .leftJoin(userProfiles, eq(userProfiles.userId, feedback.userId))
    .where(and(eq(feedback.category, 'bug'), eq(feedback.status, 'unread')));

  return rows.map((row): NeedsYouItem => ({
    key: `bug:${row.id}`,
    kind: 'bug',
    title:
      row.message.length > 80 ? `${row.message.slice(0, 77)}...` : row.message,
    venueId: null,
    venueName: null,
    fanDate: null,
    watchers: 0,
    feedbackId: row.id,
    message: row.message,
    createdAt: row.createdAt.toISOString(),
    handle: row.handle,
    screenshot: screenshotOf(row.metadata),
    issueUrl: row.issueUrl,
    device: deviceOf(row.metadata),
    evidence: [
      ...line('Page', row.pageUrl),
      ...line('Reported', row.createdAt.toISOString().slice(0, 10)),
    ],
    answers: [answer('resolve', 'Resolve')],
  }));
};

// The email Failing card (addendum 7, item 4). The Health EMAIL tile's Failing
// state, read the same way: the newest sends of the last 48 hours with
// in-flight claims left out, the newest 3 all failed. Bouncing and Quiet are
// never items. One item, keyed on the provider, so it clears itself the moment
// a send (a test counts) goes out. Both answers are client-side: Send me a test
// posts to Operations > Emails' test send, Email on Health navigates.
const emailFailingItems: Adapter = async ({ now }) => {
  const settled = or(
    ne(emailSendLog.status, 'failed'),
    lte(
      emailSendLog.createdAt,
      new Date(now.getTime() - IN_FLIGHT_SEND_GRACE_MS),
    ),
  );
  const [recent, lastSent] = await Promise.all([
    db
      .select({
        status: emailSendLog.status,
        templateKey: emailSendLog.templateKey,
        createdAt: emailSendLog.createdAt,
        errorReason: emailSendLog.errorReason,
      })
      .from(emailSendLog)
      .where(
        and(
          gte(
            emailSendLog.createdAt,
            new Date(now.getTime() - EMAIL_QUIET_AFTER_MS),
          ),
          settled,
        ),
      )
      .orderBy(desc(emailSendLog.createdAt))
      .limit(EMAIL_HEALTH_RECENT_LIMIT),
    db
      .select({ at: max(emailSendLog.createdAt) })
      .from(emailSendLog)
      .where(eq(emailSendLog.status, 'sent')),
  ]);
  const lastSentAt = lastSent[0]?.at ?? null;
  if (deriveEmailHealth(recent, lastSentAt, now.getTime()).state !== 'failing')
    return [];
  const failedSends = recent.slice(0, EMAIL_FAILING_STREAK).map((row) => ({
    at: row.createdAt.toISOString(),
    templateKey: row.templateKey,
    httpStatus: failureHttpStatus(row.errorReason),
  }));
  const lastGoodSendAt = lastSentAt === null ? null : lastSentAt.toISOString();
  return [
    {
      key: 'email-failing:resend',
      kind: 'email-failing',
      title: "Emails aren't going out",
      venueId: null,
      venueName: null,
      fanDate: null,
      watchers: 0,
      failedSends,
      lastGoodSendAt,
      evidence: [
        ...line('Provider', 'Resend'),
        ...line('Last good send', lastGoodSendAt),
        ...line('Failed sends', failedSends.length),
      ],
      answers: [
        answer('send_test', 'Send me a test', { suggested: true }),
        answer('email_on_health', 'Email on Health'),
      ],
    },
  ];
};

// ---------------------------------------------------------------------------
// Registry
// ---------------------------------------------------------------------------

// show-dropped, show-moved and venue-notice share one query, and so do the three
// venue crawl kinds, so adapters are keyed by the group of kinds they produce.
// Each runs once per request no matter how many of its kinds are wanted.
const GROUPS: { kinds: NeedsYouKind[]; adapter: Adapter }[] = [
  {
    kinds: ['show-dropped', 'show-moved', 'venue-notice'],
    adapter: missingItems,
  },
  {
    kinds: ['venue-failing', 'venue-blocked', 'venue-quiet'],
    adapter: venueFaultItems,
  },
  { kinds: ['venue-no-reply'], adapter: venueNoReplyItems },
  { kinds: ['artist'], adapter: artistItems },
  { kinds: ['event-low-confidence'], adapter: lowConfidenceItems },
  { kinds: ['show-report'], adapter: showReportItems },
  { kinds: ['price-check'], adapter: priceCheckItems },
  { kinds: ['price-batch'], adapter: priceBatchItems },
  { kinds: ['bug'], adapter: bugItems },
  { kinds: ['email-failing'], adapter: emailFailingItems },
];

/** Every current item, or only those of `kind`, in no particular order. */
export const loadNeedsYouItems = async (
  ctx: SourceContext,
  kind?: NeedsYouKind,
): Promise<NeedsYouItem[]> => {
  const wanted = GROUPS.filter(
    (group) => kind === undefined || group.kinds.includes(kind),
  );
  const loaded = await Promise.all(wanted.map((group) => group.adapter(ctx)));
  return loaded
    .flat()
    .filter((item) => kind === undefined || item.kind === kind);
};
