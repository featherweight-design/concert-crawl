import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextFetchEvent } from 'next/dist/server/web/spec-extension/fetch-event';
import { NextRequest, type NextResponse } from 'next/server';
import { unstable_doesMiddlewareMatch } from 'next/experimental/testing/server';
import { SENTRY_TUNNEL_ROUTE } from '@/lib/sentry-tunnel';
import { CLERK_PROXY_PATH } from '@/lib/clerk-proxy';
import { config, KNOWN_TOP_LEVEL_SEGMENTS } from './proxy';

// The launch gate defaults to closed (#794), but every suite below this line
// describes the launched shape. Beta-mode behaviour has its own suite at the
// bottom of the file which stubs the flag off.
beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_PUBLIC_BROWSE', 'true');
});

afterEach(() => {
  vi.unstubAllEnvs();
});

// The suite calls `middlewareHandler` directly, so this stub only has to let
// the module's default export construct without a real Clerk runtime.
// A spy so the proxy-wiring test can read the options the module passed in.
const { clerkMiddlewareSpy } = vi.hoisted(() => ({
  clerkMiddlewareSpy: vi.fn(
    <Handler>(handler: Handler, _options?: unknown): Handler => handler,
  ),
}));

vi.mock('@clerk/nextjs/server', () => ({
  clerkMiddleware: clerkMiddlewareSpy,
  createRouteMatcher: (patterns: string[]) => (req: NextRequest) =>
    patterns.some((pattern) => {
      // A pattern without a trailing (.*) glob is an exact path in
      // path-to-regexp, and treating it as a prefix here would let a genuine
      // over-broad match pass the suite. `/api/revalidate` relies on this.
      if (!pattern.endsWith('(.*)')) return req.nextUrl.pathname === pattern;
      const base = pattern.slice(0, -'(.*)'.length);
      // Exact-only for '/' — startsWith('/') would match every path
      if (base === '/') return req.nextUrl.pathname === '/';
      return (
        req.nextUrl.pathname === base || req.nextUrl.pathname.startsWith(base)
      );
    }),
}));

interface ProtectOptions {
  unauthenticatedUrl: string;
}

type AuthStub = (() => Promise<{ userId: string | null }>) & {
  protect: ReturnType<typeof vi.fn<(opts: ProtectOptions) => Promise<void>>>;
};

function makeAuth(userId: string | null): AuthStub {
  const fn = async () => ({ userId });
  // A spy rather than a plain function so the negative cases can assert both
  // that protection ran and which unauthenticatedUrl it was handed.
  const protect = vi.fn(async () => {
    if (!userId) throw new Error('Unauthorized');
  });
  return Object.assign(fn, { protect });
}

const makeReq = (path: string, cookies?: Record<string, string>) =>
  new NextRequest(
    `http://localhost${path}`,
    cookies
      ? {
          headers: {
            cookie: Object.entries(cookies)
              .map(([name, value]) => `${name}=${value}`)
              .join('; '),
          },
        }
      : undefined,
  );

/**
 * The handler returns `NextResponse | undefined`. Redirect assertions narrow
 * through here so a missing response fails loudly instead of being cast away.
 */
const expectRedirect = (result: NextResponse | undefined): NextResponse => {
  if (!result) throw new Error('expected a redirect response, got undefined');
  return result;
};

const redirectLocation = (result: NextResponse | undefined): string | null =>
  expectRedirect(result).headers.get('location');

describe('proxy — returning-user redirect (#80)', () => {
  it('redirects unauthenticated user with invite cookie from / to /sign-up', async () => {
    const { middlewareHandler } = await import('./proxy');

    const req = new NextRequest('http://localhost/', {
      headers: { cookie: 'invite_verified=abc123' },
    });

    const result = await middlewareHandler(makeAuth(null), req);

    expect(result).not.toBeUndefined();
    expect(redirectLocation(result)).toContain('/sign-up');
  });

  it('does not redirect unauthenticated user without invite cookie from /', async () => {
    const { middlewareHandler } = await import('./proxy');

    const req = new NextRequest('http://localhost/');

    const result = await middlewareHandler(makeAuth(null), req);

    // / is always-public with no cookie → no redirect
    expect(result).toBeUndefined();
  });

  it('redirects authenticated user from / to /events (#842)', async () => {
    const { middlewareHandler } = await import('./proxy');

    const req = new NextRequest('http://localhost/', {
      headers: { cookie: 'invite_verified=abc123' },
    });

    const result = await middlewareHandler(makeAuth('user_123'), req);

    // Logged-in users never see the marketing landing — middleware redirects
    // them to /events so the page itself stays ISR-eligible (no auth() call
    // in the server component).
    expect(result).not.toBeUndefined();
    expect(redirectLocation(result)).toContain('/events');
  });

  it('does not redirect authenticated user on non-/ public routes', async () => {
    const { middlewareHandler } = await import('./proxy');

    const req = new NextRequest('http://localhost/legal/privacy');

    const result = await middlewareHandler(makeAuth('user_123'), req);

    // Authenticated user on a non-preAuth, non-/ public route → no redirect
    expect(result).toBeUndefined();
  });
});

