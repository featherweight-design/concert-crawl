// Detects "the site won't let us read robots.txt, night after night".
//
// A robots.txt we can't read (429, 5xx, timeout) skips the crawl, which is
// right for one bad night. But a skip is not a failure: it adds no strike,
// sets no block and reads as "no verdict" everywhere a venue is judged. So a
// site that starts turning us away for good goes quiet. Marquis, Fillmore,
// Summit and The Junkyard answered 429 on 28 nights running from 2026-11-26,
// and nothing told the admin while their listings aged.
//
// This only tells the admin. It never pauses or blocks the venue, so the next
// crawl asks for robots.txt again and picks up by itself once the site answers.

import { and, asc, count, desc, eq, gt, ne, or, isNull } from 'drizzle-orm';
import { crawlRuns, db, notifications } from '@concert-crawl/db';
import { reportFailure } from '@concert-crawl/logger';
import { sendRobotsSkipEmail } from './email.js';

/** Same patience as the three-strikes rule for a failing crawl. */
export const ROBOTS_SKIP_ALERT_STREAK = 3;

/** While a venue stays shut out, say so again once per this many days. */
export const ROBOTS_SKIP_REPEAT_DAYS = 7;

const DAY_MS = 24 * 60 * 60 * 1000;

export interface RobotsSkipAlertInput {
  venueId: string;
  venueName: string;
  crawlRunId: string;
  /** What the run recorded, e.g. "robots.txt unreachable (HTTP 429); not crawled". */
  errorMessage: string | null;
  /** Override for tests; defaults to new Date(). */
  now?: Date;
}

export type RobotsSkipOutcome =
  | { fired: false; reason: 'short_streak' | 'already_alerted' | 'error' }
  | { fired: true; streak: number; since: Date };

/**
 * Call after a `robots_unreachable` run row is written. Counts the unbroken
 * run of such skips, and from the third one notifies the admin (inbox row,
 * email, Sentry), then once a week while it lasts.
 *
 * Failures are swallowed, as in the sibling alerts: the run is already
 * recorded, and an advisory alert must never fail a crawl.
 */
export async function checkRobotsSkipStreak(
  input: RobotsSkipAlertInput,
): Promise<RobotsSkipOutcome> {
  try {
    return await runCheck(input);
  } catch (err) {
    reportFailure({
      event: 'crawl.robots_skip_alert.error',
      severity: 'error',
      venueId: input.venueId,
      crawlRunId: input.crawlRunId,
      error: err instanceof Error ? err.message : String(err),
    });
    return { fired: false, reason: 'error' };
  }
}

async function runCheck(
  input: RobotsSkipAlertInput,
): Promise<RobotsSkipOutcome> {
  const now = input.now ?? new Date();

  // The venue's own runs: a test re-crawl is not a reading of its streak.
  const ownRuns = and(
    eq(crawlRuns.venueId, input.venueId),
    eq(crawlRuns.trial, false),
  );

  // Any other outcome ends the streak: we either read robots.txt that time or
  // never asked for it (paused).
  const [lastOther] = await db
    .select({ createdAt: crawlRuns.createdAt })
    .from(crawlRuns)
    .where(
      and(
        ownRuns,
        or(
          isNull(crawlRuns.reason),
          ne(crawlRuns.reason, 'robots_unreachable'),
        ),
      ),
    )
    .orderBy(desc(crawlRuns.createdAt))
    .limit(1);

  const inStreak = and(
    ownRuns,
    eq(crawlRuns.reason, 'robots_unreachable'),
    lastOther ? gt(crawlRuns.createdAt, lastOther.createdAt) : undefined,
  );
  const [[total], [first]] = await Promise.all([
    db.select({ streak: count() }).from(crawlRuns).where(inStreak),
    db
      .select({ id: crawlRuns.id, createdAt: crawlRuns.createdAt })
      .from(crawlRuns)
      .where(inStreak)
      .orderBy(asc(crawlRuns.createdAt), asc(crawlRuns.id))
      .limit(1),
  ]);

  const streak = total?.streak ?? 0;
  if (!first || streak < ROBOTS_SKIP_ALERT_STREAK) {
    return { fired: false, reason: 'short_streak' };
  }

  // The key names this streak and the week of it we are in, so the insert is
  // its own claim: one alert a week, a new streak always alerts afresh, and
  // overlapping crawls of one venue can't both send.
  const week = Math.floor(
    (now.getTime() - first.createdAt.getTime()) /
      (ROBOTS_SKIP_REPEAT_DAYS * DAY_MS),
  );
  const since = first.createdAt.toLocaleDateString('en-US', {
    timeZone: 'America/Denver',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
  const claimed = await db
    .insert(notifications)
    .values({
      type: 'admin_alert',
      category: 'crawl.robots_unreachable',
      title: `Not crawled since ${since}: ${input.venueName}`,
      body: `We could not read robots.txt for ${input.venueName} on the last ${streak} crawls, so it was not crawled. Last answer: ${input.errorMessage ?? 'none recorded'}`,
      metadata: JSON.stringify({
        venueId: input.venueId,
        crawlRunId: input.crawlRunId,
        streak,
      }),
      dedupeKey: `crawl.robots_unreachable:${first.id}:${week}`,
    })
    .onConflictDoNothing({ target: notifications.dedupeKey })
    .returning({ id: notifications.id });
  if (claimed.length === 0) return { fired: false, reason: 'already_alerted' };

  reportFailure({
    event: 'crawl.robots_unreachable_streak',
    severity: 'error',
    venueId: input.venueId,
    venueName: input.venueName,
    crawlRunId: input.crawlRunId,
    tags: { venueId: input.venueId, crawlRunId: input.crawlRunId },
    streak,
    lastAnswer: input.errorMessage,
  });

  // Awaited: the crawler exits as soon as main() resolves (#649).
  try {
    await sendRobotsSkipEmail({
      venueName: input.venueName,
      venueId: input.venueId,
      streak,
      since,
      lastAnswer: input.errorMessage,
    });
  } catch (err) {
    reportFailure({
      event: 'crawl.email_error',
      severity: 'error',
      venueId: input.venueId,
      error: String(err),
    });
  }

  return { fired: true, streak, since: first.createdAt };
}
