// apps/api/src/jobs/spotify-weekly.ts
//
// The weekly Spotify job (#763 eng spec §8.1). Runs as a Vercel Cron Job
// (routes/internal-cron.ts, /spotify-weekly) on `30 15 * * 1`: Monday 15:30
// UTC (9:30 AM MDT / 8:30 AM MST). The CLI entry below runs it by hand with
// `node apps/api/dist/jobs/spotify-weekly.js` from the API build.
//
// The job does NOT import from Spotify. Spec §8.1 phase 1 ran a sync over
// every live connection, which re-added artists the user had unfollowed here
// as long as they were still followed on Spotify — an unfollow that silently
// undid itself within a week. Follows now arrive only where the user asked
// for them: connecting the account, and tapping Refresh in Settings.
//
// Two phases, each in its own try/catch so one failure never blocks the rest:
//
//   1. DIGEST — opt-in (migration 0124): every follower whose preferences
//               row has weekly_digest_enabled, whatever the follow's source.
//               There is no plan gate: following is free for every
//               signed-in user, so the entitlement check and the Clerk
//               metadata fetch that fed it are gone.
//               Matches = events in the next 7 Denver-local
//               days whose canonical_artist equals — or canonical_supporting
//               overlaps — the user's followed canonical names (§9.1).
//               Zero-match weeks send the LIGHT variant with up to 2 taste
//               picks; a week with no picks either sends nothing. Dedupe key
//               is `${userId}:${isoWeek}` so a cron retry can never
//               double-send.
//   2. OBSERVABILITY — one zero-dollar cost_tracking row (service='spotify',
//               metadata.job='spotify-weekly') plus a Pino summary line.
//
// SPOTIFY_SYNC_DRY_RUN=1 runs a log-only cycle: no emails — but eligibility +
// matching still evaluate, and the summary row is written with dryRun:true.
//
// Recipients come from user_artist_follows inner-joined to
// user_notification_preferences.weekly_digest_enabled (#1515: a connection
// join would drop every native follower while the run still reported success).
//
// Two holds stand in front of the digest, and neither touches anyone's opt-in:
// the `weekly-digest` release flag (off by default), and MAILING_ADDRESS. The
// digest is the one email that needs a postal address (CAN-SPAM), so with none
// set nothing sends, whatever the flag says.

import { pathToFileURL } from 'node:url';
import * as Sentry from '@sentry/hono/node';
import { and, eq, gte, inArray, lte, ne, sql } from 'drizzle-orm';
import {
  artists,
  costTracking,
  db,
  events,
  followCounts,
  userArtistFollows,
  userEvents,
  userNotificationPreferences,
  venues,
} from '@concert-crawl/db';
import { bucketForGenre, type GenreBucket } from '@concert-crawl/types';
import { appUrl, MAILING_ADDRESS } from '../emails/layout.js';
import type { DigestEmailShow } from '../emails/types.js';
import { MAX_FEATURED_SHOWS } from '../emails/templates/spotify-digest.js';
import { sendTransactionalEmail } from '../lib/email.js';
import { servableArtistPhotoUrl } from '../lib/artist-photo.js';
import { venueIsActive } from '../lib/venue-visibility.js';
import {
  billsAnyCanonicalName,
  displayHeadliner,
  portraitCanonicalName,
} from '../lib/event-billing.js';
import { isSoldOutForFansSql } from '../lib/sold-out.js';
import {
  formatShowDate,
  formatShowTime,
  formatWeekRange,
} from '../emails/templates/format.js';
import { buildUnsubscribeUrl } from '../lib/email-unsubscribe.js';
import { isFeatureEnabled, loadFeatureStage } from '../lib/feature-flags.js';
import { rolesOf } from '../routes/admin/lib/flag-audience.js';
import { apiLogger } from '../lib/logger.js';
import {
  loadPriceByTierByEventId,
  resolveDisplayPrice,
} from '../lib/price-aggregation/index.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const DIGEST_WINDOW_DAYS = 7;
const TASTE_PICK_COUNT = 2;
const DENVER_TZ = 'America/Denver';

