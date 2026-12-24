import { clerkMiddleware, createRouteMatcher } from '@clerk/nextjs/server';
import {
  NextResponse,
  type NextFetchEvent,
  type NextRequest,
} from 'next/server';
import { isPublicBrowseEnabled } from '@/lib/launch-mode';
import { countPosterScan } from '@/lib/poster/count-scan';
import { clerkProxyOptions } from '@/lib/clerk-proxy';
import {
  DEFAULT_RETURN_PATH,
  isSafeReturnPath,
  sanitizeReturnPath,
} from '@/lib/auth/intent';
import {
  needsOnboarding,
  ONBOARDED_COOKIE,
  ONBOARDING_PATH,
} from '@/lib/auth/onboarding-required';

/**
 * Routes any visitor may reach, signed in or out, in either launch mode.
 *
 * ⚠️ Adding a pattern here removes ALL auth from every path underneath it.
 * `/me` and `/admin` must never be reachable from this list, directly or as a
 * prefix. Every addition needs a negative case in proxy.test.ts proving
 * the private neighbours still redirect. See #794.
 */
const isAlwaysPublic = createRouteMatcher([
  '/',
  '/auth/code(.*)',
  '/sign-in(.*)',
  '/api/webhooks(.*)',
  // PWA install icons are fetched by the OS/browser without a session; gating
  // them redirects the fetch to the HTML landing page and the icon renders
  // blank. Scoped to /icon* so future /api/pwa handlers aren't public by default.
  '/api/pwa/icon(.*)',
  // iOS fetches the launch stills (`<link rel="apple-touch-startup-image">`)
  // with no session, so they need the same exemption as the icons.
  '/api/pwa/startup/(.*)',
  // The site social card. Its only consumer is an unfurl crawler following a
  // bare `concertcrawl.app` link, which carries no session — gating it renders
  // the card as a redirect to /sign-in, i.e. no card at all. It draws the
  // wordmark and the landing page's own subheading and reads nothing
  // user-specific. Exact path, not a prefix: nothing else under /api/og.
  '/api/og',
  // The invite link's card, fetched by the same kind of crawler for a pasted
  // `/i/<code>` link. It names nobody and reads nothing user-specific.
  '/api/og/invite',
  // The crawler cron POSTs here machine-to-machine with an `x-revalidate-token`
  // header and no Clerk session, so gating it 307'd every call to /sign-in and
  // #1442's proactive revalidation never once fired in prod. The route
  // authenticates itself against REVALIDATE_SECRET and fails closed with 401
  // when that is unset — Clerk was simply the wrong gate for a non-browser
  // caller. Exact path, not a prefix.
  '/api/revalidate',
  // The keep-warm ping: a Vercel cron GETs it every 5 minutes with no session.
  // It answers "ok" and touches neither the DB nor Clerk's API (the Neon
  // compute must stay free to suspend). Exact path, not a prefix.
  '/api/warm',
  // The error page's Tell us send. Behind `auth.protect`, a lost session 307s
  // this POST to /sign-in, the browser's fetch follows it to a 200 HTML page,
  // and the report reads as sent. The route checks the session itself and
  // answers 401 JSON, which switches the page to its signed-out layout. Exact
  // path, not a prefix.
  '/api/error-report',
  '/legal(.*)',
  // Every crawl request we send advertises `+https://concertcrawl.app/bot`, so
  // this page has to resolve for a venue's sysadmin who has no account and never
  // will. Gating it behind the beta would make our own user agent point at a
  // sign-in wall. Static, no user data, deliberately indexable. See #1228.
  // Both spellings are listed because middleware matches the path as requested:
  // a trailing-slash request would otherwise miss the exact match and redirect
  // to sign-in before Next ever normalized it away. Deliberately not `/bot(.*)`,
  // which would make every future `/bot`-prefixed route public by default.
  '/bot',
  '/bot/',
  // A page that always throws, for the root error page's probe; production
  // answers 404 (lib/definitions/probe-throw.ts). Public so the probe works
  // signed out. It reads nothing. Exact path and its trailing-slash spelling.
  '/probe-throw',
  '/probe-throw/',
  // Next generates these from app/robots.ts and app/sitemap.ts, and they are
  // ordinary routes as far as middleware is concerned — the `config.matcher`
  // extension allowlist below covers neither `.txt` nor `.xml`, so both were
  // 307'd to /sign-in the moment they shipped and #1228's discoverability work
  // was inert in prod. A crawler does not carry a session by definition, which
  // makes Clerk the wrong gate here for the same reason it was wrong for
  // `/api/revalidate`. Exact paths: nothing else under the app root should
  // inherit this.
  '/robots.txt',
  '/sitemap.xml',
  // "About" is reachable from the signed-out account menu and renders static
  // feature cards with no user data; gating it sent that menu row to sign-up.
  // The old /whats-new and /changelog paths are next.config redirects, which
  // run before this middleware.
  '/about',
  // Serwist precaches the offline fallback with a plain navigation fetch that
  // carries no session. Gating it redirects that fetch, so the fallback never
  // lands in the cache and an offline navigation dies with ERR_FAILED instead
  // of rendering the offline page. Static copy, no data fetch, no user
  // context. Exact path, not a prefix — `/~offline(.*)` would make any future
  // `~offline`-prefixed route public by default.
  '/~offline',
]);

