/**
 * The same-origin path the browser SDK sends its Sentry events to. `withSentryConfig` (`next.config.ts`) rewrites it
 * to the handler at `app/sentry-tunnel/route.ts`, which forwards the event to Sentry's ingest, so a blocker that
 * drops requests to `sentry.io` (Brave's shields, an ad-block list) no longer drops our events too.
 *
 * A fixed string, not `tunnelRoute: true`: the proxy's `config.matcher` must be static, and it excludes this path so
 * an event never meets Clerk or the auth gate. Change it here, in that matcher, and in `KNOWN_TOP_LEVEL_SEGMENTS`
 * together; `proxy.test.ts` fails if they drift.
 */
export const SENTRY_TUNNEL_ROUTE = '/relay';
