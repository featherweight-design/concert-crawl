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
 *
 * `sent` is the done-stamp from `useMarkOnboarded`: it settles once the stamp
 * request is on the wire. The unload waits for it, because a request not yet
 * issued when the page goes is lost, but never longer than `SEND_WAIT_MS`: a
 * slow token must not hold the person on the tour, and the cookie already lets
 * this device through.
 */
export const SEND_WAIT_MS = 1000;

export const leaveTour = async (
  href: string,
  sent: Promise<void> = Promise.resolve(),
): Promise<void> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    sent,
    new Promise<void>((resolve) => {
      timer = setTimeout(resolve, SEND_WAIT_MS);
    }),
  ]);
  clearTimeout(timer);
  window.location.assign(href);
};
