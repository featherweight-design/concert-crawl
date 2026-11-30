'use client';

import { useEffect, useRef, useTransition } from 'react';
import * as Sentry from '@sentry/nextjs';
import { AuthLoadingState } from '@/app/sign-in/AuthLoadingState';
import { completeSignup } from './actions';

/**
 * Runs the sign-up hand-off (`completeSignup`) once the page is live in a
 * browser. The redeem is a Server Action, so it rides a POST that only this
 * script sends: a prefetch, an unfurl or a scanner that GETs the URL loads
 * the page and spends nothing. The action ends in a redirect, which Next
 * follows; until then the visitor sees the auth loading state, whose retry is
 * a full reload that runs the hand-off again.
 */
export const CompleteSignup = ({ returnTo }: { returnTo: string | null }) => {
  const [, startTransition] = useTransition();
  // React runs effects twice in development; the hand-off must go once.
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    startTransition(async () => {
      try {
        await completeSignup(returnTo);
      } catch (err) {
        Sentry.captureException(err, { tags: { flow: 'auth-complete' } });
      }
    });
  }, [returnTo]);
  return <AuthLoadingState />;
};
