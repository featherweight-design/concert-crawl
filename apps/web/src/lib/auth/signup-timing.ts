import * as Sentry from '@sentry/nextjs';

import { adminEnvironment } from '@/lib/admin/environment';

/**
 * TEMPORARY instrumentation (2026-11-28), removed with the fix it measures.
 *
 * The sign-up success state lingers before the tour paints (Hugh's staging
 * walk). A local run puts the `/auth/complete` hop at about 55ms, so the time
 * is spent in Clerk's finalize, the inline invite redeem, or staging's
 * functions. This stamps each stage of one sign-up and sends the gaps to
 * Sentry once, when the tour mounts, so the next staging walk says which.
 * `/auth/complete` reports its own server-side split (`signup-timing-server`).
 *
 * Staging only: production and local runs stamp nothing and send nothing.
 * Wall-clock stamps (`Date.now`) because a hard navigation can sit between
 * the first stamp and the report; they live in sessionStorage for the same
 * reason.
 */

/**
 * `done`: the success state shows. `navigate`: Clerk's finalize hands over the
 * session and its navigate callback runs.
 */
export type SignupStage = 'done' | 'navigate';

const KEY = 'cc.signupTiming';

const enabled = (): boolean => adminEnvironment() === 'staging';

type Stamps = Partial<Record<SignupStage, number>>;

const read = (): Stamps | null => {
  try {
    const raw = window.sessionStorage.getItem(KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    const stamps: Stamps = {};
    for (const stage of ['done', 'navigate'] as const) {
      const value: unknown = Reflect.get(parsed, stage);
      if (typeof value === 'number') stamps[stage] = value;
    }
    return stamps;
  } catch {
    return null;
  }
};

/** Stamps one stage of a sign-up. `done` starts a fresh record. */
export const markSignupStage = (stage: SignupStage): void => {
  if (!enabled()) return;
  try {
    const stamps = stage === 'done' ? {} : (read() ?? {});
    stamps[stage] = Date.now();
    window.sessionStorage.setItem(KEY, JSON.stringify(stamps));
  } catch {
    // Storage blocked: no measurement, never a broken sign-up.
  }
};

const gap = (from: number | undefined, to: number | undefined) =>
  from !== undefined && to !== undefined ? to - from : null;

/** What the browser timed for the hop's own requests. */
const hopEntries = () =>
  performance
    .getEntries()
    .filter(
      (
        entry,
      ): entry is PerformanceResourceTiming | PerformanceNavigationTiming =>
        (entry.entryType === 'resource' || entry.entryType === 'navigation') &&
        /\/(auth\/complete|onboarding)/.test(new URL(entry.name).pathname),
    )
    .map((entry) => ({
      path: new URL(entry.name).pathname,
      type: entry.entryType,
      durationMs: Math.round(entry.duration),
    }));

/**
 * Sends the record, once, from the tour's first paint, and clears it. A
 * record with no `done` stamp is not a sign-up and is dropped.
 */
export const reportSignupTiming = (): void => {
  if (!enabled()) return;
  const stamps = read();
  try {
    window.sessionStorage.removeItem(KEY);
  } catch {
    // Nothing to clear.
  }
  if (!stamps?.done) return;
  const painted = Date.now();
  const extra = {
    doneToNavigateMs: gap(stamps.done, stamps.navigate),
    navigateToPaintMs: gap(stamps.navigate, painted),
    doneToPaintMs: gap(stamps.done, painted),
    hop: hopEntries(),
  };
  Sentry.captureMessage('signup-timing', {
    level: 'info',
    tags: { site: 'signup-timing' },
    extra,
  });
};
