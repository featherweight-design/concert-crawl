'use client';

import { useCallback } from 'react';
import { useAuth } from '@clerk/nextjs';
import { apiClient } from '@/lib/api';
import {
  ONBOARDED_COOKIE,
  ONBOARDED_COOKIE_MAX_AGE,
} from '@/lib/auth/onboarding-required';

/**
 * `persist` false writes a session cookie (no Max-Age): it lets this browser
 * through until it closes and claims nothing beyond that. `persist` true
 * writes the long-lived cookie, which stands for a confirmed stamp.
 */
const setOnboardedCookie = (userId: string, persist: boolean): void => {
  const maxAge = persist ? `; Max-Age=${ONBOARDED_COOKIE_MAX_AGE}` : '';
  document.cookie = `${ONBOARDED_COOKIE}=${encodeURIComponent(userId)}; Path=/${maxAge}; SameSite=Lax${window.location.protocol === 'https:' ? '; Secure' : ''}`;
};

/**
 * Records that the tour is done (finished or skipped).
 *
 * 1. At once, it sets the `cc_onboarded` cookie for this browser session
 *    only, so leaving the tour never waits on the network: a slow or failed
 *    stamp, a middle-clicked Skip opening a new tab, or an unload before the
 *    answer all still let this visit through. Without it a stamp that kept
 *    failing would send every Finish or Skip back into the tour.
 * 2. It stamps `publicMetadata.onboardedAt` through `/v1/me/onboarded`. The
 *    stamp reaches the session token on its next refresh and covers the
 *    account's other devices. Skipped when the token already carries one (an
 *    older account closing the tour from the account menu).
 * 3. Only once the stamp is confirmed (the write answered OK, or the token
 *    already carries it) does the cookie become long-lived. A long-lived
 *    cookie written before the answer told the proxy the tour was recorded
 *    when the write could still fail, so a failed stamp left this device
 *    through for good and every other device sent back to the tour (lane 9d
 *    finding 2). A failed write is logged and the tour stays owed: the
 *    session cookie ends when the browser closes, and the next visit asks
 *    again.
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
      setOnboardedCookie(userId, true);
      return;
    }
    setOnboardedCookie(userId, false);
    try {
      const token = await getToken();
      if (!token) {
        console.error('[onboarding] no session token to record the tour with');
        return;
      }
      await apiClient.post('/v1/me/onboarded', token, {}, { keepalive: true });
      setOnboardedCookie(userId, true);
    } catch (err) {
      console.error('[onboarding] could not record the tour as done', err);
    }
  }, [userId, stamped, getToken]);
};
