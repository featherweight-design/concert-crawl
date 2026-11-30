// The beta funnel's return path (#1226, gate (b)).
//
// A visitor who arrives at a crew link with no account is bounced to the beta
// code screen, and Clerk's own screens sit between that and the finished
// account. A query param cannot cross them; a second signed cookie can. This
// suite walks the two halves that carry it — the code action writes the
// cookie, and the /auth/complete Server Action spends it — so the four edits
// are not plumbing nobody exercises. The middleware's first hop has its own
// suite in src/proxy.test.ts.
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('server-only', () => ({}));

const { cookieStore, deletePaths, redirectCalls, authState, requestHeaders } =
  vi.hoisted(() => {
    const cookies = new Map<string, string>();
    const deletes = new Map<string, string | undefined>();
    const redirects: string[] = [];
    const auth: { userId: string | null } = { userId: 'user_new_arrival' };
    const incoming = new Map<string, string>();
    return {
      cookieStore: cookies,
      deletePaths: deletes,
      redirectCalls: redirects,
      authState: auth,
      requestHeaders: incoming,
    };
  });

vi.mock('next/headers', () => ({
  headers: async () => ({
    get: (name: string) => requestHeaders.get(name.toLowerCase()) ?? null,
  }),
  cookies: async () => ({
    get: (name: string) => {
      const value = cookieStore.get(name);
      return value === undefined ? undefined : { name, value };
    },
    set: (name: string, value: string) => {
      cookieStore.set(name, value);
    },
    // Records the path each clear names: a clear on another path than the
    // cookie's own leaves the browser's copy in place.
    delete: (target: string | { name: string; path?: string }) => {
      const name = typeof target === 'string' ? target : target.name;
      deletePaths.set(
        name,
        typeof target === 'string' ? undefined : target.path,
      );
      cookieStore.delete(name);
    },
  }),
}));

// The real one throws to unwind the render; mirroring that keeps the call
// sites honest about being terminal.
vi.mock('next/navigation', () => ({
  redirect: (target: string) => {
    redirectCalls.push(target);
    throw new Error(`NEXT_REDIRECT:${target}`);
  },
}));

vi.mock('@clerk/nextjs/server', () => ({
  auth: async () => ({
    userId: authState.userId,
    getToken: async () => 'test-token',
  }),
}));

import { validateAndSetInviteCode } from './code/actions';
import { completeSignup } from './complete/actions';
import CompletePage from './complete/page';
import {
  INVITE_COOKIE_NAME,
  RETURN_PATH_COOKIE_NAME,
  signInviteCookie,
} from '@/lib/invite-cookie';

const SECRET = 'test-secret-32-bytes-minimum-len';
const CODE = 'BETA-AB12-CD34';
const CREW_LINK = '/crew/join/abc123XYZ_-0';

/**
 * Runs the /auth/complete hand-off the way its page does, with the page's
 * `?return=` param, and returns where it was sent. Every clear it made must
 * name the cookie's own path, or the browser keeps the original.
 */
const completePage = async (
  searchParams: Record<string, string> = {},
): Promise<string> => {
  const before = redirectCalls.length;
  // Only this hand-off's clears: the code action clears by name alone.
  deletePaths.clear();
  await expect(completeSignup(searchParams.return ?? null)).rejects.toThrow(
    /NEXT_REDIRECT/,
  );
  for (const path of deletePaths.values()) expect(path).toBe('/');
  const location = redirectCalls[before];
  if (!location) throw new Error('expected a redirect');
  // Relative: the host never comes from the request.
  expect(location.startsWith('/')).toBe(true);
  const parsed = new URL(location, 'https://placeholder.invalid');
  return `${parsed.pathname}${parsed.search}`;
};

/**
 * Where /auth/complete now sends a finished signup: into the tour, with the
 * destination riding along for its finish CTA to spend. Built here rather than
 * written out per case so the encoding is asserted in one place.
 */
const tourTo = (destination: string): string =>
  `/onboarding?${new URLSearchParams({ return: destination }).toString()}`;

/** Both entry points redirect, which throws. */
const runToRedirect = async (work: () => Promise<unknown>): Promise<string> => {
  const before = redirectCalls.length;
  await expect(work()).rejects.toThrow(/NEXT_REDIRECT/);
  const target = redirectCalls[before];
  if (!target) throw new Error('expected a redirect');
  return target;
};

