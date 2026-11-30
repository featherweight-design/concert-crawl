'use client';

import { useEffect, useRef } from 'react';
import * as Sentry from '@sentry/nextjs';
import { AuthLoadingState } from '@/app/sign-in/AuthLoadingState';
import { completeSignup } from './actions';

/**
 * Runs the sign-up hand-off (`completeSignup`) once the page is live in a
 * browser. The redeem is a Server Action, so it rides a POST that only this
 * script sends: a prefetch of the URL in the visitor's own browser (a Link
 * prefetch, a speculation rule) loads the page and spends nothing. The action
 * ends in a redirect, which Next follows. Until then, and if the action
 * throws, the visitor sees the auth loading state. Its own timeout swaps in the
 * sign-in "unavailable" screen, worded for a blocked auth script rather than a
 * failed hand-off, whose reload runs the hand-off again. A second run (that
 * reload, or a second tab) is harmless: the redeem answers 409 and the
 * destination is the same.
 */
export const CompleteSignup = ({ returnTo }: { returnTo: string | null }) => {
  // React runs effects twice in development; the hand-off must go once.
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    completeSignup(returnTo).catch((err: unknown) => {
      Sentry.captureException(err, { tags: { flow: 'auth-complete' } });
    });
  }, [returnTo]);
  return <AuthLoadingState />;
};
