import { Hono } from 'hono';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  rateLimit: { allowed: true, retryAfterMs: 0 },
  calls: [] as unknown[][],
}));

// A signed-in caller is stood in by a header, so no Clerk verify runs here.
vi.mock('@hono/clerk-auth', () => ({
  getAuth: (ctx: { req: { header: (name: string) => string | undefined } }) => {
    const userId = ctx.req.header('x-test-user');
    return userId ? { userId } : null;
  },
}));

vi.mock('../lib/rate-limit.js', () => ({
  checkRateLimit: (...args: unknown[]) => {
    state.calls.push(args);
    return Promise.resolve(state.rateLimit);
  },
}));

const { publicReadLimit, PUBLIC_READ_LIMITS, RATE_LIMITED_ERROR } =
  await import('./public-read-limit.js');

const SECRET = 'test-internal-secret';

const app = new Hono();
app.get('/list', publicReadLimit('list'), (ctx) => ctx.text('ok'));
app.get('/search', publicReadLimit('search'), (ctx) => ctx.text('ok'));
app.get('/detail', publicReadLimit('detail'), (ctx) => ctx.text('ok'));
app.get(
  '/events',
  publicReadLimit((ctx) => (ctx.req.query('search') ? 'search' : 'list')),
  (ctx) => ctx.text('ok'),
);

const get = (path: string, headers: Record<string, string> = {}) =>
  app.request(path, { headers });

describe('publicReadLimit', () => {
  beforeEach(() => {
    state.rateLimit = { allowed: true, retryAfterMs: 0 };
    state.calls = [];
    vi.stubEnv('INTERNAL_API_SECRET', SECRET);
    vi.stubEnv('VERCEL', '1');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('counts an anonymous read against its tier and IP, failing open on a store error', async () => {
    const res = await get('/list', { 'x-vercel-forwarded-for': '203.0.113.7' });
    expect(res.status).toBe(200);
    expect(state.calls).toEqual([
      [
        'public-read:list:203.0.113.7',
        PUBLIC_READ_LIMITS.list.max,
        PUBLIC_READ_LIMITS.list.windowMs,
        { onStoreError: 'allow' },
      ],
    ]);
  });

  it('keeps search and list in separate buckets', async () => {
    await get('/search', { 'x-vercel-forwarded-for': '203.0.113.7' });
    await get('/list', { 'x-vercel-forwarded-for': '203.0.113.7' });
    expect(state.calls.map((call) => call[0])).toEqual([
      'public-read:search:203.0.113.7',
      'public-read:list:203.0.113.7',
    ]);
    expect(state.calls[0]?.[1]).toBe(PUBLIC_READ_LIMITS.search.max);
  });

  it('gives detail reads their own, looser bucket', async () => {
    await get('/detail', { 'x-vercel-forwarded-for': '203.0.113.7' });
    expect(state.calls[0]?.[0]).toBe('public-read:detail:203.0.113.7');
    expect(state.calls[0]?.[1]).toBe(PUBLIC_READ_LIMITS.detail.max);
    expect(PUBLIC_READ_LIMITS.detail.max).toBeGreaterThan(
      PUBLIC_READ_LIMITS.list.max,
    );
  });

  it('holds the whole-catalog sitemap read to the tightest bucket', () => {
    const others = [
      PUBLIC_READ_LIMITS.search,
      PUBLIC_READ_LIMITS.list,
      PUBLIC_READ_LIMITS.detail,
    ];
    for (const tier of others) {
      expect(PUBLIC_READ_LIMITS.sitemap.max).toBeLessThan(tier.max);
    }
  });

  it('keys a signed-in caller by user, so people sharing an address keep their own budgets', async () => {
    await get('/search', {
      'x-vercel-forwarded-for': '203.0.113.7',
      'x-test-user': 'user_a',
    });
    await get('/search', {
      'x-vercel-forwarded-for': '203.0.113.7',
      'x-test-user': 'user_b',
    });
    expect(state.calls.map((call) => call[0])).toEqual([
      'public-read:search:user:user_a',
      'public-read:search:user:user_b',
    ]);
  });

  it('picks the tier per request when given a function', async () => {
    await get('/events?search=wolf', {
      'x-vercel-forwarded-for': '203.0.113.7',
    });
    await get('/events?genre=rock', {
      'x-vercel-forwarded-for': '203.0.113.7',
    });
    expect(state.calls.map((call) => call[0])).toEqual([
      'public-read:search:203.0.113.7',
      'public-read:list:203.0.113.7',
    ]);
  });

  it('answers 429 with Retry-After in whole seconds, at least 1, when over the limit', async () => {
    state.rateLimit = { allowed: false, retryAfterMs: 1_200 };
    const res = await get('/search', {
      'x-vercel-forwarded-for': '203.0.113.7',
    });
    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toBe('2');
    expect(await res.json()).toEqual({
      success: false,
      error: RATE_LIMITED_ERROR,
    });

    state.rateLimit = { allowed: false, retryAfterMs: 0 };
    const floor = await get('/search');
    expect(floor.headers.get('Retry-After')).toBe('1');
  });

  it('exempts the web server: the service key or the catalog-read key skips the limiter', async () => {
    state.rateLimit = { allowed: false, retryAfterMs: 60_000 };
    expect((await get('/search', { 'x-service-key': SECRET })).status).toBe(
      200,
    );
    expect(
      (await get('/search', { 'x-catalog-read-key': SECRET })).status,
    ).toBe(200);
    expect(state.calls).toEqual([]);
  });

  it('does not exempt a wrong key, or any key when the secret is unset', async () => {
    state.rateLimit = { allowed: false, retryAfterMs: 60_000 };
    expect(
      (await get('/search', { 'x-catalog-read-key': 'not-the-secret' })).status,
    ).toBe(429);
    vi.stubEnv('INTERNAL_API_SECRET', '');
    expect((await get('/search', { 'x-catalog-read-key': '' })).status).toBe(
      429,
    );
    expect((await get('/search', { 'x-service-key': '' })).status).toBe(429);
    expect(state.calls).toHaveLength(3);
  });
});
