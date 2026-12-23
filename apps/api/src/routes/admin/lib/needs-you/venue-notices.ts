// One crawl run that drops many of a venue's shows makes one venue notice, not
// one card per show (addendum 3, `06-venue-notice`). Every show the crawler
// drops in a run shares that run's start as its `first_missing_at`, so the
// venue and that instant name the run.

import { and, eq, gte, inArray, notExists, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { auditLog, db, userEvents, venues } from '@concert-crawl/db';
import type { NeedsYouItem } from '@concert-crawl/types';
import { answer, line } from './item-parts.js';
import {
  LOOK_AT_EACH_SLUG,
  NEEDS_YOU_ANSWER_ACTION,
  NEEDS_YOU_UNDO_ACTION,
} from './keys.js';
import { loadActiveSnoozes, notUsefulKey } from './snoozes.js';

/** Hugh, 2026-11-12: 5 shows, or a quarter of the listings, whichever is fewer. */
export const NOTICE_MIN_SHOWS = 5;
export const NOTICE_LISTING_SHARE = 1 / 4;
/** One show is never "many", however few a venue lists. */
const NOTICE_FLOOR = 2;

type DroppedShow = Extract<NeedsYouItem, { kind: 'show-dropped' }>;

/** A show-dropped item with the instant its run started, before grouping. */
export type DroppedItem = DroppedShow & { firstMissingAt: Date | null };

/**
 * Whether a run's drops are one notice. `others` is what the venue still
 * lists; with no count to compare against, only the flat number applies.
 */
export const isNotice = (dropped: number, others: number | null): boolean => {
  const share =
    others === null
      ? NOTICE_MIN_SHOWS
      : Math.ceil((dropped + others) * NOTICE_LISTING_SHARE);
  return dropped >= Math.max(NOTICE_FLOOR, Math.min(NOTICE_MIN_SHOWS, share));
};

/**
 * The keys among `keys` whose Look at each answer still stands. No answer is
 * older than the run it is about, so `since` (the oldest run) bounds the scan.
 */
const splitNoticeKeys = async (
  keys: string[],
  since: Date,
): Promise<Set<string>> => {
  const undone = alias(auditLog, 'undone');
  const rows = await db
    .select({ key: auditLog.targetId })
    .from(auditLog)
    .where(
      and(
        eq(auditLog.action, NEEDS_YOU_ANSWER_ACTION),
        inArray(auditLog.targetId, keys),
        gte(auditLog.createdAt, since),
        sql`${auditLog.metadata}->>'slug' = ${LOOK_AT_EACH_SLUG}`,
        notExists(
          db
            .select({ one: sql`1` })
            .from(undone)
            .where(
              and(
                eq(undone.action, NEEDS_YOU_UNDO_ACTION),
                eq(undone.targetId, auditLog.targetId),
                gte(undone.createdAt, since),
                sql`${undone.metadata}->>'answerAuditId' = ${auditLog.id}::text`,
              ),
            ),
        ),
      ),
    );
  return new Set(rows.flatMap((row) => (row.key === null ? [] : [row.key])));
};

/** Who is Watching each show: one read for every notice in the queue. */
const watchersByEvent = async (
  eventIds: string[],
): Promise<Map<string, string[]>> => {
  const rows = await db
    .select({ eventId: userEvents.eventId, userId: userEvents.userId })
    .from(userEvents)
    .where(
      and(
        inArray(userEvents.eventId, eventIds),
        eq(userEvents.status, 'watching'),
      ),
    );
  const people = new Map<string, string[]>();
  for (const row of rows)
    people.set(row.eventId, [...(people.get(row.eventId) ?? []), row.userId]);
  return people;
};

const venueStates = async (venueIds: string[]) => {
  const rows = await db
    .select({
      id: venues.id,
      active: venues.active,
      crawlPausedAt: venues.crawlPausedAt,
      crawlPauseReason: venues.crawlPauseReason,
      blockedAt: venues.blockedAt,
      consecutiveFailures: venues.consecutiveFailures,
      robotsTxtAllowed: venues.robotsTxtAllowed,
    })
    .from(venues)
    .where(inArray(venues.id, venueIds));
  return new Map(rows.map((row) => [row.id, row] as const));
};

const toShowItem = ({
  firstMissingAt: _run,
  ...item
}: DroppedItem): DroppedShow => item;

/**
 * The dropped shows as the queue lists them: one venue notice for each run that
 * dropped many, and a show card for every other show. `items` come soonest
 * first and each notice keeps that order.
 *
 * The bar is read against today's listings, so a run can cross it later. A
 * snooze holds through that: a snoozed notice stays one notice, and a show
 * snoozed on its own is never pulled into one.
 */
export const groupVenueNotices = async (
  items: DroppedItem[],
  crawledFine: ReadonlyMap<string, number>,
  now: Date,
): Promise<NeedsYouItem[]> => {
  if (items.length === 0) return [];
  const snoozes = await loadActiveSnoozes(now);
  const runs = new Map<
    string,
    { venueId: string; runAt: Date; shows: DroppedItem[] }
  >();
  for (const item of items) {
    if (item.venueId === null || item.firstMissingAt === null) continue;
    if (snoozes.keys.has(item.key)) continue;
    // Notices turned off for this venue: its shows still need an answer, so
    // they come as show cards. Turning one warning off must not hide another.
    if (snoozes.notUseful.has(notUsefulKey('venue-notice', item.venueId)))
      continue;
    const key = `venue-notice:${item.venueId}:${item.firstMissingAt.getTime()}`;
    const run = runs.get(key);
    if (run) run.shows.push(item);
    else
      runs.set(key, {
        venueId: item.venueId,
        runAt: item.firstMissingAt,
        shows: [item],
      });
  }
  const candidates = [...runs].filter(
    ([key, run]) =>
      snoozes.keys.has(key) ||
      isNotice(run.shows.length, crawledFine.get(run.venueId) ?? null),
  );
  if (candidates.length === 0) return items.map(toShowItem);

  const oldestRun = new Date(
    Math.min(...candidates.map(([, run]) => run.runAt.getTime())),
  );
  const [split, states, watchers] = await Promise.all([
    splitNoticeKeys(
      candidates.map(([key]) => key),
      oldestRun,
    ),
    venueStates([...new Set(candidates.map(([, run]) => run.venueId))]),
    watchersByEvent(
      candidates.flatMap(([, run]) => run.shows.map((show) => show.eventId)),
    ),
  ]);

  const grouped = new Set<string>();
  const notices = candidates.flatMap(([key, run]): NeedsYouItem[] => {
    const [first] = run.shows;
    const venue = states.get(run.venueId);
    if (split.has(key) || !first || !venue) return [];
    for (const show of run.shows) grouped.add(show.key);
    const others = crawledFine.get(run.venueId) ?? null;
    const seen = run.shows
      .flatMap((show) => (show.lastSeenAt === null ? [] : show.lastSeenAt))
      .sort();
    // Someone Watching two of the shows is one person.
    const people = new Set(
      run.shows.flatMap((show) => watchers.get(show.eventId) ?? []),
    );
    // Only where the re-crawl would be taken: `queueVenueCrawl` refuses these.
    const crawlable =
      venue.active &&
      venue.crawlPausedAt === null &&
      venue.robotsTxtAllowed !== false;
    return [
      {
        key,
        kind: 'venue-notice',
        title: `${run.shows.length} ${first.venueName ?? 'venue'} ${run.shows.length === 1 ? 'show' : 'shows'} dropped off in one run`,
        venueId: run.venueId,
        venueName: first.venueName,
        fanDate: first.fanDate,
        watchers: people.size,
        runAt: run.runAt.toISOString(),
        lastSeenAt: seen.at(-1) ?? null,
        otherShowsCrawledFine: others,
        shows: run.shows.flatMap((show) =>
          show.fanDate === null
            ? []
            : [
                {
                  eventId: show.eventId,
                  title: show.title,
                  date: show.fanDate,
                  watchers: show.watchers,
                },
              ],
        ),
        venueLive: venue.active,
        pausedAt: venue.crawlPausedAt?.toISOString() ?? null,
        pauseReason: venue.crawlPauseReason,
        blockedAt: venue.blockedAt?.toISOString() ?? null,
        consecutiveFailures: venue.consecutiveFailures,
        robotsTxtAllowed: venue.robotsTxtAllowed,
        evidence: [
          ...line('Shows dropped', run.shows.length),
          ...line('Shows still listed', others),
        ],
        answers: [
          answer(LOOK_AT_EACH_SLUG, 'Look at each', {
            undoable: true,
            suggested: true,
          }),
          ...(crawlable ? [answer('re_crawl_now', 'Re-crawl now')] : []),
        ],
      },
    ];
  });
  return [
    ...notices,
    ...items.filter((item) => !grouped.has(item.key)).map(toShowItem),
  ];
};
