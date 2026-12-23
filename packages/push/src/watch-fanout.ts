// #1064 watch-update fan-out. Given a state transition on an event (cancelled,
// postponed, sold-out), find every user watching that event, write a
// `notifications` bell row per watcher, and best-effort fire push via
// sendPushForNotification. Called from:
//   - apps/api/src/routes/event-reports.ts (user-confirm auto-promote)
//   - apps/api/src/routes/admin/events.ts (admin resolve → promoted)
//   - apps/api/src/routes/admin/events.ts (admin author sold-out)
//
// Bell rows are written for the notification bell (#737) — send-push then
// respects the user's per-category preferences before firing web push.
// Categories not push-eligible still get bell rows.

import { and, eq, inArray } from 'drizzle-orm';
// `import type` + `typeof X` in a type position is legal TS — the compiler
// resolves the reference at compile time only, no runtime emit. This
// pattern also keeps ESLint's `consistent-type-imports` happy (the imports
// are only used in type positions). Copilot round 4 flagged this as
// TS1361 but the concern is stale — modern TS lets type-only imports flow
// through `typeof` type queries without a value binding.
import type {
  events as EventsTable,
  notifications as NotificationsTable,
  userEvents as UserEventsTable,
  venues as VenuesTable,
  db,
} from '@concert-crawl/db';
import type { UserNotificationCategory } from './notification-categories.js';
import { sendPushForNotification, type SendPushInput } from './send-push.js';
import { watchNotificationCopy } from './definitions/copy.js';

// Inject the DB + schema references so the same helper is reusable from the
// API and from crawler-side callers without importing @concert-crawl/db
// twice (bundle-size + circular-dep guard).
export interface WatchFanoutDeps {
  db: typeof db;
  notifications: typeof NotificationsTable;
  userEvents: typeof UserEventsTable;
  events: typeof EventsTable;
  venues: typeof VenuesTable;
  /** Injectable for tests. Defaults to send-push. */
  sendPush?: (input: SendPushInput) => Promise<unknown>;
  /** Injectable for tests. Defaults to console.warn. */
  logWarn?: (message: string, meta?: unknown) => void;
}

export interface FanoutInput {
  eventId: string;
  category: UserNotificationCategory;
  /**
   * Identifies the ONE committed transition this fan-out announces (#1311).
   * Required, so a new caller cannot forget replay protection.
   *
   * Each watcher's row carries the dedupe key
   * `watch:{userId}:{eventId}:{category}:{transition}` under a unique index,
   * so the marker must be:
   *   - identical for every replay of one committed transition (a concurrent
   *     second confirm, a retried request), so the replay inserts nothing and
   *     pushes nothing; and
   *   - different for a later genuine transition, so a show that goes
   *     cancelled -> upcoming -> cancelled notifies watchers twice (product
   *     ruling 2026-10-28: dedupe suppresses replays, never new transitions).
   *
   * Use the id or committed timestamp of the row whose write IS the
   * transition: the promoted report's id, the merged-away source id, the
   * committed `updated_at` of the PATCHed event. Never `Date.now()` taken
   * outside the committing transaction: two replays would get two markers.
   */
  transition: string;
  /**
   * Optional per-category context. When `category === 'watch.pricedrop'`,
   * pass `pricedrop: { newPriceMin, oldPriceMin }` so the copy template
   * can carry the concrete numbers (see the handoff mock in
   * design/design_handoff_pwa_cluster/pwa-data.jsx). If omitted for a
   * price-drop, the copy falls back to a generic "just dropped" line.
   */
  pricedrop?: { newPriceMin: string; oldPriceMin: string };
  /**
   * Set when `category === 'watch.postponed'` and the show changed ROOM
   * rather than night. Carries the venue the watcher knew it under, which
   * the event context cannot supply: the fan-out fires on the target event,
   * whose venue is already the new one.
   */
  relocated?: {
    fromVenueName: string | null;
    /**
     * The new room as the committing transaction saw it. Without it the copy
     * reads the event's venue after the commit, which a second move landing
     * in between would already have changed.
     */
    toVenueName?: string;
  };
  /**
   * Limit the fan-out to these users. Without it the helper notifies every
   * watcher of `eventId`, which is wrong after a merge: the watch rows have
   * already moved onto the target, so the set also contains people who only
   * ever watched the target and for whom nothing changed. Pass the users
   * whose watch actually moved.
   *
   * An empty array means nobody, and is honoured as such.
   */
  restrictToUserIds?: readonly string[];
}

interface EventContext {
  title: string;
  artist: string;
  venueName: string;
  date: string;
}