describe('proxy — auth gate (#841)', () => {
  it('blocks unauthenticated request to a (protected) route via auth.protect', async () => {
    const { middlewareHandler } = await import('./proxy');

    // Retargeted from /events/abc-123 to /me in #794: browse routes are public
    // now, so this test needs a route that is still genuinely private.
    const req = new NextRequest('http://localhost/me');
    const stub = makeAuth(null);

    // auth.protect throws on unauthenticated — middleware lets it bubble. In
    // production Clerk catches that throw in the proxy and emits a 307 to the
    // configured unauthenticatedUrl. Here we just assert the protection path
    // was exercised (i.e. the request was NOT allowed to fall through).
    await expect(middlewareHandler(stub, req)).rejects.toThrow(/unauthorized/i);
  });

  it('lets unauthenticated request to a public route through without protect', async () => {
    const { middlewareHandler } = await import('./proxy');

    const req = new NextRequest('http://localhost/legal/terms');
    const result = await middlewareHandler(makeAuth(null), req);

    expect(result).toBeUndefined();
  });

  // The invite-code screen links here, so it must open before sign-up and
  // before launch (#1619).
  it('lets a signed-out visitor read the beta agreement before launch', async () => {
    vi.stubEnv('NEXT_PUBLIC_PUBLIC_BROWSE', 'false');
    const { middlewareHandler } = await import('./proxy');

    const auth = makeAuth(null);
    const req = new NextRequest('http://localhost/legal/beta');
    const result = await middlewareHandler(auth, req);

    expect(result).toBeUndefined();
    expect(auth.protect).not.toHaveBeenCalled();
  });

  // Not merely public-once-launched: the account menu offers "About" to
  // signed-out visitors in both launch modes, and the page has no user data.
  it('lets a signed-out visitor read /about before launch', async () => {
    vi.stubEnv('NEXT_PUBLIC_PUBLIC_BROWSE', 'false');
    const { middlewareHandler } = await import('./proxy');

    const auth = makeAuth(null);
    const result = await middlewareHandler(
      auth,
      new NextRequest('http://localhost/about'),
    );

    expect(result).toBeUndefined();
    expect(auth.protect).not.toHaveBeenCalled();
  });

  // Our own user agent advertises /bot on every crawl request, so it has to
  // resolve for a venue sysadmin with no account, in either launch mode.
  // Both spellings: middleware matches the path as requested, so a trailing
  // slash must not reach sign-in on its way to Next's own normalization.
  it.each(['/bot', '/bot/'])(
    'lets a signed-out visitor read %s before launch',
    async (path) => {
      vi.stubEnv('NEXT_PUBLIC_PUBLIC_BROWSE', 'false');
      const { middlewareHandler } = await import('./proxy');

      const auth = makeAuth(null);
      const result = await middlewareHandler(
        auth,
        new NextRequest(`http://localhost${path}`),
      );

      expect(result).toBeUndefined();
      expect(auth.protect).not.toHaveBeenCalled();
    },
  );

  // The negative case #794 requires of every isAlwaysPublic addition: /bot is an
  // exact path, so a neighbour that merely starts with it stays protected.
  it('does not make a /bot-prefixed route public', async () => {
    vi.stubEnv('NEXT_PUBLIC_PUBLIC_BROWSE', 'false');
    const { middlewareHandler } = await import('./proxy');

    const auth = makeAuth(null);

    // `/bots` is not a segment this app serves, so it 404s rather than
    // inheriting `/bot`'s public treatment. Nothing is disclosed either way.
    const result = await middlewareHandler(
      auth,
      new NextRequest('http://localhost/bots/secret'),
    );

    expect(result).toBeUndefined();
    expect(auth.protect).not.toHaveBeenCalled();
  });

  // The #794 negative case for /about: it is an exact path, so a page
  // beneath it is a known segment that stays behind sign-in.
  it('does not make a path under /about public', async () => {
    vi.stubEnv('NEXT_PUBLIC_PUBLIC_BROWSE', 'false');
    const { middlewareHandler } = await import('./proxy');

    const auth = makeAuth(null);
    await expect(
      middlewareHandler(auth, new NextRequest('http://localhost/about/secret')),
    ).rejects.toThrow('Unauthorized');

    expect(auth.protect).toHaveBeenCalled();
  });

  // A crawler has no session, so gating the two files that tell it what to do
  // redirected both to sign-in and made #1228's sitemap and robots.txt unreadable
  // in prod. They must resolve in either launch mode: what robots.txt says off
  // the canonical origin is "disallow everything", which only works if it can be
  // read at all.
  it.each([
    ['/robots.txt', 'false'],
    ['/robots.txt', 'true'],
    ['/sitemap.xml', 'false'],
    ['/sitemap.xml', 'true'],
  ])(
    'lets an unauthenticated crawler read %s with public browse %s',
    async (path, launched) => {
      vi.stubEnv('NEXT_PUBLIC_PUBLIC_BROWSE', launched);
      const { middlewareHandler } = await import('./proxy');

      const auth = makeAuth(null);
      const result = await middlewareHandler(
        auth,
        new NextRequest(`http://localhost${path}`),
      );

      expect(result).toBeUndefined();
      expect(auth.protect).not.toHaveBeenCalled();
    },
  );

  // The negative case #794 requires of every isAlwaysPublic addition. Both are
  // exact paths, so neither opens a neighbour that merely shares the prefix.
  it.each([
    ['/robots.txt/secret', 'false'],
    ['/robots.txt/secret', 'true'],
    ['/sitemap.xml/secret', 'false'],
    ['/sitemap.xml/secret', 'true'],
  ])(
    'does not make %s public with public browse %s',
    async (path, launched) => {
      vi.stubEnv('NEXT_PUBLIC_PUBLIC_BROWSE', launched);
      const { middlewareHandler } = await import('./proxy');

      const auth = makeAuth(null);
      auth.protect.mockRejectedValueOnce(new Error('unauthorized'));

      await expect(
        middlewareHandler(auth, new NextRequest(`http://localhost${path}`)),
      ).rejects.toThrow(/unauthorized/i);
    },
  );

  it('lets authenticated request to a (protected) route through without redirect', async () => {
    const { middlewareHandler } = await import('./proxy');

    const req = new NextRequest('http://localhost/me');
    const result = await middlewareHandler(makeAuth('user_123'), req);

    expect(result).toBeUndefined();
  });

  it('lets unauthenticated PWA icon fetches through without protect', async () => {
    const { middlewareHandler } = await import('./proxy');

    // The OS/browser fetches install icons with no session. If middleware
    // gated these, auth.protect would redirect the fetch to the HTML landing
    // page and the icon would render blank.
    const req = new NextRequest('http://localhost/api/pwa/icon-192');
    const result = await middlewareHandler(makeAuth(null), req);

    expect(result).toBeUndefined();
  });

  it('lets unauthenticated PWA startup still fetches through without protect', async () => {
    const { middlewareHandler } = await import('./proxy');

    const req = new NextRequest('http://localhost/api/pwa/startup/1170x2532');
    const result = await middlewareHandler(makeAuth(null), req);

    expect(result).toBeUndefined();
  });

  it('keeps other /api/pwa paths gated for an unauthenticated caller', async () => {
    const { middlewareHandler } = await import('./proxy');

    // `/api/pwa/startupfoo` is the near miss the `startup/` matcher exists to
    // keep gated.
    for (const path of ['/api/pwa/other', '/api/pwa/startupfoo']) {
      const auth = makeAuth(null);
      await expect(
        middlewareHandler(auth, new NextRequest(`http://localhost${path}`)),
      ).rejects.toThrow('Unauthorized');
      expect(auth.protect).toHaveBeenCalled();
    }
  });

  it('lets the unauthenticated site social card through without protect', async () => {
    const { middlewareHandler } = await import('./proxy');

    // An unfurl crawler following a bare concertcrawl.app link carries no
    // session. Gated, the card resolves to a redirect and the link unfurls
    // bare.
    const req = new NextRequest('http://localhost/api/og');
    const result = await middlewareHandler(makeAuth(null), req);

    expect(result).toBeUndefined();
  });

  it('does not make paths under /api/og public', async () => {
    const { middlewareHandler } = await import('./proxy');

    // '/api/og' is listed as an exact path, so a nested route added later is
    // gated by default rather than inheriting the card's openness.
    const req = new NextRequest('http://localhost/api/og/private');
    const auth = makeAuth(null);
    await expect(middlewareHandler(auth, req)).rejects.toThrow('Unauthorized');
    expect(auth.protect).toHaveBeenCalled();
  });

  it('lets the unauthenticated revalidate POST through without protect', async () => {
    const { middlewareHandler } = await import('./proxy');

    // The crawler cron carries a token header, never a Clerk session. Gating
    // this 307'd it to /sign-in, so #1442 silently no-opped in prod; the route
    // itself checks REVALIDATE_SECRET and fails closed.
    const req = new NextRequest('http://localhost/api/revalidate', {
      method: 'POST',
    });
    const result = await middlewareHandler(makeAuth(null), req);

    expect(result).toBeUndefined();
  });

  it('lets the signed-out keep-warm ping through, and nothing under it', async () => {
    const { middlewareHandler } = await import('./proxy');

    // The Vercel cron GETs /api/warm with no session; gated, every ping would
    // 307 to /sign-in and warm nothing but the redirect.
    const ping = new NextRequest('http://localhost/api/warm');
    expect(await middlewareHandler(makeAuth(null), ping)).toBeUndefined();

    const under = new NextRequest('http://localhost/api/warm/x');
    const auth = makeAuth(null);
    await expect(middlewareHandler(auth, under)).rejects.toThrow(
      'Unauthorized',
    );
    expect(auth.protect).toHaveBeenCalled();
  });

  it('lets the signed-out probe page through, and nothing under it', async () => {
    const { middlewareHandler } = await import('./proxy');

    // The global-error probe loads /probe-throw signed out.
    const page = new NextRequest('http://localhost/probe-throw');
    expect(await middlewareHandler(makeAuth(null), page)).toBeUndefined();

    const under = new NextRequest('http://localhost/probe-throw/x');
    const auth = makeAuth(null);
    await expect(middlewareHandler(auth, under)).rejects.toThrow(
      'Unauthorized',
    );
    expect(auth.protect).toHaveBeenCalled();
  });

  it('does not make paths under /api/revalidate public', async () => {
    const { middlewareHandler } = await import('./proxy');

    // The allowlist entry is an exact path. If it ever gains a `(.*)` glob,
    // a future /api/revalidate/* handler would be public by default.
    const req = new NextRequest('http://localhost/api/revalidate/all', {
      method: 'POST',
    });
    const auth = makeAuth(null);
    await expect(middlewareHandler(auth, req)).rejects.toThrow('Unauthorized');
    expect(auth.protect).toHaveBeenCalled();
  });

  it('lets a signed-out error report through so the route can answer 401 itself', async () => {
    const { middlewareHandler } = await import('./proxy');

    // Gated, a lost session 307s the POST to /sign-in, fetch follows it to a
    // 200 HTML page, and the report reads as sent. The route checks the
    // session and answers 401 JSON instead.
    const req = new NextRequest('http://localhost/api/error-report', {
      method: 'POST',
    });
    const auth = makeAuth(null);
    const result = await middlewareHandler(auth, req);

    expect(result).toBeUndefined();
    expect(auth.protect).not.toHaveBeenCalled();
  });

  it('does not make paths under /api/error-report public', async () => {
    const { middlewareHandler } = await import('./proxy');

    // Exact path: a future /api/error-report/* handler stays gated by default.
    const req = new NextRequest('http://localhost/api/error-report/all', {
      method: 'POST',
    });
    const auth = makeAuth(null);
    await expect(middlewareHandler(auth, req)).rejects.toThrow('Unauthorized');
    expect(auth.protect).toHaveBeenCalled();
  });

  it('lets a signed-out visitor reach the offline fallback', async () => {
    const { middlewareHandler } = await import('./proxy');

    // Serwist precaches /~offline through a plain navigation fetch with no
    // session. Gating it redirects that fetch, the fallback never lands in the
    // cache, and an offline navigation dies with ERR_FAILED.
    const req = new NextRequest('http://localhost/~offline');
    const result = await middlewareHandler(makeAuth(null), req);

    expect(result).toBeUndefined();
  });

  it('does not make a route under /~offline public', async () => {
    const { middlewareHandler } = await import('./proxy');

    // Same exact-path guard as /api/revalidate above: a `/~offline(.*)` glob
    // would make a future private sibling public by default. The path has to
    // stay under the `~offline` top-level segment or `isKnownRoute` returns
    // first and nothing is protected either way.
    const req = new NextRequest('http://localhost/~offline/anything');
    const auth = makeAuth(null);

    await expect(middlewareHandler(auth, req)).rejects.toThrow('Unauthorized');
    expect(auth.protect).toHaveBeenCalled();
  });
});