beforeEach(() => {
  cookieStore.clear();
  deletePaths.clear();
  requestHeaders.clear();
  redirectCalls.length = 0;
  authState.userId = 'user_new_arrival';
  vi.stubEnv('INVITE_COOKIE_SECRET', SECRET);
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('{}', { status: 200 })),
  );
});

describe('the beta funnel carries a crew link across Clerk', () => {
  it('lands the visitor back on the link rather than on /events', async () => {
    const toSignUp = await runToRedirect(() =>
      validateAndSetInviteCode(CODE, CREW_LINK),
    );
    // The code screen hands off to sign-up; the tour comes after the account
    // exists, because every step past the genre picker reads as that user.
    expect(toSignUp).toBe('/sign-up');
    expect(cookieStore.has(RETURN_PATH_COOKIE_NAME)).toBe(true);
    // The signed cookie is opaque, so the raw path is not sitting in it in the
    // clear-and-editable sense the query param was.
    expect(cookieStore.get(RETURN_PATH_COOKIE_NAME)).not.toBe(CREW_LINK);

    const landing = await completePage();
    expect(landing).toBe(tourTo(CREW_LINK));
    // A return path is spent once — a later visit must not replay it.
    expect(cookieStore.has(RETURN_PATH_COOKIE_NAME)).toBe(false);
  });

  it('carries a link whose query holds an escape the path rules cannot resolve', async () => {
    // `%25` decodes to a bare `%`, which the next decode pass throws on. Only
    // the part before the `?` decides where the value points, so the query is
    // not put through that pass and a legitimate link survives.
    const withQuery = `${CREW_LINK}?ref=50%25`;

    await runToRedirect(() => validateAndSetInviteCode(CODE, withQuery));
    expect(cookieStore.has(RETURN_PATH_COOKIE_NAME)).toBe(true);

    const landing = await completePage();
    expect(landing).toBe(tourTo(withQuery));
  });

  // The query is never decoded here, so an encoded newline in one has to be
  // read in its encoded form or it is accepted by default — and downstream
  // consumers of a redirect target do decode. `%25` is the escape for `%`, so
  // each extra layer is another attempt at the same hiding place.
  it.each(['?x=%0Aevil', '?x=%0Devil', '?x=%250Aevil', '#%0Aevil'])(
    'refuses a link whose suffix %s hides a newline',
    async (suffix) => {
      await runToRedirect(() =>
        validateAndSetInviteCode(CODE, `${CREW_LINK}${suffix}`),
      );
      expect(cookieStore.has(RETURN_PATH_COOKIE_NAME)).toBe(false);
    },
  );

  it('refuses a link too long to survive the cookie it would be signed into', async () => {
    // A browser drops a cookie whose serialisation passes ~4096 bytes, so an
    // unbounded path breaks the funnel for the visitor carrying it rather
    // than being caught anywhere.
    const overlong = `${CREW_LINK}?ref=${'a'.repeat(512)}`;

    await runToRedirect(() => validateAndSetInviteCode(CODE, overlong));
    expect(cookieStore.has(RETURN_PATH_COOKIE_NAME)).toBe(false);
  });

  it('still reads the path through a hostile query', async () => {
    await runToRedirect(() =>
      validateAndSetInviteCode(CODE, '//evil.com?ref=/crew/join/abc'),
    );
    expect(cookieStore.has(RETURN_PATH_COOKIE_NAME)).toBe(false);
  });

  it('leaves a front-door arrival on /events', async () => {
    await runToRedirect(() => validateAndSetInviteCode(CODE));
    expect(cookieStore.has(RETURN_PATH_COOKIE_NAME)).toBe(false);

    const landing = await completePage();
    expect(landing).toBe(tourTo('/events'));
  });

  it.each([
    '//evil.com',
    '/\\evil.com',
    'https://evil.com',
    // Same-origin by every other measure, but the value ends up in a `Location`
    // header, where a decoded newline is response splitting. `/%0Aevil` only
    // reveals itself on the second decode pass.
    '/\nevil',
    '/%0Aevil',
    '/events',
  ])('writes no return-path cookie for %s', async (hostile) => {
    await runToRedirect(() => validateAndSetInviteCode(CODE, hostile));
    expect(cookieStore.has(RETURN_PATH_COOKIE_NAME)).toBe(false);
  });

  it('clears a cookie left behind by an abandoned earlier attempt', async () => {
    // A first trip started at a crew link and was never finished, so its
    // cookie outlives it. A later trip with nowhere to go must not inherit it.
    cookieStore.set(
      RETURN_PATH_COOKIE_NAME,
      signInviteCookie(CREW_LINK, SECRET),
    );

    await runToRedirect(() => validateAndSetInviteCode(CODE));
    expect(cookieStore.has(RETURN_PATH_COOKIE_NAME)).toBe(false);

    const landing = await completePage();
    expect(landing).toBe(tourTo('/events'));
  });

  it.each(['//evil.com', '/\\evil.com', 'https://evil.com', '/%0Aevil'])(
    're-sanitises a hostile cookie value %s on read',
    async (hostile) => {
      // Signed with the real secret: the signature proves we wrote it, which is
      // exactly why signing alone is not enough. A redirect target read from a
      // cookie is still a redirect target.
      cookieStore.set(
        RETURN_PATH_COOKIE_NAME,
        signInviteCookie(hostile, SECRET),
      );

      const landing = await completePage();
      expect(landing).toBe(tourTo('/events'));
    },
  );

  it('clears a present-but-empty cookie rather than reprocessing it forever', async () => {
    // `Cookie: invite_return_path=` is a cookie whose value is the empty
    // string. Keying the clear off the value being truthy leaves it in place
    // on every subsequent visit.
    cookieStore.set(RETURN_PATH_COOKIE_NAME, '');

    const landing = await completePage();
    expect(landing).toBe(tourTo('/events'));
    expect(cookieStore.has(RETURN_PATH_COOKIE_NAME)).toBe(false);
  });

  it('ignores a forged cookie and clears it', async () => {
    cookieStore.set(RETURN_PATH_COOKIE_NAME, 'forged.payload');

    const landing = await completePage();
    expect(landing).toBe(tourTo('/events'));
    expect(cookieStore.has(RETURN_PATH_COOKIE_NAME)).toBe(false);
  });

  it('lands a launched signup back on the shared show', async () => {
    // No invite step once /sign-up is public, so nothing writes the cookie and
    // the destination arrives as a param forwarded by the sign-up page.
    const landing = await completePage({
      return: '/e/11111111-1111-4111-8111-111111111111',
    });
    expect(landing).toBe(tourTo('/e/11111111-1111-4111-8111-111111111111'));
  });

  it.each(['//evil.com', '/\\evil.com', 'https://evil.com', '/%0Aevil'])(
    'sends a hostile return param %s to the fallback',
    async (hostile) => {
      const landing = await completePage({ return: hostile });
      expect(landing).toBe(tourTo('/events'));
    },
  );

  it('lets the signed cookie outrank the return param', async () => {
    // An invite link is a stronger claim on where someone was headed than a
    // param anyone can append to /sign-up.
    cookieStore.set(
      RETURN_PATH_COOKIE_NAME,
      signInviteCookie(CREW_LINK, SECRET),
    );

    const landing = await completePage({ return: '/e/abc' });
    expect(landing).toBe(tourTo(CREW_LINK));
  });

  it('does not wrap a destination that is already the tour', async () => {
    // The signed-out Watch and Follow buttons target the tour themselves,
    // intent and label attached. Wrapping that in a second `?return=` walks
    // the visitor through all eight steps twice before the watch is replayed.
    const pendingWatch =
      '/onboarding?intent=watch%3A11111111-1111-4111-8111-111111111111&return=%2Fe%2Fabc&label=Geese';

    const landing = await completePage({ return: pendingWatch });
    expect(landing).toBe(pendingWatch);
  });

  it('treats a return argument that is not a string as no param', async () => {
    // An action's arguments are whatever the caller posts, not the page's own.
    const before = redirectCalls.length;
    await expect(completeSignup({ toString: () => '/e/abc' })).rejects.toThrow(
      /NEXT_REDIRECT/,
    );
    expect(redirectCalls[before]).toBe(tourTo('/events'));
  });

  it("still wraps a route that merely starts with the tour's name", async () => {
    const landing = await completePage({ return: '/onboardingxyz' });
    expect(landing).toBe(tourTo('/onboardingxyz'));
  });

  it.each(['premium', 'founder', 'platinum'])(
    'drops a stored ?tier=%s link rather than forwarding it',
    async (tier) => {
      // The tier picker is retired (the app is free), so nothing reads the
      // param; it must not ride into the `Location` header either.
      const landing = await completePage({ return: '/e/abc', tier });
      expect(landing).toBe(tourTo('/e/abc'));
    },
  );

  it('still redeems the beta code on the way through', async () => {
    cookieStore.set(INVITE_COOKIE_NAME, signInviteCookie(CODE, SECRET));
    cookieStore.set(
      RETURN_PATH_COOKIE_NAME,
      signInviteCookie(CREW_LINK, SECRET),
    );

    const landing = await completePage();

    expect(landing).toBe(tourTo(CREW_LINK));
    expect(cookieStore.has(INVITE_COOKIE_NAME)).toBe(false);
    expect(vi.mocked(fetch)).toHaveBeenCalledWith(
      expect.stringContaining('/v1/auth/redeem-code'),
      expect.objectContaining({ method: 'POST' }),
    );
  });
});

