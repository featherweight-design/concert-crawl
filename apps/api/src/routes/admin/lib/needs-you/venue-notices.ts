// One crawl run that drops many of a venue's shows makes one venue notice, not
// one card per show (addendum 3, `06-venue-notice`). Every show the crawler
// drops in a run shares that run's start as its `first_missing_at`, so the
// venue and that instant name the run.

import { and, countDistinct, eq, inArray, notExists, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import {
  adminQueueSnoozes,
  auditLog,
  db,
  userEvents,
  venues,
} from '@concert-crawl/db';
import type { NeedsYouItem } from '@concert-crawl/types';
import { answer, line } from './item-parts.js';
import {
  LOOK_AT_EACH_SLUG,
  NEEDS_YOU_ANSWER_ACTION,
  NEEDS_YOU_UNDO_ACTION,
} from './keys.js';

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

/** The keys among `keys` whose Look at each answer still stands. */
const splitNoticeKeys = async (keys: string[]): Promise<Set<string>> => {
  const undone = alias(auditLog, 'undone');
  const rows = await db
    .select({ key: auditLog.targetId })
    .from(auditLog)
    .where(
      and(
        eq(auditLog.action, NEEDS_YOU_ANSWER_ACTION),
        inArray(auditLog.targetId, keys),
        sql`${auditLog.metadata}->>'slug' = ${LOOK_AT_EACH_SLUG}`,
        notExists(
          db
            .select({ one: sql`1` })
            .from(undone)
            .where(
              and(
                eq(undone.action, NEEDS_YOU_UNDO_ACTION),
                eq(undone.targetId, auditLog.targetId),
                sql`${undone.metadata}->>'answerAuditId' = ${auditLog.id}::text`,
              ),
            ),
        ),
      ),
    );
  return new Set(rows.flatMap((row) => (row.key === null ? [] : [row.key])));
};

/**
 * Venues whose notices were turned off as Not useful. Their shows still need an
 * answer, so they come as show cards: turning off one kind of warning must not
 * hide another.
 */
const venuesWithNoticesOff = async (
  venueIds: string[],
): Promise<Set<string>> => {
  const rows = await db
    .select({ venueId: adminQueueSnoozes.venueId })
    .from(adminQueueSnoozes)
    .where(
      and(
        eq(adminQueueSnoozes.kind, 'venue-notice'),
        eq(adminQueueSnoozes.notUseful, true),
        inArray(adminQueueSnoozes.venueId, venueIds),
      ),
    );
  return new Set(
    rows.flatMap((row) => (row.venueId === null ? [] : [row.venueId])),
  );
};

/** People Watching at least one of the shows, each counted once. */
const peopleWatching = async (eventIds: string[]): Promise<number> => {
  const [row] = await db
    .select({ total: countDistinct(userEvents.userId) })
    .from(userEvents)
    .where(
      and(
        inArray(userEvents.eventId, eventIds),
        eq(userEvents.status, 'watching'),
      ),
    );
  return row?.total ?? 0;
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
 */
export const groupVenueNotices = async (
  items: DroppedItem[],
  crawledFine: ReadonlyMap<string, number>,
): Promise<NeedsYouItem[]> => {
  const runs = new Map<
    string,
    { venueId: string; runAt: Date; shows: DroppedItem[] }
  >();
  for (const item of items) {
    if (item.venueId === null || item.firstMissingAt === null) continue;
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
  const candidates = [...runs].filter(([, run]) =>
    isNotice(run.shows.length, crawledFine.get(run.venueId) ?? null),
  );
  if (candidates.length === 0) return items.map(toShowItem);

  const venueIds = [...new Set(candidates.map(([, run]) => run.venueId))];
  const [split, off, states] = await Promise.all([
    splitNoticeKeys(candidates.map(([key]) => key)),
    venuesWithNoticesOff(venueIds),
    venueStates(venueIds),
  ]);

  const grouped = new Set<string>();
  const notices = await Promise.all(
    candidates
      .filter(([key, run]) => !split.has(key) && !off.has(run.venueId))
      .map(async ([key, run]): Promise<NeedsYouItem[]> => {
        const [first] = run.shows;
        const venue = states.get(run.venueId);
        if (!first || !venue) return [];
        for (const show of run.shows) grouped.add(show.key);
        const others = crawledFine.get(run.venueId) ?? null;
        const seen = run.shows
          .flatMap((show) => (show.lastSeenAt === null ? [] : show.lastSeenAt))
          .sort();
        return [
          {
            key,
            kind: 'venue-notice',
            title: `${run.shows.length} ${first.venueName ?? 'venue'} shows dropped off in one run`,
            venueId: run.venueId,
            venueName: first.venueName,
            fanDate: first.fanDate,
            watchers: await peopleWatching(
              run.shows.map((show) => show.eventId),
            ),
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
              // A paused venue's re-crawl could only be refused.
              ...(venue.crawlPausedAt === null
                ? [answer('re_crawl_now', 'Re-crawl now')]
                : []),
            ],
          },
        ];
      }),
  );
  return [
    ...notices.flat(),
    ...items.filter((item) => !grouped.has(item.key)).map(toShowItem),
  ];
};