/**
 * The tour is post-auth in BOTH launch modes, which is why `/onboarding` is in
 * neither public list. Its artist step reads suggestions as the signed-in
 * reader and commits follows for them, so a signed-out walk can only ever end
 * in the error panel. A signed-out visitor is sent to sign-in and returned
 * here, rather than being shown seven steps that cannot finish.
 */

/**
 * The #794 browse-only shape — public once, and only once, the launch flag is
 * on. Payload gating for these lives in the page components and in apps/api,
 * not here. `/watching` is public as a route and gated as a payload, so its
 * bottom-nav tab is never dead.
 *
 * Until launch these fall through to the same treatment they had before #794:
 * signed-out visitors are sent to sign-in, and the front door is the invite
 * code. Nothing about the vertical is deleted — it is just unreachable.
 */
const isPublicOnceLaunched = createRouteMatcher([
  '/events(.*)',
  '/venues(.*)',
  // Artist pages (#1115) sit exactly where venue pages do: browsable once the
  // product is public, invite-gated until then. Deliberately NOT in
  // `isAlwaysPublic` — putting a browse vertical there is what made a private
  // beta publicly readable in #794.
  '/artists(.*)',
  '/search(.*)',
  '/watching(.*)',
  // `/sign-up` belongs here for the same reason as the rest: once the product
  // is public, an invite code is no longer the price of an account. #794 left
  // it unconditionally invite-gated, which meant the public landing page's
  // "Sign up" button — and PR-F's signed-out watch → sign-up hand-off — both
  // bounced the visitor to /auth/code. Opening it is what makes the launched
  // shape actually complete.
  '/sign-up(.*)',
  // #72 share loop. `/e/:id` is the read-only public mirror of an event page
  // and `/share/:id/...` renders its poster PNG — both are the landing surface
  // for a link pasted into iMessage or Slack, so they have to resolve without a
  // session once the product is public. They sit HERE and not in
  // `isAlwaysPublic` for the same reason `/artists` does: a share link that
  // leaks event data out of a private beta is the #794 incident again. Before
  // launch a shared link behaves like every other browse URL — sign-in, then
  // straight back to the event.
  '/e/(.*)',
  '/share/(.*)',
]);

/** Where a signed-out visitor is returned to when the attempted path is unsafe. */
const SAFE_RETURN_FALLBACK = DEFAULT_RETURN_PATH;

/**
 * Reduces an attempted path to something that can only ever resolve back to
 * this origin, for use as Clerk's `redirect_url`. The query rides along and is
 * validated with the path rather than appended behind its back — the whole
 * string is what reaches the `Location` header.
 */
const toSafeReturnPath = (pathname: string, search: string): string => {
  const attempted = pathname + search;
  return isSafeReturnPath(attempted) ? attempted : SAFE_RETURN_FALLBACK;
};

/**
 * Sign-up requires an invite code before launch. After launch it is public —
 * see the `/sign-up` note in isPublicOnceLaunched, which is checked first.
 */
const isInviteGated = createRouteMatcher(['/sign-up(.*)']);

/**
 * Signed-in users get bounced off these back to /events.
 *
 * `/onboarding` is deliberately NOT here, in either launch mode. The tour now
 * runs AFTER sign-up — `/auth/complete` sends every new account into it — so
 * bouncing a signed-in visitor would bounce the very people the funnel just
 * sent, and would make the account menu's own tour row dead.
 */
