// Clerk's Frontend API, served from our own origin.
//
// Without it the browser talks to `clerk.<our domain>`, a CNAME to Clerk's servers. Brave Shields
// (and other blockers that uncloak CNAMEs) block that host, so Clerk's script never loads and
// sign-in hangs on the loading state. With the proxy the browser asks `<our origin>/__clerk/...`
// and the middleware forwards each request to Clerk server-side, so there is no third-party host
// left to block.
//
// One switch, `NEXT_PUBLIC_CLERK_PROXY_URL`, Clerk's own variable. Set it to the full URL
// `https://<origin>/__clerk` (absolute: a relative value makes the server-rendered script tag
// fall back to `clerk.<domain>`). Clerk's SDK reads it in the browser and on the server; here it
// also turns the middleware's forwarding on. Unset, everything behaves as before the proxy.
// The Clerk instance must also be told the proxy URL (Dashboard, Domains, Frontend API), or Clerk
// does not issue cookies and redirects for it: `docs/runbooks/production-launch.md` has the steps.

/** The path the middleware forwards to Clerk. Spelled out in `proxy.ts`'s matcher too. */
export const CLERK_PROXY_PATH = '/__clerk';

/** True for a path the proxy forwards: the prefix itself or anything under it. */
export function isClerkProxyPath(pathname: string): boolean {
  return (
    pathname === CLERK_PROXY_PATH || pathname.startsWith(`${CLERK_PROXY_PATH}/`)
  );
}

/**
 * The `clerkMiddleware` options for the proxy: forwarding on when the proxy URL is set, nothing
 * otherwise, so an unset variable leaves Clerk exactly as it was.
 *
 * Clerk's SDK reads the same variable and sends the browser wherever it points, whatever this
 * function returns. So a malformed value (relative, http, another path) cannot be switched off
 * here: forwarding stays on, which still serves any request that does reach `/__clerk`, and the
 * server log names the mistake, because sign-in is broken until the value is fixed or unset.
 */
export function clerkProxyOptions(proxyUrl: string | undefined) {
  if (!proxyUrl) return {};
  if (!isUsableProxyUrl(proxyUrl)) {
    console.error(
      `NEXT_PUBLIC_CLERK_PROXY_URL must be an absolute https URL ending in ${CLERK_PROXY_PATH}. Clerk loads from that value, so sign-in fails until it is fixed or unset.`,
    );
  }
  return { frontendApiProxy: { enabled: true, path: CLERK_PROXY_PATH } };
}

function isUsableProxyUrl(proxyUrl: string): boolean {
  let url: URL;
  try {
    url = new URL(proxyUrl);
  } catch {
    return false;
  }
  const isLocal = url.hostname === 'localhost';
  if (url.protocol !== 'https:' && !(isLocal && url.protocol === 'http:')) {
    return false;
  }
  return url.pathname.replace(/\/$/, '') === CLERK_PROXY_PATH;
}