// ⚠️ The createRouteMatcher mock above uses `startsWith`, which is looser than
// the real path-to-regexp. That looseness is deliberate here: the negative cases
// fail more readily than production would, so a passing suite is a real signal.
describe('proxy — public browse routes (#794)', () => {
  it.each([
    '/events',
    '/events/some-event-id',
    '/venues',
    '/venues/bluebird-theater',
    // #1115 — artist pages join the browse set on exactly the venue terms.
    '/artists',
    '/artists/nightjar-choir',
    '/search',
    '/search?q=geese',
    '/watching',
  ])('lets a signed-out visitor through to %s', async (path) => {
    const { middlewareHandler } = await import('./proxy');
    const auth = makeAuth(null);

    const result = await middlewareHandler(auth, makeReq(path));

    expect(result).toBeUndefined();
    expect(auth.protect).not.toHaveBeenCalled();
  });

  // The reason this PR exists: broadening the public set must not open a
  // private neighbour. Note `/me` is not a prefix of any public pattern.
  it.each([
    '/me',
    '/me?section=watching',
    '/me/anything',
    '/admin',
    '/admin/venues',
    '/admin/review',
  ])('still protects %s for a signed-out visitor', async (path) => {
    const { middlewareHandler } = await import('./proxy');
    const auth = makeAuth(null);

    await expect(middlewareHandler(auth, makeReq(path))).rejects.toThrow();
    expect(auth.protect).toHaveBeenCalledWith(
      expect.objectContaining({
        unauthenticatedUrl: expect.stringContaining('/sign-in'),
      }),
    );
  });

  it('preserves the attempted path so sign-in can return the visitor', async () => {
    const { middlewareHandler } = await import('./proxy');
    const auth = makeAuth(null);

    await expect(
      middlewareHandler(auth, makeReq('/me?section=watching')),
    ).rejects.toThrow();

    const url = new URL(auth.protect.mock.calls[0]![0].unauthenticatedUrl);
    expect(url.pathname).toBe('/sign-in');
    expect(url.searchParams.get('redirect_url')).toBe('/me?section=watching');
  });

  it('keeps a query string whose escapes the path validator could not resolve', async () => {
    const { middlewareHandler } = await import('./proxy');
    const auth = makeAuth(null);

    // `%25` decodes to a bare `%`, which the next decode pass throws on. The
    // query is never put through that pass precisely so a legitimate one like
    // this is not answered with /events.
    await expect(
      middlewareHandler(auth, makeReq('/me?q=50%25')),
    ).rejects.toThrow();

    const url = new URL(auth.protect.mock.calls[0]![0].unauthenticatedUrl);
    expect(url.searchParams.get('redirect_url')).toBe('/me?q=50%25');
  });

  it('never puts an absolute origin in redirect_url', async () => {
    const { middlewareHandler } = await import('./proxy');
    const auth = makeAuth(null);

    await expect(middlewareHandler(auth, makeReq('/me'))).rejects.toThrow();

    const url = new URL(auth.protect.mock.calls[0]![0].unauthenticatedUrl);
    // A leading slash followed by neither slash nor backslash: `//evil.example`
    // and `/\evil.example` are both browser-resolvable as hosts.
    expect(url.searchParams.get('redirect_url')).toMatch(/^\/[^/\\]/);
  });

  // These adversarial pathnames — `//host`, `/\host`, and the encoded forms
  // that decode to them — can never name a segment this app serves, so the
  // known-route gate 404s them before Clerk is consulted and no redirect_url is
  // built at all. `sanitizeReturnPath` is still what narrows the reachable
  // paths; lib/auth/intent.test.ts carries every one of these shapes against it
  // directly, which is where that property belongs.
  it.each([
    '//evil.example',
    '//evil.example/me',
    '/\\evil.example',
    '/%5Cevil.example',
    '/%2F%2Fevil.example',
    '/%255Cevil.example',
    '/%252F%252Fevil.example',
    '/%25255Cevil.example',
  ])('never builds a redirect_url from %s at all', async (path) => {
    const { middlewareHandler } = await import('./proxy');
    const auth = makeAuth(null);

    const result = await middlewareHandler(auth, makeReq(path));

    expect(result).toBeUndefined();
    expect(auth.protect).not.toHaveBeenCalled();
  });

  it('still preserves a legitimate path containing an encoded character', async () => {
    const { middlewareHandler } = await import('./proxy');
    const auth = makeAuth(null);

    // Narrowing must not swallow ordinary escaped paths — only off-origin ones.
    await expect(
      middlewareHandler(auth, makeReq('/me/my%20shows?tab=a%26b')),
    ).rejects.toThrow();

    const url = new URL(auth.protect.mock.calls[0]![0].unauthenticatedUrl);
    expect(url.searchParams.get('redirect_url')).toBe(
      '/me/my%20shows?tab=a%26b',
    );
  });

  it('no longer bounces a signed-in user off /onboarding', async () => {
    const { middlewareHandler } = await import('./proxy');

    const result = await middlewareHandler(
      makeAuth('user_1'),
      makeReq('/onboarding'),
    );

    expect(result).toBeUndefined();
  });

  it.each(['/auth/code', '/sign-up', '/'])(
    'still bounces a signed-in user off %s to /events',
    async (path) => {
      const { middlewareHandler } = await import('./proxy');

      const result = await middlewareHandler(makeAuth('user_1'), makeReq(path));

      expect(redirectLocation(result)).toContain('/events');
    },
  );

  // Inverted from the assertion #794 shipped. Leaving /sign-up invite-gated
  // while the landing page advertised "Sign up" meant the public shape's own
  // primary conversion path bounced to /auth/code. Once launched, an account
  // costs no invite code; the pre-launch case lives in the beta suite below.
  // The tour is post-auth in both launch modes: its artist step reads and
  // writes as the signed-in user, so a signed-out walk can only end in the
  // error panel. Sign-in, then straight back to it.
  it('sends a signed-out visitor from /onboarding to sign-in once launched', async () => {
    const { middlewareHandler } = await import('./proxy');
    const auth = makeAuth(null);

    await expect(
      middlewareHandler(auth, makeReq('/onboarding')),
    ).rejects.toThrow();

    const url = new URL(auth.protect.mock.calls[0]![0].unauthenticatedUrl);
    expect(url.pathname).toBe('/sign-in');
    expect(url.searchParams.get('redirect_url')).toBe('/onboarding');
  });

  it('lets a signed-out visitor reach /sign-up without an invite code', async () => {
    const { middlewareHandler } = await import('./proxy');
    const auth = makeAuth(null);

    const result = await middlewareHandler(auth, makeReq('/sign-up'));

    expect(result).toBeUndefined();
    expect(auth.protect).not.toHaveBeenCalled();
  });

  // Guards the `/` + invite_verified branch, which is evaluated BEFORE
  // isAlwaysPublic and must stay that way — reorder those blocks and a
  // returning code-holder stops reaching the funnel from the landing page.
  it('still redirects a signed-out visitor with an invite cookie from / to /sign-up', async () => {
    const { middlewareHandler } = await import('./proxy');

    const result = await middlewareHandler(
      makeAuth(null),
      makeReq('/', { invite_verified: '1' }),
    );

    expect(redirectLocation(result)).toContain('/sign-up');
  });
});