const isPreAuth = createRouteMatcher(['/auth/code(.*)', '/sign-up(.*)']);

/**
 * Where a signed-in account that still owes the tour may go without being
 * sent to it: the tour itself, the auth funnel that leads there, the app's
 * own API routes (a fetch must never be answered with a page), the admin
 * console (staff work there, and an admin account owing the tour is never a
 * reason to lock it out: lane 9d finding 3), and every always-public page
 * (legal, /bot, the offline fallback and the rest).
 */
const isOnboardingRoute = createRouteMatcher([
  // The tour and its sub-paths only: `/onboardingxyz` is a different route.
  ONBOARDING_PATH,
  `${ONBOARDING_PATH}/(.*)`,
  '/auth/(.*)',
  '/sign-in(.*)',
  '/sign-up(.*)',
  '/api/(.*)',
  '/admin',
  '/admin/(.*)',
]);
export const isOnboardingExempt = (req: NextRequest): boolean =>
  isOnboardingRoute(req) || isAlwaysPublic(req);

/**
 * Every first URL segment this app actually serves, including the metadata
 * routes Next generates from `app/*.ts` and the one `public/` directory.
 *
 * Anything else is handed straight back to Next, which 404s it. Without this,
 * an unknown path fell through to `auth.protect` and 307'd to `/sign-in`, so a
 * scanner sweeping 200 WordPress paths also bought 200 sign-in renders from
 * the redirects it followed. The middleware invocation itself is unavoidable —
 * `config.matcher` decides that, and this gate runs inside it.
 *
 * A few entries (`icon.svg`, `manifest.webmanifest`, `sw.js`) are already
 * excluded by `config.matcher` and so are unreachable here. They stay listed so
 * the set describes the URL surface rather than whatever the matcher currently
 * lets through. `fonts` is NOT one of them: `public/fonts/share/LICENSE.txt`
 * has an extension the matcher does not exclude.
 *
 * ⚠️ A new top-level route MUST be added here or it 404s for everyone.
 * proxy.test.ts walks `app/` and `public/` and fails when this drifts.
 */
export const KNOWN_TOP_LEVEL_SEGMENTS = new Set([
  '~offline',
  'about',
  'admin',
  'api',
  'apple-icon',
  'artists',
  'auth',
  'bot',
  // public/brand/: other companies' official logo files (the Spotify photo credit).
  'brand',
  'crew',
  'crews',
  'e',
  // public/email/: images hosted for email clients (the CCMark tile in the shell).
  'email',
  'events',
  'following',
  'fonts',
  'history',
  'icon.svg',
  'legal',
  'manifest.webmanifest',
  'me',
  'onboarding',
  'passport',
  'probe-throw',
  // The Sentry tunnel (SENTRY_TUNNEL_ROUTE). `config.matcher` excludes it, so this entry is unreachable, like `sw.js`.
  'relay',
  'robots.txt',
  'search',
  // The tunnel's handler (app/sentry-tunnel). Events reach it by the `relay` rewrite, which the proxy never sees;
  // a direct request comes through here like any other route.
  'sentry-tunnel',
  'share',
  'sign-in',
  'sign-up',
  'sitemap.xml',
  'sw.js',
  'venues',
  'watching',
]);

const isKnownRoute = (pathname: string): boolean => {
  if (pathname === '/') return true;
  return KNOWN_TOP_LEVEL_SEGMENTS.has(pathname.split('/')[1] ?? '');
};

/**
 * Only the slice of Clerk's auth helper this middleware actually touches.
 * Clerk's richer object is assignable to it, and tests can pass a small stub.
 */
interface MiddlewareAuth {
  (): Promise<{ userId: string | null; sessionClaims?: unknown }>;
  protect(options: { unauthenticatedUrl: string }): Promise<unknown>;
}

/** Longer than any invite code, so a pasted essay isn't echoed into the URL. */
const SHORT_LINK_CODE_MAX = 32;

/** The code in `/i/<CODE>`: '' for the typed `/i`, null on any other path. */
const inviteShortLinkCode = (req: NextRequest): string | null => {
  const match = /^\/i(?:\/([^/]*))?\/?$/i.exec(req.nextUrl.pathname);
  if (match === null) return null;
  try {
    return decodeURIComponent(match[1] ?? '').slice(0, SHORT_LINK_CODE_MAX);
  } catch {
    // A malformed escape carries no code.
    return '';
  }
};