const loadEventContext = async (
  deps: WatchFanoutDeps,
  eventId: string,
): Promise<EventContext | null> => {
  const [row] = await deps.db
    .select({
      title: deps.events.title,
      artist: deps.events.artist,
      venueName: deps.venues.name,
      venueActive: deps.venues.active,
      date: deps.events.date,
    })
    .from(deps.events)
    .leftJoin(deps.venues, eq(deps.events.venueId, deps.venues.id))
    .where(eq(deps.events.id, eventId))
    .limit(1);

  if (!row) return null;
  // An inactive venue's show 404s on its event page, so a watcher notification
  // about it would link to nothing. A missing venue row is not inactive.
  if (row.venueActive === false) return null;
  return {
    title: row.title,
    artist: row.artist,
    venueName: row.venueName ?? row.title,
    date: row.date,
  };
};

// Format YYYY-MM-DD into a short "Aug 14" — anchored at midday local so the
// UTC-midnight parse doesn't render the previous day in Mountain time. Same
// idiom used elsewhere in the codebase.
const shortDate = (raw: string): string => {
  const iso = raw.includes('T') ? raw : `${raw}T12:00:00`;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return raw;
  return parsed.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
  });
};

// Compose the notification title + body for a given category. Copy templates
// live in ./definitions/copy.ts (centralized per convention — see
// packages/crawler-core/src/lib/artist-fanout/definitions/copy.ts). Categories
// that don't fan out through this helper (contest.*, artist.new_show, crew.*)
// return empty strings so the caller can skip the write.
const composeMessage = (
  input: FanoutInput,
  ctx: EventContext,
): { title: string; body: string } => {
  const artistAtVenue = `${ctx.artist} at ${ctx.venueName}`;
  switch (input.category) {
    case 'watch.cancelled':
      return watchNotificationCopy.cancelled(artistAtVenue);
    case 'watch.postponed':
      return input.relocated
        ? watchNotificationCopy.relocated(
            ctx.artist,
            input.relocated.fromVenueName,
            input.relocated.toVenueName ?? ctx.venueName,
          )
        : watchNotificationCopy.postponed(artistAtVenue, shortDate(ctx.date));
    case 'watch.soldout':
      return watchNotificationCopy.soldout(artistAtVenue);
    case 'watch.backonsale':
      return watchNotificationCopy.backonsale(artistAtVenue);
    case 'watch.pricedrop':
      return watchNotificationCopy.pricedrop(artistAtVenue, input.pricedrop);
    case 'contest.resolved':
    case 'contest.needs_info':
    case 'artist.new_show':
    case 'artist.report_fixed':
    case 'crew.going':
    case 'crew.joined':
    case 'crew.left':
    case 'feedback.reply':
      // Not fanned out here — contest.* handled by contest-notifications;
      // artist.new_show handled by the crawler artist fan-out helper;
      // artist.report_fixed written by the admin artists route, bell-only;
      // crew.* handled by crew-notifications (#1226 PR-7), bell-only;
      // feedback.reply written by the admin feedback route, bell-only.
      return { title: '', body: '' };
    default: {
      // Exhaustiveness assertion — a new category added to the union forces
      // a compile error here.
      const exhaustive: never = input.category;
      return exhaustive;
    }
  }
};

/**
 * Fan out a state transition to every user watching the given event.
 * Returns delivery counts for observability. Never throws — best-effort per
 * the send-push contract.
 */