describe('proxy — private-beta launch gate (#794)', () => {
  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_PUBLIC_BROWSE', 'false');
  });

  it.each([
    '/events',
    '/events/abc',
    '/venues',
    '/artists',
    '/artists/nightjar-choir',
    '/search',
    '/watching',
  ])('gates %s from signed-out visitors before launch', async (path) => {
    const { middlewareHandler } = await import('./proxy');
    const auth = makeAuth(null);

    await expect(middlewareHandler(auth, makeReq(path))).rejects.toThrow();
    expect(auth.protect).toHaveBeenCalled();
  });

  // The invite cookie no longer buys the tour, because the tour no longer runs
  // on a cookie-only visitor: the funnel is invite code → sign-up → tour, and
  // `/auth/complete` spends the cookie before the tour is ever reached.
  it('sends a signed-out visitor from /onboarding to sign-in, cookie or not', async () => {
    const { middlewareHandler } = await import('./proxy');

    for (const cookies of [undefined, { invite_verified: 'abc123' }]) {
      const auth = makeAuth(null);

      await expect(
        middlewareHandler(auth, makeReq('/onboarding', cookies)),
      ).rejects.toThrow();

      const url = new URL(auth.protect.mock.calls[0]![0].unauthenticatedUrl);
      expect(url.pathname).toBe('/sign-in');
    }
  });

  // Inverted from what #794 shipped. Bouncing a signed-in user off the tour
  // would bounce exactly the people the funnel just sent there.
  it('no longer bounces a signed-in user off /onboarding before launch', async () => {
    const { middlewareHandler } = await import('./proxy');

    const result = await middlewareHandler(
      makeAuth('user_1'),
      makeReq('/onboarding'),
    );

    expect(result).toBeUndefined();
  });

  it('leaves the landing page and the invite funnel reachable', async () => {
    const { middlewareHandler } = await import('./proxy');

    for (const path of ['/', '/auth/code', '/sign-in', '/legal/terms']) {
      const auth = makeAuth(null);
      await middlewareHandler(auth, makeReq(path));
      expect(auth.protect).not.toHaveBeenCalled();
    }
  });

  it('treats an unset flag as closed', async () => {
    vi.stubEnv('NEXT_PUBLIC_PUBLIC_BROWSE', '');
    const { middlewareHandler } = await import('./proxy');
    const auth = makeAuth(null);

    await expect(middlewareHandler(auth, makeReq('/events'))).rejects.toThrow();
    expect(auth.protect).toHaveBeenCalled();
  });

  it('sends a signed-out visitor from /sign-up to /auth/code before launch', async () => {
    const { middlewareHandler } = await import('./proxy');

    const result = await middlewareHandler(makeAuth(null), makeReq('/sign-up'));

    expect(expectRedirect(result).status).toBe(307);
    expect(redirectLocation(result)).toContain('/auth/code');
  });

  // #794 left /sign-up unconditionally invite-gated, so the public landing
  // page's own "Sign up" button bounced to /auth/code. The launched shape is
  // only complete if an account costs no invite code.
  it('opens /sign-up to a signed-out visitor after launch', async () => {
    vi.stubEnv('NEXT_PUBLIC_PUBLIC_BROWSE', 'true');
    const { middlewareHandler } = await import('./proxy');
    const auth = makeAuth(null);

    const result = await middlewareHandler(auth, makeReq('/sign-up'));

    expect(result).toBeUndefined();
    expect(auth.protect).not.toHaveBeenCalled();
  });

  it('still bounces a signed-in user off /sign-up in both modes', async () => {
    for (const flag of ['false', 'true']) {
      vi.stubEnv('NEXT_PUBLIC_PUBLIC_BROWSE', flag);
      const { middlewareHandler } = await import('./proxy');

      const result = await middlewareHandler(
        makeAuth('user_1'),
        makeReq('/sign-up'),
      );

      expect(expectRedirect(result).status).toBe(307);
      expect(redirectLocation(result)).toContain('/events');
    }
  });

  it('opens the same routes as soon as the flag flips, with no other change', async () => {
    vi.stubEnv('NEXT_PUBLIC_PUBLIC_BROWSE', 'true');
    const { middlewareHandler } = await import('./proxy');

    for (const path of [
      '/events',
      '/venues',
      '/artists',
      '/search',
      '/watching',
    ]) {
      const auth = makeAuth(null);
      const result = await middlewareHandler(auth, makeReq(path));
      expect(result).toBeUndefined();
      expect(auth.protect).not.toHaveBeenCalled();
    }
  });

  // #72 — the share loop's two routes join the browse set on exactly the
  // /artists terms: closed before launch, open after. The negative neighbours
  // below are the proof that widening the matcher opened nothing else.
  it.each([
    '/e/11111111-1111-4111-8111-111111111111',
    '/share/11111111-1111-4111-8111-111111111111/link.png',
  ])('gates %s from signed-out visitors before launch', async (path) => {
    const { middlewareHandler } = await import('./proxy');
    const auth = makeAuth(null);

    await expect(middlewareHandler(auth, makeReq(path))).rejects.toThrow();
    expect(auth.protect).toHaveBeenCalledWith(
      expect.objectContaining({
        unauthenticatedUrl: expect.stringContaining('/sign-in'),
      }),
    );

    // The visitor's place is kept: sign-in returns them to the shared link
    // rather than dropping them on the calendar with the show lost.
    const url = new URL(auth.protect.mock.calls[0]![0].unauthenticatedUrl);
    expect(url.searchParams.get('redirect_url')).toBe(path);
    expect(url.searchParams.get('redirect_url')).toMatch(/^\/[^/\\]/);
  });

  it.each([
    '/e/11111111-1111-4111-8111-111111111111',
    '/share/11111111-1111-4111-8111-111111111111/link.png',
  ])('lets a signed-out visitor reach %s after launch', async (path) => {
    vi.stubEnv('NEXT_PUBLIC_PUBLIC_BROWSE', 'true');
    const { middlewareHandler } = await import('./proxy');
    const auth = makeAuth(null);

    const result = await middlewareHandler(auth, makeReq(path));

    expect(result).toBeUndefined();
    expect(auth.protect).not.toHaveBeenCalled();
  });

  // The required negative case for the two new patterns: neither `/e/` nor
  // `/share/` is a prefix of anything private, in either launch mode.
  it.each(['false', 'true'])(
    'keeps /me and /admin private with the flag %s alongside the share routes',
    async (flag) => {
      vi.stubEnv('NEXT_PUBLIC_PUBLIC_BROWSE', flag);
      const { middlewareHandler } = await import('./proxy');

      for (const path of ['/me', '/me/anything', '/admin', '/admin/venues']) {
        const auth = makeAuth(null);
        await expect(middlewareHandler(auth, makeReq(path))).rejects.toThrow();
        expect(auth.protect).toHaveBeenCalled();
      }
    },
  );

  it('keeps /me and /admin private in both modes', async () => {
    const { middlewareHandler } = await import('./proxy');

    for (const path of ['/me', '/admin']) {
      const auth = makeAuth(null);
      await expect(middlewareHandler(auth, makeReq(path))).rejects.toThrow();
      expect(auth.protect).toHaveBeenCalled();
    }
  });
});