/**
 * A poster's QR opens `/I/<CODE>` (uppercase, so the QR can use alphanumeric
 * mode) and people type `concertcrawl.app/i`. Both go to the invite screen with
 * the segment passed along as `?code=`; that screen formats and validates it
 * (`formatInviteCodeInput`) and still waits for its button, so a GET here never
 * redeems anything. `/I` and `/i` differ only in case and no app route serves
 * either, so the path is reserved for this link (proxy.test.ts checks `app/`
 * has no `i` route). Runs before Clerk, so a scan never waits on a handshake.
 */
export const inviteShortLinkRedirect = (
  req: NextRequest,
): NextResponse | undefined => {
  const code = inviteShortLinkCode(req);
  if (code === null) return;
  // Open to everyone, a scan has nothing to redeem: it lands on the shows.
  if (isPublicBrowseEnabled()) {
    return NextResponse.redirect(new URL('/events', req.url), 302);
  }
  const target = new URL('/auth/code', req.url);
  if (code !== '') target.searchParams.set('code', code);
  return NextResponse.redirect(target, 302);
};

/**
 * Exported for proxy.test.ts, which needs a callable signature — the
 * default export's opaque type forced a cast at every one of its call sites.
 */
export const middlewareHandler = async (
  auth: MiddlewareAuth,
  req: NextRequest,
): Promise<NextResponse | undefined> => {
  // Before any auth decision: a path we don't serve gets no `auth.protect`, no
  // 307 and no sign-in render, just Next's 404. `clerkMiddleware` has already
  // run `authenticateRequest` by the time this handler is called, so this does
  // not skip Clerk entirely — only the redirect and the page render behind it.
  if (!isKnownRoute(req.nextUrl.pathname)) return;

  const { userId, sessionClaims } = await auth();
  const launched = isPublicBrowseEnabled();

  // Authenticated users skip directly to the app; no reason to see pre-auth pages
  // or the marketing landing. Redirecting from `/` here (rather than in the page
  // server component) keeps the landing route eligible for ISR — calling auth()
  // inside the page would force dynamic rendering. See #842.
  if (userId) {
    if (isPreAuth(req) || req.nextUrl.pathname === '/') {
      return NextResponse.redirect(new URL('/events', req.url));
    }
    // A new account goes through the tour before the app opens, wherever it
    // lands: /auth/complete sends it there once, and this catches every way
    // past that (an error on the way, a typed URL, a bookmark). The claims come
    // from the session token, so the check costs no request. Only a page load
    // (GET or HEAD) is redirected: a Server Action POST answered with the tour
    // would just break. A router prefetch is let through too: the tour's own
    // Skip link prefetches its destination, and a cached redirect would send
    // the click back here after the tour was marked done. A subresource (an
    // image such as /apple-icon or a share card, a font) is never answered
    // with the tour's HTML; a page load or a client that sends no
    // Sec-Fetch-Dest at all still is. Nor is an RSC fetch (a client-side
    // navigation, which the router marks with the `rsc` header): a redirect
    // there hands the router the tour's flight payload under the destination's
    // URL (lane 9d finding 3). The next full page load still sends it on. Only
    // the header counts: the `_rsc` query is a cache key the router adds beside
    // it, and a page load with `?_rsc=` typed onto its URL is still a page.
    const fetchDest = req.headers.get('sec-fetch-dest');
    const isSubresource =
      fetchDest !== null && fetchDest !== 'document' && fetchDest !== 'empty';
    const isRscFetch = req.headers.get('rsc') !== null;
    if (
      (req.method === 'GET' || req.method === 'HEAD') &&
      req.headers.get('next-router-prefetch') === null &&
      !isSubresource &&
      !isRscFetch &&
      !isOnboardingExempt(req) &&
      needsOnboarding(
        sessionClaims,
        userId,
        req.cookies.get(ONBOARDED_COOKIE)?.value,
      )
    ) {
      const tourUrl = new URL(ONBOARDING_PATH, req.url);
      tourUrl.searchParams.set(
        'return',
        toSafeReturnPath(req.nextUrl.pathname, req.nextUrl.search),
      );
      return NextResponse.redirect(tourUrl);
    }
    return;
  }

  // Once launched an account costs no invite code, so the code screen has
  // nothing to ask: every way in (`/i/<code>`, the landing's code field, a
  // bookmark) goes on to sign-up. The query rides along, with the return path
  // made safe; only the code screen's own `code` and `change` stay behind. Before launch the
  // screen stays step one of the beta funnel, and sign-up's own gate still
  // sends a visitor without a redeemed code back to it, so this cannot loop.
  if (launched && req.nextUrl.pathname === '/auth/code') {
    const signUpUrl = new URL('/sign-up', req.url);
    for (const [key, value] of req.nextUrl.searchParams) {
      if (key === 'code' || key === 'change') continue;
      signUpUrl.searchParams.append(
        key,
        key === 'redirect_url' ? sanitizeReturnPath(value) : value,
      );
    }
    return NextResponse.redirect(signUpUrl);
  }

  // Returning users: redeemed code but never completed sign-up.
  // invite_verified cookie is set but no Clerk session → back to sign-up,
  // which is where a redeemed code leads now; the tour comes after it.
  if (req.nextUrl.pathname === '/') {
    const inviteCookie = req.cookies.get('invite_verified')?.value;
    if (inviteCookie) {
      return NextResponse.redirect(new URL('/sign-up', req.url));
    }
  }

  if (isAlwaysPublic(req)) return;
  if (launched && isPublicOnceLaunched(req)) return;

  if (isInviteGated(req)) {
    const cookieValue = req.cookies.get('invite_verified')?.value;
    if (!cookieValue) {
      // Carry the return path into the beta funnel. This branch is reached
      // from `/sign-up(.*)`, a funnel step rather than a destination, so
      // `toSafeReturnPath` alone would return the visitor to the step they
      // were bounced from (or, once signed in, bounce them on to /events)
      // instead of the crew link they actually tapped. A visitor arriving at
      // `/sign-up?redirect_url=/crew/join/<token>` has their real
      // destination in the querystring, so the INCOMING param wins when
      // present.
      // It arrived from the querystring and is attacker-controllable, hence
      // sanitizeReturnPath before it is reused.
      const incoming = req.nextUrl.searchParams.get('redirect_url');
      const codeUrl = new URL('/auth/code', req.url);
      codeUrl.searchParams.set(
        'redirect_url',
        incoming
          ? sanitizeReturnPath(incoming)
          : toSafeReturnPath(req.nextUrl.pathname, req.nextUrl.search),
      );
      return NextResponse.redirect(codeUrl);
    }
    return;
  }

  // Everything else requires Clerk auth. Signed-out visitors now have somewhere
  // to be, so a private route sends them to sign-in and back rather than
  // dropping them on marketing with their place lost. `redirect_url` is built
  // from pathname + search — never `req.url` — and then narrowed to a
  // same-origin shape, so no absolute or protocol-relative target can be
  // smuggled through it.
  const signInUrl = new URL('/sign-in', req.url);
  signInUrl.searchParams.set(
    'redirect_url',
    toSafeReturnPath(req.nextUrl.pathname, req.nextUrl.search),
  );
  await auth.protect({ unauthenticatedUrl: signInUrl.toString() });
};

