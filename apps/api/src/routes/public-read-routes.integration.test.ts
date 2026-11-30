/**
 * Route-level wiring for the public read limiter and the search statement
 * timeout: which tier each public route counts against, and that a cancelled
 * search answers 503. The limiter itself is covered in
 * middleware/public-read-limit.test.ts and the timeout helper in
 * lib/statement-timeout.integration.test.ts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  keys: [] as string[],
  timeOut: false,
}));

vi.mock('@hono/clerk-auth', () => ({
  clerkMiddleware: () => async (_ctx: unknown, next: () => Promise<void>) =>
    next(),
  getAuth: () => null,
}));

vi.mock('../lib/rate-limit.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/rate-limit.js')>()),
  checkRateLimit: (key: string) => {
    state.keys.push(key);
    return Promise.resolve({ allowed: true, retryAfterMs: 0 });
  },
}));

// When a test says so, every timed search is cancelled the way Postgres
// cancels one: an error carrying SQLSTATE 57014.
vi.mock('../lib/statement-timeout.js', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('../lib/statement-timeout.js')>();
  return {
    ...actual,
    withStatementTimeout: (
      ...args: Parameters<typeof actual.withStatementTimeout>
    ) =>
      state.timeOut
        ? Promise.reject(
            Object.assign(new Error('canceling statement'), { code: '57014' }),
          )
        : actual.withStatementTimeout(...args),
  };
});

import { SEARCH_TIMED_OUT_ERROR } from '../lib/statement-timeout.js';
import { createApp } from '../app.js';
import { clearTables } from '../test/helpers/seed.js';

const app = createApp();
const IP = '203.0.113.9';

const tierOf = async (path: string, headers: Record<string, string> = {}) => {
  state.keys = [];
  await app.request(path, {
    headers: { 'x-vercel-forwarded-for': IP, ...headers },
  });
  return state.keys.filter((key) => key.startsWith('public-read:'));
};

describe('public read routes', () => {
  beforeEach(async () => {
    await clearTables();
    state.keys = [];
    state.timeOut = false;
    vi.stubEnv('VERCEL', '1');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('counts an events text search as search, and a blank or absent one as list', async () => {
    expect(await tierOf('/v1/events?search=wolf')).toEqual([
      `public-read:search:${IP}`,
    ]);
    expect(await tierOf('/v1/events?search=%20%20')).toEqual([
      `public-read:list:${IP}`,
    ]);
    expect(await tierOf('/v1/events')).toEqual([`public-read:list:${IP}`]);
  });

  it('puts each public read route in its tier', async () => {
    expect(await tierOf('/v1/search/artists?q=wolf')).toEqual([
      `public-read:search:${IP}`,
    ]);
    expect(await tierOf('/v1/search/popular')).toEqual([
      `public-read:list:${IP}`,
    ]);
    expect(await tierOf('/v1/venues')).toEqual([`public-read:list:${IP}`]);
    expect(await tierOf('/v1/catalog/sitemap')).toEqual([
      `public-read:sitemap:${IP}`,
    ]);
    expect(await tierOf('/v1/venues/no-such-venue')).toEqual([
      `public-read:detail:${IP}`,
    ]);
    expect(await tierOf('/v1/artists/no-such-artist')).toEqual([
      `public-read:detail:${IP}`,
    ]);
    expect(
      await tierOf('/v1/events/00000000-0000-0000-0000-000000000000'),
    ).toEqual([`public-read:detail:${IP}`]);
  });

  it('puts the per-show, artist info, catalog and flag reads in their tiers', async () => {
    const show = '00000000-0000-0000-0000-000000000000';
    expect(await tierOf(`/v1/events/${show}/reports`)).toEqual([
      `public-read:detail:${IP}`,
    ]);
    expect(await tierOf(`/v1/events/${show}/price-submissions`)).toEqual([
      `public-read:detail:${IP}`,
    ]);
    expect(await tierOf('/v1/artists/no-such-artist/info')).toEqual([
      `public-read:detail:${IP}`,
    ]);
    expect(await tierOf('/v1/catalog/generation')).toEqual([
      `public-read:list:${IP}`,
    ]);
    expect(await tierOf('/v1/flags')).toEqual([`public-read:list:${IP}`]);
  });

  it("counts none of them for the web server's own reads", async () => {
    vi.stubEnv('INTERNAL_API_SECRET', 'own-server-secret');
    const show = '00000000-0000-0000-0000-000000000000';
    for (const path of [
      `/v1/events/${show}/reports`,
      `/v1/events/${show}/price-submissions`,
      '/v1/artists/no-such-artist/info',
      '/v1/catalog/generation',
      '/v1/flags',
    ]) {
      expect(
        await tierOf(path, { 'x-catalog-read-key': 'own-server-secret' }),
      ).toEqual([]);
    }
  });

  it('answers 503 when an events text search is cancelled by its timeout', async () => {
    state.timeOut = true;
    const res = await app.request('/v1/events?search=wolf');
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({
      success: false,
      error: SEARCH_TIMED_OUT_ERROR,
    });
  });

  it('answers 503 when an artist search is cancelled by its timeout', async () => {
    state.timeOut = true;
    const res = await app.request('/v1/search/artists?q=wolf');
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({
      success: false,
      error: SEARCH_TIMED_OUT_ERROR,
    });
  });

  it('never applies the timeout to a filter read', async () => {
    state.timeOut = true;
    const res = await app.request('/v1/events');
    expect(res.status).toBe(200);
  });
});