// B+ B10 — a shared artist link (`/artists/<slug>`, from the artist page's
// Share) opened by someone signed out goes through sign-in and must land back
// on that artist, query and all, rather than on the calendar. Before launch
// this is the auth.protect branch; Clerk's drop-in <SignIn /> honours
// `redirect_url`, and NEXT_PUBLIC_CLERK_AFTER_SIGN_IN_URL is only its fallback.
describe('proxy — shared artist link (B10)', () => {
  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_PUBLIC_BROWSE', 'false');
  });

  it.each(['/artists/puma-blue', '/artists/tokimonsta?utm_source=share'])(
    'returns a signed-out visitor to %s after sign-in',
    async (path) => {
      const { middlewareHandler } = await import('./proxy');
      const auth = makeAuth(null);

      await expect(middlewareHandler(auth, makeReq(path))).rejects.toThrow();

      const url = new URL(auth.protect.mock.calls[0]![0].unauthenticatedUrl);
      expect(url.pathname).toBe('/sign-in');
      expect(url.searchParams.get('redirect_url')).toBe(path);
    },
  );

  it('lets a signed-in recipient straight through', async () => {
    const { middlewareHandler } = await import('./proxy');
    const auth = makeAuth('user_1');

    const result = await middlewareHandler(auth, makeReq('/artists/puma-blue'));

    expect(result).toBeUndefined();
  });
});

// The crew join surface (#1226) is authenticated. The correct middleware change
// for it was NO change at all — it falls through to auth.protect() and gets
// redirect_url for free. This suite pins that, so a later reader does not
// "fix" the missing matcher entry by adding one. /crew/join and /crews differ
// by one character and neither is public.
describe('proxy — crew join surface (#1226)', () => {
  it.each(['false', 'true'])(
    'sends a signed-out visitor to sign-in with the link intact, flag %s',
    async (flag) => {
      vi.stubEnv('NEXT_PUBLIC_PUBLIC_BROWSE', flag);
      const { middlewareHandler } = await import('./proxy');
      const auth = makeAuth(null);
      const path = '/crew/join/abc';

      await expect(middlewareHandler(auth, makeReq(path))).rejects.toThrow();

      const url = new URL(auth.protect.mock.calls[0]![0].unauthenticatedUrl);
      expect(url.pathname).toBe('/sign-in');
      expect(url.searchParams.get('redirect_url')).toBe(path);
    },
  );

  it.each(['false', 'true'])(
    'keeps /crews, /me, and /admin gated alongside it, flag %s',
    async (flag) => {
      vi.stubEnv('NEXT_PUBLIC_PUBLIC_BROWSE', flag);
      const { middlewareHandler } = await import('./proxy');

      for (const path of ['/crews', '/crews/abc', '/me', '/admin']) {
        const auth = makeAuth(null);
        await expect(middlewareHandler(auth, makeReq(path))).rejects.toThrow();
        expect(auth.protect).toHaveBeenCalled();
      }
    },
  );
});

