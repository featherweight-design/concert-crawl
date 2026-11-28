/**
 * Leaves the tour with a full page load, never a client-side navigation.
 *
 * Until the tour is marked done, the proxy answers a navigation to any app page
 * with a redirect back to /onboarding (`needsOnboarding` in `proxy.ts`). Next's
 * client router remembers that answer: it keys a route cache entry on the asked
 * URL with the redirected URL as its canonical one, and `router.refresh()` drops
 * segment data, not routes. So once a navigation to the destination has bounced
 * mid-tour, a later `router.push` or `<Link>` to it replays the bounce from
 * memory, sends no request, and lands back on the tour: Start browsing and Skip
 * "do nothing" (Hugh's staging walk, 2026-11-28; the request logs show the
 * press reaching the API's /v1/me/onboarded and never the web app).
 *
 * A full load always asks the server, which by then has the `cc_onboarded`
 * cookie. Leaving the tour happens once per account, so the reload costs
 * nothing anyone notices.
 */
export const leaveTour = (href: string): void => {
  window.location.assign(href);
};