// CONCERT-CRAWL-WEB-E: as a Server Component page, the first cookie clear
// threw ("Cookies can only be modified in a Server Action or Route Handler")
// after the code had already been redeemed, so every invited sign-up ended on
// the error screen and a retry met a spent code.
describe('/auth/complete clears its cookies in a Server Action', () => {
  it('redeems in a Server Action, which may modify cookies', () => {
    expect(
      existsSync(
        fileURLToPath(new URL('./complete/route.ts', import.meta.url)),
      ),
    ).toBe(false);
    expect(typeof completeSignup).toBe('function');
  });

  it('clears both cookies on their own path after a redeem', async () => {
    cookieStore.set(INVITE_COOKIE_NAME, signInviteCookie(CODE, SECRET));
    cookieStore.set(
      RETURN_PATH_COOKIE_NAME,
      signInviteCookie(CREW_LINK, SECRET),
    );

    await completePage();

    expect([...deletePaths.keys()]).toEqual(
      expect.arrayContaining([INVITE_COOKIE_NAME, RETURN_PATH_COOKIE_NAME]),
    );
  });

  it('still lands a retry whose code was already redeemed', async () => {
    // "Try again" after the first pass redeemed the code: the API answers 409,
    // which is a definitive answer, so the visitor goes on rather than being
    // stranded on a used code.
    vi.mocked(fetch).mockResolvedValueOnce(new Response('{}', { status: 409 }));
    cookieStore.set(INVITE_COOKIE_NAME, signInviteCookie(CODE, SECRET));
    cookieStore.set(
      RETURN_PATH_COOKIE_NAME,
      signInviteCookie(CREW_LINK, SECRET),
    );

    const landing = await completePage();

    expect(landing).toBe(tourTo(CREW_LINK));
    expect(cookieStore.has(INVITE_COOKIE_NAME)).toBe(false);
    expect(cookieStore.has(RETURN_PATH_COOKIE_NAME)).toBe(false);
  });

  it('keeps the invite cookie for a retry when the API fails', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response('{}', { status: 500 }));
    cookieStore.set(INVITE_COOKIE_NAME, signInviteCookie(CODE, SECRET));

    const landing = await completePage();

    expect(landing).toBe(tourTo('/events'));
    expect(cookieStore.has(INVITE_COOKIE_NAME)).toBe(true);
  });

  it('sends a signed-out visitor to sign in without touching cookies', async () => {
    authState.userId = null;
    cookieStore.set(INVITE_COOKIE_NAME, signInviteCookie(CODE, SECRET));

    const landing = await completePage();

    expect(landing).toBe('/sign-in');
    expect(cookieStore.has(INVITE_COOKIE_NAME)).toBe(true);
    expect(vi.mocked(fetch)).not.toHaveBeenCalled();
  });
});