// Gate (b): a visitor who arrives at a crew link with no account is bounced
// through the beta code screen, and has to land back on the link afterwards.
// The middleware owns the first hop.
describe('proxy — beta funnel return path (#1226)', () => {
  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_PUBLIC_BROWSE', 'false');
  });

  it('prefers the incoming redirect_url over the /sign-up path itself', async () => {
    const { middlewareHandler } = await import('./proxy');
    const auth = makeAuth(null);

    const result = await middlewareHandler(
      auth,
      makeReq('/sign-up?redirect_url=%2Fcrew%2Fjoin%2Fabc'),
    );

    const location = redirectLocation(result);
    expect(location).not.toBeNull();
    const url = new URL(location!);
    expect(url.pathname).toBe('/auth/code');
    // Without this preference the visitor would be returned to /sign-up.
    expect(url.searchParams.get('redirect_url')).toBe('/crew/join/abc');
  });

  it('falls back to the attempted path when no param is present', async () => {
    const { middlewareHandler } = await import('./proxy');
    const auth = makeAuth(null);

    const result = await middlewareHandler(auth, makeReq('/sign-up'));

    const url = new URL(redirectLocation(result)!);
    expect(url.pathname).toBe('/auth/code');
    expect(url.searchParams.get('redirect_url')).toBe('/sign-up');
  });

  it.each(['//evil.com', '/\\evil.com', 'https://evil.com'])(
    'refuses to forward the hostile redirect_url %s',
    async (hostile) => {
      const { middlewareHandler } = await import('./proxy');
      const auth = makeAuth(null);

      const result = await middlewareHandler(
        auth,
        makeReq(`/sign-up?redirect_url=${encodeURIComponent(hostile)}`),
      );

      const url = new URL(redirectLocation(result)!);
      expect(url.searchParams.get('redirect_url')).toBe('/events');
    },
  );
});

describe('proxy — unknown paths 404 rather than redirecting to sign-in', () => {
  it.each([
    '/wp-admin/setup-config.php',
    '/.env',
    '/phpmyadmin',
    '/definitely-not-a-route',
  ])('lets %s fall through to Next’s 404', async (path) => {
    const { middlewareHandler } = await import('./proxy');
    const auth = makeAuth(null);

    const result = await middlewareHandler(auth, makeReq(path));

    expect(result).toBeUndefined();
    expect(auth.protect).not.toHaveBeenCalled();
  });

  it.each(['/me', '/admin', '/me/settings'])(
    'still protects the known private route %s',
    async (path) => {
      const { middlewareHandler } = await import('./proxy');
      const auth = makeAuth(null);

      await expect(middlewareHandler(auth, makeReq(path))).rejects.toThrow();
      expect(auth.protect).toHaveBeenCalled();
    },
  );
});

describe('proxy — hosted email images are served as static files', () => {
  it('keeps the CCMark PNG out of the matcher, so the gate never sees it', () => {
    expect(
      unstable_doesMiddlewareMatch({
        config,
        url: 'http://localhost/email/cc-mark-96.png',
      }),
    ).toBe(false);
  });

  it('lists /email among the known segments, so a PNG that did reach the gate is not 404d', () => {
    expect(KNOWN_TOP_LEVEL_SEGMENTS.has('email')).toBe(true);
  });
});

describe('proxy — the known-segment list tracks the filesystem', () => {
  /**
   * Route groups are erased from the URL, so `(protected)/(main)/events` is
   * served at `/events`. Anything under a real segment is irrelevant here —
   * only the first one is matched.
   */
  const topLevelSegmentsUnder = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      if (!entry.isDirectory()) return [];
      if (entry.name.startsWith('_') || entry.name.startsWith('@')) return [];
      if (entry.name.startsWith('(') && entry.name.endsWith(')')) {
        return topLevelSegmentsUnder(join(dir, entry.name));
      }
      return [entry.name];
    });

  /**
   * A route group is erased from the URL, so a metadata file inside one —
   * `app/(protected)/opengraph-image.tsx` — is served from the root just as an
   * `app/` root file is. Collected the same way for the same reason.
   */
  const rootLevelFilesUnder = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      if (entry.isDirectory()) {
        return entry.name.startsWith('(') && entry.name.endsWith(')')
          ? rootLevelFilesUnder(join(dir, entry.name))
          : [];
      }
      return [entry.name];
    });

  const appDir = join(import.meta.dirname, 'app');

  /**
   * Next turns these into ordinary URLs. Listed by hand because the filename
   * does not spell the served path; the assertion below fails when a root file
   * appears that is not accounted for either here or as a non-route.
   */
  const METADATA_ROUTES: Record<string, string> = {
    'apple-icon.tsx': 'apple-icon',
    'icon.svg': 'icon.svg',
    'manifest.ts': 'manifest.webmanifest',
    'robots.ts': 'robots.txt',
    'sitemap.ts': 'sitemap.xml',
    'sw.ts': 'sw.js',
  };

  const NON_ROUTE_ROOT_FILES = new Set([
    'error.tsx',
    'global-error.tsx',
    'globals.css',
    'layout.tsx',
    'not-found.tsx',
    'page.tsx',
  ]);

  it('lists every top-level directory under app/', () => {
    for (const segment of topLevelSegmentsUnder(appDir)) {
      expect(
        KNOWN_TOP_LEVEL_SEGMENTS.has(segment),
        `/${segment} exists in app/ but is missing from KNOWN_TOP_LEVEL_SEGMENTS, so it 404s`,
      ).toBe(true);
    }
  });

  it('lists every entry served from public/', () => {
    const publicDir = join(import.meta.dirname, '..', 'public');

    for (const entry of readdirSync(publicDir)) {
      // `.gitkeep` and friends are VCS placeholders, not assets anyone links to.
      if (entry.startsWith('.')) continue;
      // `next.config.ts` points Serwist's `swDest` at `public/sw.js`, so a local
      // web build drops `sw.js` and its source map here. `sw.js` is listed; the
      // map is a build artifact nobody links to, and asserting on it would fail
      // this test on an otherwise clean tree after `pnpm build`.
      if (entry.endsWith('.map')) continue;

      expect(
        KNOWN_TOP_LEVEL_SEGMENTS.has(entry),
        `/${entry} is served from public/ but is missing from KNOWN_TOP_LEVEL_SEGMENTS`,
      ).toBe(true);
    }
  });

  it('accounts for every metadata route generated from an app/ root file', () => {
    const rootFiles = rootLevelFilesUnder(appDir).filter(
      (name) => !/\.test\.tsx?$/.test(name),
    );

    for (const name of rootFiles) {
      if (NON_ROUTE_ROOT_FILES.has(name)) continue;

      const served = METADATA_ROUTES[name];
      expect(
        served,
        `${name} is a new app/ root file — add the URL it serves to METADATA_ROUTES, or to NON_ROUTE_ROOT_FILES if it serves none`,
      ).toBeDefined();
      expect(KNOWN_TOP_LEVEL_SEGMENTS.has(served!)).toBe(true);
    }
  });
});

describe('proxy — the Sentry tunnel never meets the auth gate', () => {
  const runs = (path: string) =>
    unstable_doesMiddlewareMatch({ config, url: `http://localhost${path}` });

  it('keeps the tunnel out of the matcher, query and trailing slash included', () => {
    expect(runs(`${SENTRY_TUNNEL_ROUTE}?o=123&p=456`)).toBe(false);
    expect(runs(`${SENTRY_TUNNEL_ROUTE}/?o=123&p=456`)).toBe(false);
  });

  it('still runs the proxy for a look-alike path and its neighbours', () => {
    expect(runs(`${SENTRY_TUNNEL_ROUTE}x`)).toBe(true);
    expect(runs(`${SENTRY_TUNNEL_ROUTE}-feed`)).toBe(true);
    expect(runs('/me')).toBe(true);
    expect(runs('/admin')).toBe(true);
  });

  it('lists the tunnel among the known segments', () => {
    expect(KNOWN_TOP_LEVEL_SEGMENTS.has(SENTRY_TUNNEL_ROUTE.slice(1))).toBe(
      true,
    );
  });
});