// With NEXT_PUBLIC_CLERK_PROXY_URL set, requests under `/__clerk` are forwarded to Clerk before the
// handler runs, so they never meet the auth gate or the unknown-route 404 (lib/clerk-proxy.ts).
const clerk = clerkMiddleware(
  middlewareHandler,
  clerkProxyOptions(process.env.NEXT_PUBLIC_CLERK_PROXY_URL),
);

export default function proxy(req: NextRequest, event: NextFetchEvent) {
  const shortLink = inviteShortLinkRedirect(req);
  if (shortLink === undefined) return clerk(req, event);
  const code = inviteShortLinkCode(req);
  // After the answer, so a scan never waits on the count.
  if (code && req.method === 'GET') event.waitUntil(countPosterScan(code));
  return shortLink;
}

// `relay(?:/|$)` is the Sentry tunnel (SENTRY_TUNNEL_ROUTE): its events reach the rewrite without meeting Clerk or the
// auth gate. The matcher must be a literal, so the path is spelled out; proxy.test.ts checks it against the constant.
// `/__clerk/(.*)` is the Clerk proxy (CLERK_PROXY_PATH): its script files end in `.js`, which the first entry skips, and
// every one of them must reach the middleware to be forwarded. proxy.test.ts checks that path against the constant too.
export const config = {
  matcher: [
    '/((?!_next|relay(?:/|$)|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)',
    '/(api|trpc)(.*)',
    '/__clerk/(.*)',
  ],
};
