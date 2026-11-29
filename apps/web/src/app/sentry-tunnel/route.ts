import { createSentryTunnelRoute } from '@sentry/nextjs/tunnel';

// The Sentry tunnel's handler. `withSentryConfig` rewrites SENTRY_TUNNEL_ROUTE (`/relay`) here before any page
// matches; the SDK finds this file by its fixed path, so the folder name is the SDK's, not ours.
//
// It forwards the event payload without the visitor's cookies or auth headers (the client IP, user agent and referrer
// still go, as they do on a direct send), and only for the DSN the browser SDK reports to, so the route cannot be used to relay events into anyone else's Sentry project. The browser DSN is
// named rather than left to the server SDK's own, because the browser is the only caller. With no browser DSN the
// browser sends nothing, so the route refuses everything rather than fall back to the server's DSN.
const dsn = process.env['NEXT_PUBLIC_SENTRY_DSN']?.trim();

export const POST = dsn
  ? createSentryTunnelRoute({ allowedDsns: [dsn] }).POST
  : (): Response => new Response(null, { status: 404 });