describe('proxy — the Clerk proxy path reaches the middleware', () => {
  const runs = (path: string) =>
    unstable_doesMiddlewareMatch({ config, url: `http://localhost${path}` });

  // Clerk's scripts end in `.js`, which the main matcher entry skips. Without
  // the `/__clerk` entry the script is never forwarded and sign-in hangs.
  it('runs for the proxied API and for the script files under it', () => {
    expect(runs(`${CLERK_PROXY_PATH}/v1/client?_clerk_js_version=6`)).toBe(
      true,
    );
    expect(
      runs(
        `${CLERK_PROXY_PATH}/npm/@clerk/clerk-js@6.50.1/dist/clerk.browser.js`,
      ),
    ).toBe(true);
    expect(
      runs(`${CLERK_PROXY_PATH}/npm/@clerk/ui@1.47.2/dist/ui.browser.js`),
    ).toBe(true);
  });

  it('still skips an ordinary script file', () => {
    expect(runs('/scripts/app.js')).toBe(false);
  });

  // The env is read when the module loads, so each case re-imports it.
  const optionsOnImport = async (proxyUrl: string) => {
    vi.stubEnv('NEXT_PUBLIC_CLERK_PROXY_URL', proxyUrl);
    vi.resetModules();
    clerkMiddlewareSpy.mockClear();
    await import('./proxy');
    return clerkMiddlewareSpy.mock.lastCall?.[1];
  };

  it('hands Clerk the forwarding option when the proxy URL is set', async () => {
    expect(
      await optionsOnImport(`https://concertcrawl.app${CLERK_PROXY_PATH}`),
    ).toEqual({
      frontendApiProxy: { enabled: true, path: CLERK_PROXY_PATH },
    });
  });

  it('hands Clerk no proxy option when the URL is unset', async () => {
    expect(await optionsOnImport('')).toEqual({});
  });
});

describe('proxy — the invite-code screen after launch', () => {
  // Once launched no code is needed, so every way into the code screen goes on
  // to sign-up; before launch it stays step one of the beta funnel.
  it('sends a signed-out visitor on to sign-up once launched, keeping a safe return path', async () => {
    const { middlewareHandler } = await import('./proxy');
    const result = await middlewareHandler(
      makeAuth(null),
      makeReq(
        '/auth/code?code=BETA-AB12-CD34&redirect_url=%2Fcrew%2Fjoin%2Fabc',
      ),
    );
    expect(redirectLocation(result)).toBe(
      'http://localhost/sign-up?redirect_url=%2Fcrew%2Fjoin%2Fabc',
    );
  });

  it('keeps the rest of the query and leaves the invite code behind', async () => {
    const { middlewareHandler } = await import('./proxy');
    const result = await middlewareHandler(
      makeAuth(null),
      makeReq('/auth/code?code=BETA-AB12-CD34&change=1&tab=prices'),
    );
    expect(redirectLocation(result)).toBe(
      'http://localhost/sign-up?tab=prices',
    );
  });

  it('drops an unsafe return path on the way', async () => {
    const { middlewareHandler } = await import('./proxy');
    const result = await middlewareHandler(
      makeAuth(null),
      makeReq('/auth/code?redirect_url=https%3A%2F%2Fevil.example'),
    );
    expect(redirectLocation(result)).toBe(
      'http://localhost/sign-up?redirect_url=%2Fevents',
    );
  });

  it('keeps the code screen before launch', async () => {
    vi.stubEnv('NEXT_PUBLIC_PUBLIC_BROWSE', 'false');
    const { middlewareHandler } = await import('./proxy');
    const result = await middlewareHandler(
      makeAuth(null),
      makeReq('/auth/code?code=BETA-AB12-CD34'),
    );
    expect(result).toBeUndefined();
  });
});

describe('proxy — invite short link', () => {
  it('opens the shows, with nothing to redeem, once sign-up is open', async () => {
    const { inviteShortLinkRedirect } = await import('./proxy');
    for (const path of ['/I/BETA-AB12-CD34', '/i']) {
      expect(redirectLocation(inviteShortLinkRedirect(makeReq(path)))).toBe(
        'http://localhost/events',
      );
    }
  });

  it('counts a scan of a code, and not a typed /i', async () => {
    const fetchSpy = vi.fn(async () => new Response('{}'));
    vi.stubGlobal('fetch', fetchSpy);
    const { default: proxy } = await import('./proxy');
    const waitUntil = vi.fn();
    const event = new NextFetchEvent({
      request: makeReq('/i'),
      page: '/',
      context: { waitUntil },
    });
    proxy(makeReq('/i'), event);
    expect(fetchSpy).not.toHaveBeenCalled();
    proxy(makeReq('/I/BETA-AB12-CD34'), event);
    expect(waitUntil).toHaveBeenCalledOnce();
    expect(fetchSpy).toHaveBeenCalledWith(
      expect.stringMatching(/\/v1\/auth\/scan-code$/),
      expect.objectContaining({
        body: JSON.stringify({ code: 'BETA-AB12-CD34' }),
      }),
    );
    vi.unstubAllGlobals();
  });
});

describe('proxy — invite short link, invite-only', () => {
  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_PUBLIC_BROWSE', 'false');
  });

  const location = async (path: string) => {
    const { inviteShortLinkRedirect } = await import('./proxy');
    return redirectLocation(inviteShortLinkRedirect(makeReq(path)));
  };

  it("sends a poster's all-caps QR link to the invite screen with the code", async () => {
    expect(await location('/I/BETA-AB12-CD34')).toBe(
      'http://localhost/auth/code?code=BETA-AB12-CD34',
    );
  });

  // The invite screen formats and validates `?code=` (formatInviteCodeInput) and
  // redeems only when its button is pressed, so the link passes the segment on.
  it('passes the segment on whatever its case', async () => {
    expect(await location('/i/beta-ab12-cd34/')).toBe(
      'http://localhost/auth/code?code=beta-ab12-cd34',
    );
  });

  it('sends the typed /i to the invite screen with nothing filled', async () => {
    expect(await location('/i')).toBe('http://localhost/auth/code');
    expect(await location('/I/')).toBe('http://localhost/auth/code');
  });

  it('encodes what it passes on and drops a malformed escape', async () => {
    expect(await location('/i/%3Cscript%3E')).toBe(
      'http://localhost/auth/code?code=%3Cscript%3E',
    );
    expect(await location('/i/%E0%A4%A')).toBe('http://localhost/auth/code');
  });

  it('caps the length it passes on', async () => {
    const long = 'A'.repeat(100);
    const target = new URL((await location(`/i/${long}`)) ?? '');
    expect(target.searchParams.get('code')).toHaveLength(32);
  });

  it('leaves other paths that start with i alone', async () => {
    const { inviteShortLinkRedirect } = await import('./proxy');
    expect(inviteShortLinkRedirect(makeReq('/items'))).toBeUndefined();
    expect(inviteShortLinkRedirect(makeReq('/i/a/b'))).toBeUndefined();
  });

  it('keeps /i free of app routes, since the link answers before routing', () => {
    const appDir = join(import.meta.dirname, 'app');
    const segments = readdirSync(appDir).map((name) => name.toLowerCase());
    expect(segments).not.toContain('i');
  });
});