// Lane 9d finding 7: /auth/complete was a GET Route Handler that redeemed the
// invite, so a prefetch of the URL in the visitor's own signed-in browser
// spent their code before they got there. A GET of the page now
// only renders; the redeem waits for the page's script to call the action.
describe('/auth/complete has no GET side effect', () => {
  it('renders without redeeming, redirecting or touching cookies', async () => {
    cookieStore.set(INVITE_COOKIE_NAME, signInviteCookie(CODE, SECRET));
    cookieStore.set(
      RETURN_PATH_COOKIE_NAME,
      signInviteCookie(CREW_LINK, SECRET),
    );

    const page = await CompletePage({
      searchParams: Promise.resolve({ return: '/e/abc' }),
    });

    expect(page).toBeTruthy();
    expect(vi.mocked(fetch)).not.toHaveBeenCalled();
    expect(redirectCalls).toEqual([]);
    expect(deletePaths.size).toBe(0);
    expect(cookieStore.has(INVITE_COOKIE_NAME)).toBe(true);
    expect(cookieStore.has(RETURN_PATH_COOKIE_NAME)).toBe(true);
  });
});

describe('the code screen accepts both code shapes (admin 5b custom codes)', () => {
  const sentCode = (): unknown => {
    const init = vi.mocked(fetch).mock.calls[0]?.[1];
    return JSON.parse(String(init?.body)).code;
  };

  it('sends a custom code uppercased', async () => {
    await runToRedirect(() => validateAndSetInviteCode('redRocks'));
    expect(sentCode()).toBe('REDROCKS');
  });

  it('still sends a generated code, typed in lower case', async () => {
    await runToRedirect(() => validateAndSetInviteCode(CODE.toLowerCase()));
    expect(sentCode()).toBe(CODE);
  });

  it('refuses a value that is neither shape without calling the API', async () => {
    expect(await validateAndSetInviteCode('RED-ROCKS')).toEqual({
      ok: false,
      error: 'invalid_format',
    });
    expect(vi.mocked(fetch)).not.toHaveBeenCalled();
  });
});

