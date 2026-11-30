'use server';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { auth } from '@clerk/nextjs/server';
import {
  verifyInviteCookie,
  INVITE_COOKIE_NAME,
  INVITE_COOKIE_PATH,
  RETURN_PATH_COOKIE_NAME,
} from '@/lib/invite-cookie';
import { DEFAULT_RETURN_PATH, sanitizeReturnPath } from '@/lib/auth/intent';
import { reportSignupServerTiming } from '@/lib/auth/signup-timing-server';
import { z } from 'zod';

/** The `?return=` param as the page passes it; anything else is no param. */
const returnParamSchema = z.string().nullable();

/**
 * Whether a sanitized destination already points at the tour. Compared as a
 * PATH: `/onboardingxyz` is a different route, and a bare `startsWith` would
 * treat it as one of ours.
 */
const isOnboardingPath = (destination: string): boolean => {
  const { pathname } = new URL(destination, 'https://placeholder.invalid');
  return pathname === '/onboarding' || pathname.startsWith('/onboarding/');
};

/**
 * Where every finished sign-up is handed off: it redeems the invite, spends
 * the return path, and sends the new account on into the tour. It always ends
 * in a `redirect()`.
 *
 * A Server Action, called by the `/auth/complete` page once it has loaded in a
 * browser, so the redeem rides a POST. It was a GET Route Handler, and a GET
 * must be safe: a prefetch of the URL in the visitor's own signed-in browser
 * (a Link prefetch, a speculation rule) would have spent their code (lane 9d
 * finding 7). A prefetch never runs the page's script. A bot fetching the URL
 * has no session, so it is sent to sign in and spends nothing, then as now.
 *
 * The hand-off cannot run in the page's Server Component instead: it clears
 * cookies, and Next only lets a Server Action or Route Handler modify them
 * (Sentry CONCERT-CRAWL-WEB-E: as a page, the first `cookies().delete` threw
 * after the invite had already been redeemed).
 *
 * `rawReturn` is the page's `?return=` param. Anyone can append one, and an
 * action's arguments are whatever the caller posts, so it is parsed here,
 * sanitised, and outranked by the signed cookie.
 */
export async function completeSignup(rawReturn: unknown): Promise<void> {
  const parsedReturn = returnParamSchema.safeParse(rawReturn);
  const returnParam = parsedReturn.success ? parsedReturn.data : null;
  // TEMPORARY (2026-11-28) timing, removed with the fix it measures. Sent only
  // from the hand-off's own end below; the early redirects are not a sign-up.
  const started = performance.now();
  const { userId, getToken } = await auth();
  const authMs = Math.round(performance.now() - started);
  let redeemMs: number | null = null;
  let redeemStatus: number | null = null;
  if (!userId) redirect('/sign-in');

  const secret = process.env.INVITE_COOKIE_SECRET;
  if (!secret) redirect(DEFAULT_RETURN_PATH);

  const cookieStore = await cookies();
  const cookieValue = cookieStore.get(INVITE_COOKIE_NAME)?.value;
  const verified = cookieValue ? verifyInviteCookie(cookieValue, secret) : null;

  // Cleared only after a definitive answer (redeemed, or already used), so a
  // failed call leaves the cookie for the next visit to retry.
  let clearInvite = false;
  if (verified) {
    const redeemStarted = performance.now();
    try {
      const token = await getToken();
      const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';
      const res = await fetch(`${apiUrl}/v1/auth/redeem-code`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ code: verified.code }),
      });
      redeemStatus = res.status;
      if (res.ok || res.status === 409) {
        clearInvite = true;
      } else {
        // Non-OK, non-409 (e.g. 400 bad JSON, 500 API error): the fetch
        // resolved so `catch` doesn't fire, but redemption still failed.
        // Logged so it's visible in the server logs / Sentry rather than a
        // silent gap, since #1113 routes every signup through here.
        console.warn('[auth/complete] redeem-code returned non-OK', {
          status: res.status,
        });
      }
    } catch (err) {
      // Network failure: leave the cookie so the next load can retry.
      console.warn('[auth/complete] redeem-code fetch failed', { err });
    }
    redeemMs = Math.round(performance.now() - redeemStarted);
  }

  // Where the visitor was headed before the funnel took over (#1226). The
  // cookie is signed, but it is still a redirect target, so it is re-sanitised
  // on read and not only on write. Cleared in the same pass: a return path is
  // spent once. /events stays the fallback, so a visitor with no pending
  // return path is unaffected.
  // Clearing keys off the cookie being PRESENT, not off its value being
  // truthy: `Cookie: invite_return_path=` is a cookie whose value is `''`,
  // which verifies to nothing and would otherwise survive every visit.
  const returnCookie = cookieStore.get(RETURN_PATH_COOKIE_NAME);
  const pendingReturn = returnCookie?.value
    ? verifyInviteCookie(returnCookie.value, secret)
    : null;

  // The launched funnel has no invite step, so nothing writes the cookie and
  // the destination rides a query param forwarded by /sign-up instead. The
  // cookie still wins where both exist: it is signed, and an invite link is a
  // stronger claim on where someone was headed than a param anyone can append.
  //
  // Every visitor reaching here has just CREATED an account (Clerk's sign-up
  // is the only thing that routes here), so this is the one place that can
  // send a new user into the tour without a "have they seen it" flag. The
  // destination rides along as `?return=`, and the tour's own finish CTA
  // spends it, so the walkthrough is a stop on the way rather than a detour
  // that loses where the visitor was headed.
  const destination = sanitizeReturnPath(pendingReturn?.code ?? returnParam);

  // A destination that IS the tour is passed through rather than wrapped. The
  // signed-out Watch and Follow buttons build their own
  // `/sign-up?redirect_url=/onboarding?intent=…&label=…`: the tour is where a
  // pending action is handed back, so it has always been their target, and
  // wrapping that in a second `?return=` would walk the visitor through all
  // eight steps twice before replaying the watch they clicked.
  const landing = isOnboardingPath(destination)
    ? destination
    : `/onboarding?${new URLSearchParams({ return: destination }).toString()}`;

  // Same path the code action set them on, or the browser keeps the original.
  if (clearInvite) {
    cookieStore.delete({ name: INVITE_COOKIE_NAME, path: INVITE_COOKIE_PATH });
  }
  if (returnCookie) {
    cookieStore.delete({
      name: RETURN_PATH_COOKIE_NAME,
      path: INVITE_COOKIE_PATH,
    });
  }
  reportSignupServerTiming({
    authMs,
    redeemMs,
    redeemStatus,
    totalMs: Math.round(performance.now() - started),
  });
  redirect(landing);
}