describe('proxy — a new account owes the tour (onboarding required)', () => {
  const NEW = Date.parse('2026-12-01T12:00:00Z');
  const OLD = Date.parse('2026-11-01T12:00:00Z');

  const signedIn = (sessionClaims: unknown) =>
    Object.assign(async () => ({ userId: 'user_new', sessionClaims }), {
      protect: vi.fn(async () => {}),
    });

  it('sends a new account with no stamp to the tour, keeping where it was going', async () => {
    const { middlewareHandler } = await import('./proxy');
    const result = await middlewareHandler(
      signedIn({ created_at: NEW, metadata: { role: 'user' } }),
      new NextRequest('http://localhost/events/e1?tab=prices'),
    );
    const location = new URL(redirectLocation(result) ?? '');
    expect(location.pathname).toBe('/onboarding');
    expect(location.searchParams.get('return')).toBe('/events/e1?tab=prices');
  });

  it('lets a new account through once the tour is stamped', async () => {
    const { middlewareHandler } = await import('./proxy');
    const result = await middlewareHandler(
      signedIn({
        created_at: NEW,
        metadata: { onboardedAt: '2026-12-01T12:05:00.000Z' },
      }),
      new NextRequest('http://localhost/events'),
    );
    expect(result).toBeUndefined();
  });

  it('lets a new account through on a browser whose tour cookie names it', async () => {
    const { middlewareHandler } = await import('./proxy');
    const result = await middlewareHandler(
      signedIn({ created_at: NEW }),
      new NextRequest('http://localhost/events', {
        headers: { cookie: 'cc_onboarded=user_new' },
      }),
    );
    expect(result).toBeUndefined();
  });

  it('still sends a new account to the tour when the cookie names another account', async () => {
    const { middlewareHandler } = await import('./proxy');
    const result = await middlewareHandler(
      signedIn({ created_at: NEW }),
      new NextRequest('http://localhost/events', {
        headers: { cookie: 'cc_onboarded=user_other' },
      }),
    );
    expect(new URL(redirectLocation(result) ?? '').pathname).toBe(
      '/onboarding',
    );
  });

  it('never redirects a non-page request (a Server Action POST)', async () => {
    const { middlewareHandler } = await import('./proxy');
    const result = await middlewareHandler(
      signedIn({ created_at: NEW }),
      new NextRequest('http://localhost/events', { method: 'POST' }),
    );
    expect(result).toBeUndefined();
  });

  it('never redirects a router prefetch (the Skip link prefetches its target)', async () => {
    const { middlewareHandler } = await import('./proxy');
    const result = await middlewareHandler(
      signedIn({ created_at: NEW }),
      new NextRequest('http://localhost/events', {
        headers: { 'next-router-prefetch': '1', rsc: '1' },
      }),
    );
    expect(result).toBeUndefined();
  });

  it('never answers a subresource (an image or font) with the tour', async () => {
    const { middlewareHandler } = await import('./proxy');
    for (const dest of ['image', 'font']) {
      const result = await middlewareHandler(
        signedIn({ created_at: NEW }),
        new NextRequest('http://localhost/apple-icon', {
          headers: { 'sec-fetch-dest': dest },
        }),
      );
      expect(result).toBeUndefined();
    }
  });

  // Lane 9d finding 3: a client-side navigation's RSC fetch, and the admin
  // console, are never answered with the tour.
  it('never redirects an RSC fetch', async () => {
    const { middlewareHandler } = await import('./proxy');
    const result = await middlewareHandler(
      signedIn({ created_at: NEW }),
      new NextRequest('http://localhost/events?_rsc=abc12', {
        headers: { rsc: '1', 'sec-fetch-dest': 'empty' },
      }),
    );
    expect(result).toBeUndefined();
  });

  // The `_rsc` query alone is not an RSC fetch: anyone can type it onto a URL,
  // and the page load that follows must still go to the tour.
  it('still sends a page load carrying only the _rsc query to the tour', async () => {
    const { middlewareHandler } = await import('./proxy');
    const result = await middlewareHandler(
      signedIn({ created_at: NEW }),
      new NextRequest('http://localhost/events?_rsc=abc12', {
        headers: { 'sec-fetch-dest': 'document' },
      }),
    );
    expect(result?.headers.get('location')).toContain('/onboarding');
  });

  it('never sends an admin route to the tour', async () => {
    const { middlewareHandler } = await import('./proxy');
    for (const path of ['/admin', '/admin/venues']) {
      const result = await middlewareHandler(
        signedIn({ created_at: NEW, metadata: { role: 'admin' } }),
        new NextRequest(`http://localhost${path}`),
      );
      expect(result?.headers.get('location') ?? '').not.toContain(
        '/onboarding',
      );
    }
  });

  it('still sends a page load or a plain fetch to the tour', async () => {
    const { middlewareHandler } = await import('./proxy');
    for (const dest of ['document', 'empty']) {
      const result = await middlewareHandler(
        signedIn({ created_at: NEW }),
        new NextRequest('http://localhost/events', {
          headers: { 'sec-fetch-dest': dest },
        }),
      );
      expect(new URL(redirectLocation(result) ?? '').pathname).toBe(
        '/onboarding',
      );
    }
  });

  it('exempts the tour and its sub-paths only, not a look-alike path', async () => {
    const { middlewareHandler } = await import('./proxy');
    const tour = await middlewareHandler(
      signedIn({ created_at: NEW }),
      new NextRequest('http://localhost/onboarding/step'),
    );
    expect(tour).toBeUndefined();
    // A look-alike top-level path is an unknown route and 404s before the
    // tour check runs, so the matcher is checked directly.
    const { isOnboardingExempt } = await import('./proxy');
    expect(
      isOnboardingExempt(new NextRequest('http://localhost/onboarding')),
    ).toBe(true);
    expect(
      isOnboardingExempt(new NextRequest('http://localhost/onboarding/step')),
    ).toBe(true);
    expect(
      isOnboardingExempt(new NextRequest('http://localhost/onboardingxyz')),
    ).toBe(false);
  });

  it('never forces an account created before the cutoff', async () => {
    const { middlewareHandler } = await import('./proxy');
    const result = await middlewareHandler(
      signedIn({ created_at: OLD, metadata: {} }),
      new NextRequest('http://localhost/events'),
    );
    expect(result).toBeUndefined();
  });

  it.each([
    ['no created_at claim (template not edited yet)', { metadata: {} }],
    ['no claims at all', undefined],
    ['a created_at that is not a number', { created_at: '1764590400000' }],
  ])('does not force with %s', async (_label, claims) => {
    const { middlewareHandler } = await import('./proxy');
    const result = await middlewareHandler(
      signedIn(claims),
      new NextRequest('http://localhost/events'),
    );
    expect(result).toBeUndefined();
  });

  it.each([
    '/onboarding',
    '/onboarding?return=/events',
    '/auth/complete',
    '/legal/privacy',
    '/bot',
    '/~offline',
    '/api/error-report',
  ])('does not send an owed account away from %s', async (path) => {
    const { middlewareHandler } = await import('./proxy');
    const result = await middlewareHandler(
      signedIn({ created_at: NEW }),
      new NextRequest(`http://localhost${path}`),
    );
    expect(result).toBeUndefined();
  });
});