export async function fanoutWatchNotification(
  deps: WatchFanoutDeps,
  input: FanoutInput,
): Promise<{ watchersNotified: number; pushDelivered: number }> {
  const logWarn =
    deps.logWarn ??
    ((msg: string, meta?: unknown) => {
      console.warn(msg, meta);
    });
  const sendPush = deps.sendPush ?? sendPushForNotification;

  const context = await loadEventContext(deps, input.eventId).catch(
    (loadErr) => {
      logWarn('watch-fanout: failed to load event context', {
        eventId: input.eventId,
        err: loadErr,
      });
      return null;
    },
  );
  if (!context) return { watchersNotified: 0, pushDelivered: 0 };

  const message = composeMessage(input, context);
  if (!message.title) {
    // Category doesn't apply to fan-out (contest.* etc.). Nothing to write.
    return { watchersNotified: 0, pushDelivered: 0 };
  }

  // Only fan out to users who explicitly opted in with status='watching'.
  // user_events also carries 'going' (I bought a ticket) and 'interested'
  // (curious) — those cohorts get treated separately (order comms + a
  // future FYI channel). Watch-update notifications are the express
  // opt-in for "tell me if this show changes", same filter used by
  // apps/api/src/routes/watching.ts and search.ts.
  const restrict = input.restrictToUserIds;
  if (restrict && restrict.length === 0) {
    // Explicitly nobody. Short-circuit rather than letting an empty inArray
    // degenerate into "no filter" and notify the whole watcher set.
    return { watchersNotified: 0, pushDelivered: 0 };
  }

  const watchers = await deps.db
    .select({ userId: deps.userEvents.userId })
    .from(deps.userEvents)
    .where(
      and(
        eq(deps.userEvents.eventId, input.eventId),
        eq(deps.userEvents.status, 'watching'),
        ...(restrict ? [inArray(deps.userEvents.userId, [...restrict])] : []),
      ),
    )
    .catch((watchersErr): { userId: string }[] => {
      logWarn('watch-fanout: failed to read watchers', {
        eventId: input.eventId,
        err: watchersErr,
      });
      return [];
    });

  if (watchers.length === 0) return { watchersNotified: 0, pushDelivered: 0 };

  const actionUrl = `/events/${input.eventId}`;

  // Bell rows: write one `notifications` row per watcher. Uses the shared
  // `user_notification` type so the bell (#737) reads them alongside contest.*
  // rows. `metadata` carries the category so downstream can branch on it
  // without re-parsing the title.
  //
  // #1311: each row carries its dedupe key and the insert is ON CONFLICT DO
  // NOTHING against the unique index, RETURNING the users actually written.
  // The row is its own claim, so one statement claims and writes atomically
  // per watcher: a crash cannot leave a claim with no row or the reverse, and
  // a concurrent replay blocks on the first insert's keys and then skips
  // them. Push below fires only for the returned users.
  const rows = watchers.map((watcher) => ({
    dedupeKey: watchDedupeKey(watcher.userId, input),
    userId: watcher.userId,
    type: 'user_notification' as const,
    category: input.category,
    title: message.title,
    body: message.body,
    actionUrl,
    metadata: JSON.stringify({
      eventId: input.eventId,
      category: input.category,
    }),
  }));

  let claimed: { userId: string | null }[];
  try {
    claimed = await deps.db
      .insert(deps.notifications)
      .values(rows)
      .onConflictDoNothing({ target: deps.notifications.dedupeKey })
      .returning({ userId: deps.notifications.userId });
  } catch (insertErr) {
    logWarn('watch-fanout: notifications insert failed', {
      eventId: input.eventId,
      category: input.category,
      err: insertErr,
    });
    return { watchersNotified: 0, pushDelivered: 0 };
  }

  // Best-effort push per watcher. Failures are logged inside send-push and
  // don't roll back the bell rows above (the bell is the primary channel;
  // push is a side channel). Bounded concurrency: sendPushForNotification
  // itself Promise.all-s per-subscription, so a flat Promise.all across a
  // large watcher list would multiply outbound requests. Chunked send caps
  // the fan-out at PUSH_CONCURRENCY at a time — plenty fast for typical
  // watcher counts, safe against a viral show with hundreds of watchers.
  const recipients = claimed.flatMap((row) =>
    row.userId === null ? [] : [{ userId: row.userId }],
  );
  let delivered = 0;
  const sendOne = async (watcher: { userId: string }) => {
    try {
      const result = await sendPush({
        userId: watcher.userId,
        category: input.category,
        title: message.title,
        body: message.body,
        actionUrl,
        tag: `watch-${input.eventId}-${input.category}`,
      });
      if (
        typeof result === 'object' &&
        result !== null &&
        'delivered' in result &&
        typeof result.delivered === 'number'
      ) {
        delivered += result.delivered;
      }
    } catch (pushErr) {
      logWarn('watch-fanout: push send failed', {
        userId: watcher.userId,
        category: input.category,
        err: pushErr,
      });
    }
  };
  for (let idx = 0; idx < recipients.length; idx += PUSH_CONCURRENCY) {
    const chunk = recipients.slice(idx, idx + PUSH_CONCURRENCY);
    await Promise.all(chunk.map(sendOne));
  }

  return { watchersNotified: recipients.length, pushDelivered: delivered };
}

/**
 * The per-watcher dedupe key (#1311). Exported so tests and any future
 * reader of `notifications.dedupe_key` share one spelling.
 */
export const watchDedupeKey = (
  userId: string,
  input: Pick<FanoutInput, 'eventId' | 'category' | 'transition'>,
): string =>
  `watch:${userId}:${input.eventId}:${input.category}:${input.transition}`;

// Concurrency cap on per-watcher push sends. sendPushForNotification itself
// Promise.all-s per subscription, so 10 watchers × 3 subscriptions each with
// a flat fan-out would hit 30 outbound requests at once. A cap of 10 keeps
// worst-case in-flight at 10 × subscriptions-per-user — modest under any
// realistic watchlist and safe for the free-tier web-push queue.
const PUSH_CONCURRENCY = 10;

// Utility for callers that want a "cross" of admin actions where the resolved
// event_report status maps to a watch category. Keeps the mapping in one
// place — same table used at all three integration points.
export const WATCH_CATEGORY_FROM_REPORT_STATUS: Readonly<
  Record<'cancelled' | 'postponed' | 'sold-out', UserNotificationCategory>
> = {
  cancelled: 'watch.cancelled',
  postponed: 'watch.postponed',
  'sold-out': 'watch.soldout',
};
