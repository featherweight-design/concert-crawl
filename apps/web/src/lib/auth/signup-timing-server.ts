import * as Sentry from '@sentry/nextjs';
import { after } from 'next/server';

import { adminEnvironment } from '@/lib/admin/environment';

// TEMPORARY instrumentation (2026-11-28), the server half of signup-timing.ts,
// kept apart so `next/server` never reaches a client bundle. Staging only.
/**
 * `/auth/complete`'s half: how long Clerk's `auth()` and the invite redeem
 * took on the server, so a slow hop can be told from a slow network or a cold
 * start. Sent after the response (`after`), so measuring adds no wait.
 */
export const reportSignupServerTiming = (split: {
  authMs: number;
  redeemMs: number | null;
  redeemStatus: number | null;
  totalMs: number;
}): void => {
  if (adminEnvironment() !== 'staging') return;
  // Never throws: a diagnostic must not break the redirect it measures.
  try {
    after(async () => {
      Sentry.captureMessage('signup-timing-server', {
        level: 'info',
        tags: { site: 'signup-timing' },
        extra: split,
      });
      await Sentry.flush(2000);
    });
  } catch {
    // No measurement, never a failed hand-off.
  }
};
