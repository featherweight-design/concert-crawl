import { createSentryTunnelRoute } from '@sentry/nextjs/tunnel';

// The Sentry tunnel's handler. `withSentryConfig` rewrites SENTRY_TUNNEL_ROUTE (`/relay`) here before any page
// matches; the SDK finds this file by its fixed path, so the folder name is the SDK's, not ours.
//
// It forwards only the event payload, never the visitor's cookies or headers, and only for the DSN the browser SDK
// reports to, so the route cannot be used to relay events into anyone else's Sentry project. The browser DSN is
// named rather than left to the server SDK's own, because the browser is the only caller.
const dsn = process.env['NEXT_PUBLIC_SENTRY_DSN'];

export const { POST } = createSentryTunnelRoute(
  dsn ? { allowedDsns: [dsn] } : {},
);