// The action calls the API from the web function, so without help the API
// sees one IP for every visitor and its miss limit becomes a shared bucket.
describe('the code screen forwards the visitor IP to the miss limit', () => {
  const SERVICE_KEY = 'test-internal-secret';

  const sentHeaders = (): Record<string, string> => {
    const init = vi.mocked(fetch).mock.calls[0]?.[1];
    return Object.fromEntries(new Headers(init?.headers).entries());
  };

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('sends the visitor IP and the service key when the secret is set', async () => {
    vi.stubEnv('INTERNAL_API_SECRET', SERVICE_KEY);
    requestHeaders.set('x-vercel-forwarded-for', '198.51.100.7');
    requestHeaders.set('x-real-ip', '198.51.100.7');
    requestHeaders.set('x-forwarded-for', '203.0.113.9, 10.0.0.1');

    await runToRedirect(() => validateAndSetInviteCode(CODE));

    const sent = sentHeaders();
    expect(sent['x-client-ip']).toBe('198.51.100.7');
    expect(sent['x-service-key']).toBe(SERVICE_KEY);
  });

  it('prefers x-real-ip over x-forwarded-for when x-vercel-forwarded-for is absent', async () => {
    vi.stubEnv('INTERNAL_API_SECRET', SERVICE_KEY);
    requestHeaders.set('x-real-ip', '198.51.100.8');
    requestHeaders.set('x-forwarded-for', '203.0.113.9');

    await runToRedirect(() => validateAndSetInviteCode(CODE));

    expect(sentHeaders()['x-client-ip']).toBe('198.51.100.8');
  });

  it('falls back to the first x-forwarded-for hop', async () => {
    vi.stubEnv('INTERNAL_API_SECRET', SERVICE_KEY);
    requestHeaders.set('x-forwarded-for', ' 203.0.113.9 , 10.0.0.1');

    await runToRedirect(() => validateAndSetInviteCode(CODE));

    expect(sentHeaders()['x-client-ip']).toBe('203.0.113.9');
  });

  it('sends neither header when the secret is unset', async () => {
    vi.stubEnv('INTERNAL_API_SECRET', undefined);
    requestHeaders.set('x-vercel-forwarded-for', '198.51.100.7');

    await runToRedirect(() => validateAndSetInviteCode(CODE));

    const sent = sentHeaders();
    expect(sent).not.toHaveProperty('x-client-ip');
    expect(sent).not.toHaveProperty('x-service-key');
  });
});
