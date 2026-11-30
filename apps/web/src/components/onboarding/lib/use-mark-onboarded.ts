'use client';

import { useCallback } from 'react';
import { useAuth } from '@clerk/nextjs';
import { apiClient } from '@/lib/api';
import {
  ONBOARDED_COOKIE,
  ONBOARDED_COOKIE_MAX_AGE,
} from '@/lib/auth/onboarding-required';

const setOnboardedCookie = (userId: string): void => {
  document.cookie = `${ONBOARDED_COOKIE}=${encodeURIComponent(userId)}; Path=/; Max-Age=${ONBOARDED_COOKIE_MAX_AGE}; SameSite=Lax${window.location.protocol === 'https:' ? '; Secure' : ''}`;
};

/**
 * Records that the tour is done (finished or skipped).
 *
 * 1. It stamps `publicMetadata.onboardedAt` through `/v1/me/onboarded`. The
 *    stamp reaches the session token on its next refresh and covers the
 *    account's other devices. Skipped when the token already carries one (an
 *    older account closing the tour from the account menu).
 * 2. Only once the stamp is confirmed (the write answered OK, or the token
 *    already carries it) does it set the `cc_onboarded` cookie to this user's
 *    id. The proxy honours the cookie at once, which bridges the time until the
 *    token refreshes. A cookie written before the answer told the proxy the
 *    tour was recorded when the write could still fail, so a failed stamp
 *    left this device through and every other device sent back to the tour.
 *    A failed write is logged and sets no cookie: the tour stays owed.
 *
 * It returns a promise that settles on the stamp's answer (or once it is
 * skipped, or could not be sent), and never rejects. Leaving the tour is a
 * full page load that waits on it, bounded (`leaveTour`). The request is
 * `keepalive`, so an unload that does not wait still lets the write land.
 */
export const useMarkOnboarded = (): (() => Promise<void>) => {
  const { userId, sessionClaims, getToken } = useAuth();
  const stamped = Boolean(sessionClaims?.metadata?.onboardedAt);
  return useCallback(async () => {
    if (!userId) return;
    if (stamped) {
      setOnboardedCookie(userId);
      return;
    }
    try {
      const token = await getToken();
      if (!token) {
        console.error('[onboarding] no session token to record the tour with');
        return;
      }
      await apiClient.post('/v1/me/onboarded', token, {}, { keepalive: true });
      setOnboardedCookie(userId);
    } catch (err) {
      console.error('[onboarding] could not record the tour as done', err);
    }
  }, [userId, stamped, getToken]);
};