const isDryRun = (): boolean => process.env['SPOTIFY_SYNC_DRY_RUN'] === '1';

// ---------------------------------------------------------------------------
// Date helpers — events.date is a Denver-local calendar date (YYYY-MM-DD), so
// the window is computed on the Denver calendar, not raw UTC.
// ---------------------------------------------------------------------------

// formatToParts (matching lib/time.ts todayInTimezone) rather than splitting
// a formatted string — parts are locale-stable, and missing parts fail fast
// instead of silently computing a wrong digest window.
const denverDayUtcMs = (at: Date): number => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: DENVER_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(at);
  const part = (type: string): string | undefined =>
    parts.find((entry) => entry.type === type)?.value;
  const year = Number(part('year'));
  const month = Number(part('month'));
  const day = Number(part('day'));
  if (
    !Number.isFinite(year) ||
    !Number.isFinite(month) ||
    !Number.isFinite(day)
  ) {
    throw new Error('Unable to derive Denver-local date for digest window');
  }
  return Date.UTC(year, month - 1, day);
};

const toDateString = (utcMs: number): string =>
  new Date(utcMs).toISOString().slice(0, 10);

// ISO-8601 week key (e.g. '2026-W30') of the Denver-local run date — the
// per-user dedupe suffix (§8.2), stable across a same-week cron retry.
const isoWeekKey = (dayUtcMs: number): string => {
  const date = new Date(dayUtcMs);
  const weekday = date.getUTCDay() === 0 ? 7 : date.getUTCDay();
  // Shift to the Thursday of this ISO week; its year owns the week.
  date.setUTCDate(date.getUTCDate() + 4 - weekday);
  const yearStart = Date.UTC(date.getUTCFullYear(), 0, 1);
  const week = Math.ceil(((date.getTime() - yearStart) / DAY_MS + 1) / 7);
  return `${date.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
};

const priceLabel = (min: string | null): string | null => {
  if (min === null) return null;
  const value = Number(min);
  if (!Number.isFinite(value) || value <= 0) return null;
  return Number.isInteger(value) ? `$${value}` : `$${value.toFixed(2)}`;
};

// ---------------------------------------------------------------------------
// Digest queries (§9.1)
// ---------------------------------------------------------------------------

interface MatchedEventRow {
  id: string;
  artist: string;
  date: string;
  ticketPriceMin: string | null;
  venueName: string;
  showTime: string | null;
  tourName: string | null;
  // An https events.imageUrl, else the artist's servable photo (what Browse
  // shows).
  imageUrl: string | null;
  genre: string[] | null;
  soldOut: boolean;
}

// A factory, not a constant: `displayHeadliner()` builds a drizzle `sql`
// template, and evaluating one at module scope throws under the partial
// `vi.mock('drizzle-orm')` several suites use, failing the file at collection.
const eventSelection = () => ({
  id: events.id,
  artist: displayHeadliner(),
  date: events.date,
  ticketPriceMin: events.ticketPriceMin,
  venueName: venues.name,
  showTime: events.showTime,
  tourName: events.tourName,
  imageUrl: sql<
    string | null
  >`coalesce(CASE WHEN ${events.imageUrl} ~* '^https://' THEN ${events.imageUrl} END, ${servableArtistPhotoUrl()})`,
  genre: events.genre,
  soldOut: isSoldOutForFansSql(),
});

const windowFilter = (windowStart: string, windowEnd: string) =>
  and(
    gte(events.date, windowStart),
    lte(events.date, windowEnd),
    eq(events.status, 'upcoming'),
    eq(events.hiddenFromConsumer, false),
    // The event page 404s a show at an inactive venue, so a digest row there
    // links to nothing. Both callers join venues.
    venueIsActive(),
  );

// Rewrites each row's price to the cheapest tier. events.ticketPriceMin holds
// whatever price was written last, which is not necessarily the floor, so a
// digest could quote a higher price than the event page (#1365).
const withDisplayPrices = async (
  rows: MatchedEventRow[],
): Promise<MatchedEventRow[]> => {
  const priceByTierByEventId = await loadPriceByTierByEventId(
    rows.map((row) => row.id),
  );
  return rows.map((row) => ({
    ...row,
    ticketPriceMin: resolveDisplayPrice(
      priceByTierByEventId.get(row.id) ?? [],
      row.ticketPriceMin,
    ),
  }));
};

// §9.1 match: the event bills one of the user's followed acts, per
// `billsAnyCanonicalName` (lib/event-billing.ts).
const matchedShows = async (
  canonicalNames: string[],
  windowStart: string,
  windowEnd: string,
): Promise<MatchedEventRow[]> => {
  if (canonicalNames.length === 0) return [];
  const rows = await db
    .select(eventSelection())
    .from(events)
    .innerJoin(venues, eq(events.venueId, venues.id))
    .leftJoin(artists, eq(portraitCanonicalName(), artists.canonicalName))
    .where(
      and(
        windowFilter(windowStart, windowEnd),
        billsAnyCanonicalName(canonicalNames),
      ),
    )
    .orderBy(events.date, displayHeadliner());
  return withDisplayPrices(rows);
};

// Zero-week fallback (design lock): the 2 soonest visible shows in the same
// window, so the light variant still earns its open.
const tastePicks = async (
  windowStart: string,
  windowEnd: string,
): Promise<MatchedEventRow[]> =>
  db
    .select(eventSelection())
    .from(events)
    .innerJoin(venues, eq(events.venueId, venues.id))
    .leftJoin(artists, eq(portraitCanonicalName(), artists.canonicalName))
    .where(windowFilter(windowStart, windowEnd))
    .orderBy(events.date, displayHeadliner())
    .limit(TASTE_PICK_COUNT)
    .then(withDisplayPrices);

// The picks are identical for every zero-match user in a run, so the query
// executes at most once per run instead of once per user.
const lazyTastePicks = (
  windowStart: string,
  windowEnd: string,
): (() => Promise<MatchedEventRow[]>) => {
  let cached: Promise<MatchedEventRow[]> | null = null;
  return () => {
    cached ??= tastePicks(windowStart, windowEnd);
    return cached;
  };
};

// One lookup for all of a user's listed shows (no per-row query): the ids
// the user is Watching.
const watchedEventIds = async (
  userId: string,
  eventIds: string[],
): Promise<Set<string>> => {
  if (eventIds.length === 0) return new Set();
  const rows = await db
    .select({ eventId: userEvents.eventId })
    .from(userEvents)
    .where(
      and(
        eq(userEvents.userId, userId),
        eq(userEvents.status, 'watching'),
        inArray(userEvents.eventId, eventIds),
      ),
    );
  return new Set(rows.map((row) => row.eventId));
};

// The row's colour is its lead genre's bucket, as the app's event rows draw
// it (the first stored genre that belongs to a bucket), not the first bucket
// in canonical order.
const leadBucket = (genres: readonly string[]): GenreBucket | null => {
  for (const genre of genres) {
    const bucket = bucketForGenre(genre);
    if (bucket !== null) return bucket;
  }
  return null;
};

// Email clients block mixed content and cannot resolve a relative path, so
// anything but an absolute https URL falls back to the genre tile.
// The SQL already skips a non-https event image so the artist photo can stand
// in; this guards the photo itself.
const httpsImageUrl = (url: string | null): string | null => {
  if (url === null) return null;
  try {
    return new URL(url.trim()).protocol === 'https:' ? url.trim() : null;
  } catch {
    return null;
  }
};

const toDigestShow = (
  row: MatchedEventRow,
  watched: ReadonlySet<string>,
): DigestEmailShow => ({
  artist: row.artist,
  tourName: row.tourName,
  venue: row.venueName,
  dateLabel: formatShowDate(row.date),
  timeLabel: formatShowTime(row.showTime),
  priceLabel: priceLabel(row.ticketPriceMin),
  url: `${appUrl()}/events/${row.id}`,
  imageUrl: httpsImageUrl(row.imageUrl),
  genreBucket: leadBucket(row.genre ?? []),
  watching: watched.has(row.id),
  soldOut: row.soldOut,
});

// ---------------------------------------------------------------------------
// Run summary (phase 3 observability payload)
// ---------------------------------------------------------------------------

type DigestHold = 'flag-off' | 'no-mailing-address';

interface WeeklySummary {
  job: 'spotify-weekly';
  dryRun: boolean;
  isoWeek: string;
  windowStart: string;
  windowEnd: string;
  /** Why no digest was prepared for anyone this run; null when it ran. */
  digestHeld: DigestHold | null;
  digestCandidates: number;
  digestPrepared: number;
  digestSent: number;
  digestZeroWeek: number;
  digestSkippedEmpty: number;
  digestFailures: number;
}

type DigestOutcome = 'sent' | 'skipped-empty';

const digestForUser = async (
  userId: string,
  summary: WeeklySummary,
  getTastePicks: () => Promise<MatchedEventRow[]>,
): Promise<DigestOutcome> => {
  // Every follow source counts; the digest is not a Spotify feature.
  const followRows = await db
    .selectDistinct({ canonicalName: userArtistFollows.canonicalName })
    .from(userArtistFollows)
    .where(
      and(
        eq(userArtistFollows.userId, userId),
        ne(userArtistFollows.canonicalName, ''),
        followCounts,
      ),
    );
  const canonicalNames = followRows.map((row) => row.canonicalName);

  const matched = await matchedShows(
    canonicalNames,
    summary.windowStart,
    summary.windowEnd,
  );
  const zero = matched.length === 0;
  const picks = zero ? await getTastePicks() : [];
  if (zero && picks.length === 0) {
    // Nothing to say at all — better no email than an empty one.
    return 'skipped-empty';
  }

  if (zero) summary.digestZeroWeek += 1;
  summary.digestPrepared += 1;

  const dedupeKey = `${userId}:${summary.isoWeek}`;
  if (summary.dryRun) {
    apiLogger.info(
      { userId, dedupeKey, matchedCount: matched.length, zeroWeek: zero },
      'spotify-weekly: dry run — digest prepared but not sent',
    );
    return 'sent';
  }

  const watched = await watchedEventIds(
    userId,
    // Only the rows the email draws can carry the Watching chip.
    [...matched.slice(0, MAX_FEATURED_SHOWS), ...picks].map((row) => row.id),
  );
  const unsubscribeUrl = buildUnsubscribeUrl(userId, 'digest');
  const sendOutcome = await sendTransactionalEmail({
    templateKey: 'spotify_digest',
    userId,
    dedupeKey,
    vars: {
      weekLabel: formatWeekRange(summary.windowStart, summary.windowEnd),
      shows: matched.map((row) => toDigestShow(row, watched)),
      tastePicks: picks.map((row) => toDigestShow(row, watched)),
      unsubscribeUrl: unsubscribeUrl ?? null,
    },
    // Unset secret: no signed URL, so no one-click header either; the footer
    // falls back to Settings.
    ...(unsubscribeUrl === undefined
      ? {}
      : { listUnsubscribeUrl: unsubscribeUrl }),
  });
  // Only a real Resend delivery counts toward digestSent — the pipeline can
  // no-op (dedupe on cron retry, kill switch, missing env) without throwing.
  // A 'failed' outcome is a real delivery failure and must show up in the
  // summary; deduped/suppressed no-ops are neither sent nor failed. A digest
  // stopped by the daily email cap went undelivered, so it counts as failed.
  if (sendOutcome === 'sent') summary.digestSent += 1;
  if (sendOutcome === 'failed' || sendOutcome === 'capped')
    summary.digestFailures += 1;
  return 'sent';
};

// ---------------------------------------------------------------------------
// Holds
// ---------------------------------------------------------------------------

const digestHold = async (): Promise<DigestHold | null> => {
  if ((await loadFeatureStage('weekly-digest')) === 'off') return 'flag-off';
  if (MAILING_ADDRESS === null) return 'no-mailing-address';
  return null;
};

// At Me or Beta the flag is on for some people only. The Beta rung goes by
// Clerk role; a role that could not be read counts as none, so a Clerk outage
// skips people instead of mailing someone outside the rung.
const flaggedRecipients = async (userIds: string[]): Promise<string[]> => {
  const stage = await loadFeatureStage('weekly-digest');
  if (stage === 'everyone') return userIds;
  const roles =
    stage === 'beta' ? await rolesOf(userIds) : new Map<string, string>();
  const allowed: string[] = [];
  for (const userId of userIds) {
    const viewer = { userId, role: roles.get(userId) ?? null };
    if (await isFeatureEnabled('weekly-digest', viewer)) allowed.push(userId);
  }
  return allowed;
};

const optedInFollowers = async (): Promise<string[]> => {
  const rows = await db
    .selectDistinct({ userId: userArtistFollows.userId })
    .from(userArtistFollows)
    // INNER, on purpose: the digest is opt-in (migration 0124). A follower
    // with no preferences row never turned it on, so they are not mailed;
    // neither is anyone with no follows.
    .innerJoin(
      userNotificationPreferences,
      eq(userNotificationPreferences.userId, userArtistFollows.userId),
    )
    .where(eq(userNotificationPreferences.weeklyDigestEnabled, true));
  return rows.map((row) => row.userId);
};

// ---------------------------------------------------------------------------
// Orchestrator
// ---------------------------------------------------------------------------

export const runSpotifyWeekly = async (
  now: Date = new Date(),
): Promise<void> => {
  const dayUtcMs = denverDayUtcMs(now);
  const summary: WeeklySummary = {
    job: 'spotify-weekly',
    dryRun: isDryRun(),
    isoWeek: isoWeekKey(dayUtcMs),
    windowStart: toDateString(dayUtcMs),
    windowEnd: toDateString(dayUtcMs + (DIGEST_WINDOW_DAYS - 1) * DAY_MS),
    digestHeld: null,
    digestCandidates: 0,
    digestPrepared: 0,
    digestSent: 0,
    digestZeroWeek: 0,
    digestSkippedEmpty: 0,
    digestFailures: 0,
  };
  apiLogger.info(
    { isoWeek: summary.isoWeek, dryRun: summary.dryRun },
    'spotify-weekly: starting run',
  );

  // Phase 1 — digests.
  try {
    summary.digestHeld = await digestHold();
    const recipients =
      summary.digestHeld === null
        ? await flaggedRecipients(await optedInFollowers())
        : [];
    summary.digestCandidates = recipients.length;
    const getTastePicks = lazyTastePicks(
      summary.windowStart,
      summary.windowEnd,
    );
    for (const userId of recipients) {
      try {
        const outcome = await digestForUser(userId, summary, getTastePicks);
        if (outcome === 'skipped-empty') summary.digestSkippedEmpty += 1;
      } catch (err) {
        summary.digestFailures += 1;
        apiLogger.error({ err, userId }, 'spotify-weekly: digest failed');
        Sentry.captureException(err, {
          tags: { job: 'spotify-weekly', phase: 'digest' },
          extra: { userId },
        });
      }
    }
  } catch (err) {
    apiLogger.error({ err }, 'spotify-weekly: digest phase failed');
    Sentry.captureException(err, {
      tags: { job: 'spotify-weekly', phase: 'digest' },
    });
  }

  // Phase 2 — observability. Best-effort: bookkeeping never fails the run.
  try {
    await db.insert(costTracking).values({
      service: 'spotify',
      costUsd: '0',
      metadata: JSON.stringify(summary),
    });
  } catch (err) {
    apiLogger.error({ err }, 'spotify-weekly: cost_tracking insert failed');
  }
  apiLogger.info({ summary }, 'spotify-weekly: run complete');
};

// CLI entry guard. Runs only when executed
// directly, so tests import runSpotifyWeekly without auto-running. Exits
// non-zero only on a catastrophic failure (the orchestrator itself throwing —
// per-user failures are swallowed and logged inside).
const invokedUrl = process.argv[1]
  ? pathToFileURL(process.argv[1]).href
  : undefined;
if (invokedUrl && import.meta.url === invokedUrl) {
  runSpotifyWeekly()
    .then(() => {
      apiLogger.info('spotify-weekly: done');
      process.exit(0);
    })
    .catch((err) => {
      apiLogger.error({ err }, 'spotify-weekly: catastrophic failure');
      process.exit(1);
    });
}
