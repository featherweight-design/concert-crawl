import type { AdminEmailHealthState } from '@concert-crawl/types';

/** Newest sends the Health EMAIL tile reads (`03/g4-email-tile`). */
export const EMAIL_HEALTH_RECENT_LIMIT = 20;
/** Failing: this many of the newest sends, all failed. */
export const EMAIL_FAILING_STREAK = 3;
/** Bouncing: this share of the newest sends or more. */
export const EMAIL_BOUNCING_SHARE = 0.2;
/** Quiet: nothing sent in this long. Not a fault. */
export const EMAIL_QUIET_AFTER_MS = 48 * 3_600_000;

/**
 * A send row still waiting on Resend looks exactly like a failure (it is
 * written 'failed' first and flipped on success), so a 'failed' row younger
 * than this is held back from every delivery read.
 */
export const IN_FLIGHT_SEND_GRACE_MS = 2 * 60_000;

/**
 * The provider's HTTP code in a recorded failure reason ("Resend said 429
 * (rate_limit_exceeded)"), or null when the reason has none.
 */
export const failureHttpStatus = (reason: string | null): number | null => {
  const match = reason === null ? null : /\bsaid (\d{3})\b/.exec(reason);
  return match?.[1] === undefined ? null : Number(match[1]);
};

export interface EmailHealthRow {
  status: string;
  createdAt: Date;
}

export interface EmailHealth {
  state: AdminEmailHealthState;
  recentBounced: number;
  recentTotal: number;
}

/**
 * A send counts as bounced when the log says it did not go out for a reason
 * other than a plain failure: `suppressed` plus any status the log does not
 * know. Bounces are recorded nowhere (no provider webhook, and `email_send_log`
 * has no bounce status), so this is the closest signal on file. A real bounce
 * count needs a webhook and a column; until then the Bouncing state reads this
 * proxy (`03/g4-email-tile`, orchestrator ruling 2026-11-29).
 */
export const isBounced = (status: string): boolean =>
  status !== 'sent' && status !== 'failed';

/**
 * The EMAIL tile's state from the newest sends, newest first and already
 * with in-flight claims left out, plus the newest sent at any age. Failing beats
 * Quiet beats Bouncing beats Sending: three failures in a row are a fault
 * even when little else went out, and a quiet inbox has nothing to bounce.
 */
export const deriveEmailHealth = (
  recent: EmailHealthRow[],
  lastSentAt: Date | null,
  nowMs: number,
): EmailHealth => {
  const rows = recent.slice(0, EMAIL_HEALTH_RECENT_LIMIT);
  const recentBounced = rows.filter((row) => isBounced(row.status)).length;
  const recentTotal = rows.length;
  const failing =
    rows.length >= EMAIL_FAILING_STREAK &&
    rows.slice(0, EMAIL_FAILING_STREAK).every((row) => row.status === 'failed');
  // Read from the newest sent at any age, not from the 20 rows: a burst of
  // bounces must not push a send from hours ago out of view.
  const quiet =
    lastSentAt === null || nowMs - lastSentAt.getTime() > EMAIL_QUIET_AFTER_MS;
  const state: AdminEmailHealthState = failing
    ? 'failing'
    : quiet
      ? 'quiet'
      : recentBounced >= recentTotal * EMAIL_BOUNCING_SHARE
        ? 'bouncing'
        : 'sending';
  return { state, recentBounced, recentTotal };
};
