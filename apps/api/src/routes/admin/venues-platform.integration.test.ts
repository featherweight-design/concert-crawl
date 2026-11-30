import { describe, it, expect, beforeEach, vi } from 'vitest';

const { authState, dispatchMock, crawlDelayMock, lookupMock } = vi.hoisted(
  () => ({
    // Host lookups for the public-address guard: public unless a test says not.
    lookupMock: vi.fn(async () => [{ address: '93.184.216.34', family: 4 }]),
    authState: {
      current: null as {
        userId: string;
        sessionClaims: { metadata?: { role?: string } };
      } | null,
    },
    dispatchMock: vi.fn(),
    // The site's robots.txt Crawl-delay the probe reads; none unless a test
    // says otherwise, and never a network request.
    crawlDelayMock: vi.fn(async (): Promise<number | null> => null),
  }),
);

vi.mock('@concert-crawl/crawler-core/robots', async (importOriginal) => ({
  ...(await importOriginal<
    typeof import('@concert-crawl/crawler-core/robots')
  >()),
  getCrawlDelayMs: crawlDelayMock,
}));

vi.mock('node:dns/promises', () => ({ lookup: lookupMock }));

vi.mock('@hono/clerk-auth', () => ({
  clerkMiddleware: () => async (_c: unknown, next: () => Promise<void>) =>
    next(),
  getAuth: () => authState.current,
}));

// Mock crawler-core's fetchers entry so probe tests never hit the network.
// Only dispatch is replaced — the rest of the module is spread in from the
// real one so the route's `instanceof` checks compare against the real error
// classes. A hand-listed factory silently resolves any export it forgets to
// undefined, which turns `err instanceof Missing` into a 500 (#1184).
vi.mock('@concert-crawl/crawler-core/fetchers', async (importOriginal) => ({
  ...(await importOriginal<
    typeof import('@concert-crawl/crawler-core/fetchers')
  >()),
  dispatch: dispatchMock,
}));

// No real pacing waits: the one test that runs a real adapter would otherwise
// sleep 3-4 s before every request. The floor is pinned in crawler-core.
vi.mock('@concert-crawl/crawler-core/jitter', () => ({
  jitter: vi.fn(() => 0),
}));

import {
  AegSchemaError,
  detailPageFetcher,
} from '@concert-crawl/crawler-core/fetchers';
import { createApp } from '../../app.js';
import { assertPublicHttpUrl } from '../../lib/public-url.js';
import { clearTables, seedVenue } from '../../test/helpers/seed.js';
import { testDb } from '../../test/helpers/db.js';
import { auditLog, venues } from '@concert-crawl/db';
import { desc, eq } from 'drizzle-orm';

const app = createApp();

function setAuth(role: 'admin' | 'sub_admin' | 'user'): void {
  authState.current = {
    userId: 'test-user-1',
    sessionClaims: { metadata: { role } },
  };
}

function clearAuth(): void {
  authState.current = null;
}

async function latestAuditRow(): Promise<
  typeof auditLog.$inferSelect | undefined
> {
  const [row] = await testDb
    .select()
    .from(auditLog)
    .orderBy(desc(auditLog.createdAt))
    .limit(1);
  return row;
}

describe('PATCH /v1/admin/venues/:id — platform routing (#721)', () => {
  beforeEach(async () => {
    clearAuth();
    await clearTables();
    dispatchMock.mockReset();
  });

  it('accepts and persists platform + platformVenueId', async () => {
    setAuth('admin');
    const venue = await seedVenue({ name: 'AEG Venue', slug: 'aeg-venue' });

    const res = await app.request(`/v1/admin/venues/${venue.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ platform: 'aeg', platformVenueId: '89' }),
    });
    expect(res.status).toBe(200);

    const body = (await res.json()) as {
      success: boolean;
      data: { platform: string | null; platformVenueId: string | null };
    };
    expect(body.success).toBe(true);
    expect(body.data.platform).toBe('aeg');
    expect(body.data.platformVenueId).toBe('89');

    const [persisted] = await testDb
      .select({
        platform: venues.platform,
        platformVenueId: venues.platformVenueId,
      })
      .from(venues)
      .where(eq(venues.id, venue.id));
    expect(persisted?.platform).toBe('aeg');
    expect(persisted?.platformVenueId).toBe('89');
  });

  it('rejects platform without platformVenueId with 400', async () => {
    setAuth('admin');
    const venue = await seedVenue({ name: 'AEG Venue', slug: 'aeg-venue' });

    const res = await app.request(`/v1/admin/venues/${venue.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ platform: 'aeg' }),
    });
    expect(res.status).toBe(400);
  });

  it('rejects platformVenueId alone when the venue has no platform', async () => {
    setAuth('admin');
    const venue = await seedVenue({ name: 'AEG Venue', slug: 'aeg-venue' });

    const res = await app.request(`/v1/admin/venues/${venue.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ platformVenueId: '89' }),
    });
    expect(res.status).toBe(400);

    const [persisted] = await testDb
      .select({ platformVenueId: venues.platformVenueId })
      .from(venues)
      .where(eq(venues.id, venue.id));
    expect(persisted?.platformVenueId).toBeNull();
  });

  it('rejects clearing platformVenueId while platform stays set', async () => {
    setAuth('admin');
    const venue = await seedVenue({
      name: 'AEG Venue',
      slug: 'aeg-venue',
      platform: 'aeg',
      platformVenueId: '89',
    });

    const res = await app.request(`/v1/admin/venues/${venue.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ platformVenueId: null }),
    });
    expect(res.status).toBe(400);

    const [persisted] = await testDb
      .select({
        platform: venues.platform,
        platformVenueId: venues.platformVenueId,
      })
      .from(venues)
      .where(eq(venues.id, venue.id));
    expect(persisted?.platform).toBe('aeg');
    expect(persisted?.platformVenueId).toBe('89');
  });

  it('allows unrelated PATCHes on venues with pre-existing orphaned platform state', async () => {
    setAuth('admin');
    // Orphaned legacy state: id without platform, seeded directly
    const venue = await seedVenue({
      name: 'Legacy Venue',
      slug: 'legacy-venue',
      platformVenueId: '89',
    });

    const res = await app.request(`/v1/admin/venues/${venue.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Legacy Venue Renamed' }),
    });
    expect(res.status).toBe(200);
  });

  it('rejects whitespace-only platformVenueId', async () => {
    setAuth('admin');
    const venue = await seedVenue({ name: 'AEG Venue', slug: 'aeg-venue' });

    const res = await app.request(`/v1/admin/venues/${venue.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ platform: 'aeg', platformVenueId: '   ' }),
    });
    expect(res.status).toBe(400);
  });

  it('clears platformVenueId when platform is set to null', async () => {
    setAuth('admin');
    const venue = await seedVenue({
      name: 'AEG Venue',
      slug: 'aeg-venue',
      platform: 'aeg',
      platformVenueId: '89',
    });

    const res = await app.request(`/v1/admin/venues/${venue.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ platform: null }),
    });
    expect(res.status).toBe(200);

    const [persisted] = await testDb
      .select({
        platform: venues.platform,
        platformVenueId: venues.platformVenueId,
      })
      .from(venues)
      .where(eq(venues.id, venue.id));
    expect(persisted?.platform).toBeNull();
    expect(persisted?.platformVenueId).toBeNull();
  });

  it('accepts detail-page with no platformVenueId (#1295/#1435)', async () => {
    setAuth('admin');
    const venue = await seedVenue({ name: 'The Black Box', slug: 'black-box' });

    const res = await app.request(`/v1/admin/venues/${venue.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ platform: 'detail-page' }),
    });
    expect(res.status).toBe(200);

    const [persisted] = await testDb
      .select({
        platform: venues.platform,
        platformVenueId: venues.platformVenueId,
      })
      .from(venues)
      .where(eq(venues.id, venue.id));
    expect(persisted?.platform).toBe('detail-page');
    expect(persisted?.platformVenueId).toBeNull();
  });

  it('rejects a platformVenueId paired with detail-page', async () => {
    setAuth('admin');
    const venue = await seedVenue({ name: 'The Black Box', slug: 'black-box' });

    const res = await app.request(`/v1/admin/venues/${venue.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ platform: 'detail-page', platformVenueId: '89' }),
    });
    expect(res.status).toBe(400);
    // The platform-specific message is the point: a generic error would leave
    // the admin guessing which of the two fields was wrong.
    const body = await res.json();
    expect(body).toMatchObject({
      success: false,
      error: 'platformVenueId is not used by the detail-page platform',
      field: 'platformVenueId',
    });
  });

  // A stale AEG shard id surviving the switch would silently re-activate if
  // the venue were ever moved back to AEG.
  it('drops a stale platformVenueId when switching to detail-page', async () => {
    setAuth('admin');
    const venue = await seedVenue({
      name: 'Switched Venue',
      slug: 'switched-venue',
      platform: 'aeg',
      platformVenueId: '89',
    });

    const res = await app.request(`/v1/admin/venues/${venue.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ platform: 'detail-page' }),
    });
    expect(res.status).toBe(200);

    const [persisted] = await testDb
      .select({
        platform: venues.platform,
        platformVenueId: venues.platformVenueId,
      })
      .from(venues)
      .where(eq(venues.id, venue.id));
    expect(persisted?.platform).toBe('detail-page');
    expect(persisted?.platformVenueId).toBeNull();
  });

  it('writes a venue.platform_changed audit row with before/after meta', async () => {
    setAuth('admin');
    const venue = await seedVenue({ name: 'AEG Venue', slug: 'aeg-venue' });

    const res = await app.request(`/v1/admin/venues/${venue.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ platform: 'aeg', platformVenueId: '89' }),
    });
    expect(res.status).toBe(200);

    const audit = await latestAuditRow();
    expect(audit?.action).toBe('venue.platform_changed');
    expect(audit?.targetId).toBe(venue.id);
    expect(audit?.metadata).toEqual({
      before: { platform: null, platformVenueId: null },
      after: { platform: 'aeg', platformVenueId: '89' },
    });
  });

  it('keeps venue.update audit action when platform fields are untouched', async () => {
    setAuth('admin');
    const venue = await seedVenue({ name: 'Plain Venue', slug: 'plain-venue' });

    const res = await app.request(`/v1/admin/venues/${venue.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Plain Venue Updated' }),
    });
    expect(res.status).toBe(200);

    const audit = await latestAuditRow();
    expect(audit?.action).toBe('venue.update');
  });
});

describe('POST /v1/admin/venues/:id/probe-platform — integration (#665)', () => {
  beforeEach(async () => {
    clearAuth();
    await clearTables();
    dispatchMock.mockReset();
    crawlDelayMock.mockReset();
    crawlDelayMock.mockResolvedValue(null);
    lookupMock.mockReset();
    lookupMock.mockResolvedValue([{ address: '93.184.216.34', family: 4 }]);
  });

  it('does not probe a venue whose website is not on the public internet', async () => {
    lookupMock.mockResolvedValue([{ address: '169.254.169.254', family: 4 }]);
    const { fetchMock, res } = await probeOptions({});
    expect(crawlDelayMock).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
    const body = (await res.json()) as {
      data: { ok: boolean; reason?: string };
    };
    expect(body.data).toMatchObject({ ok: false, reason: 'fetch_error' });
  });

  // Runs a probe against a stand-in adapter and returns the options it got.
  async function probeOptions(
    seed: Parameters<typeof seedVenue>[0],
    source = 'aeg',
  ) {
    setAuth('admin');
    const fetchMock = vi.fn().mockResolvedValue({
      events: [],
      sourceUrl: 'https://platform.example.com/events.json',
    });
    dispatchMock.mockReturnValue({ source, fetch: fetchMock });
    const venue = await seedVenue({
      platform: 'aeg',
      platformVenueId: '89',
      ...seed,
    });
    const res = await app.request(
      `/v1/admin/venues/${venue.id}/probe-platform`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      },
    );
    expect(res.status).toBe(200);
    return { fetchMock, res, opts: fetchMock.mock.calls[0]?.[1] };
  }

  it("paces at the venue's stored delay when it is above the floor", async () => {
    const { opts } = await probeOptions({ crawlDelayMs: 10_000 });
    expect(opts).toMatchObject({ crawlDelayMs: 10_000, firstPageOnly: true });
  });

  it("paces at the site's robots.txt Crawl-delay when it is longer", async () => {
    crawlDelayMock.mockResolvedValue(8_000);
    const { opts } = await probeOptions({ crawlDelayMs: 3_000 });
    expect(opts).toMatchObject({ crawlDelayMs: 8_000 });
    // The Crawl-delay read is held to the public-address guard too.
    expect(crawlDelayMock).toHaveBeenCalledWith(
      'https://testvenue.example.com',
      'ConcertCrawl/1.0 (+https://concertcrawl.app/bot)',
      { onRedirect: assertPublicHttpUrl },
    );
  });

  it('sizes the budget so a 15 s Crawl-delay does not breach it', async () => {
    crawlDelayMock.mockResolvedValue(15_000);
    const { opts } = await probeOptions({ crawlDelayMs: 3_000 });
    // The pacing wait at its longest (15 s + 999ms of jitter) must fit, with
    // the full request allowance still left after it.
    expect(opts.crawlDelayMs).toBe(15_000);
    expect(opts.overallTimeoutMs).toBeGreaterThanOrEqual(15_999 + 15_000);
    expect(opts.budgetFollowsCrawlDelay).toBe(true);
  });

  it('budgets three paced waits for the detail-page adapter', async () => {
    crawlDelayMock.mockResolvedValue(15_000);
    const { opts } = await probeOptions({ crawlDelayMs: 3_000 }, 'detail-page');
    // The sitemap, the listing and its one detail page are each paced.
    expect(opts.overallTimeoutMs).toBeGreaterThanOrEqual(3 * 15_999 + 15_000);
  });

  it('fits a detail-page probe whose every request redirects once at a 3 s delay', async () => {
    const { opts } = await probeOptions({ crawlDelayMs: 3_000 }, 'detail-page');
    // Three paced requests, each waiting before it goes out and again before
    // its one redirect hop, every wait at its longest (3 s + 999ms), with
    // the full request allowance still left after them.
    expect(opts.overallTimeoutMs).toBeGreaterThanOrEqual(
      3 * (3_999 + 3_999) + 15_000,
    );
  });

  it('caps probe redirects at 3 and sizes the budget from that same cap', async () => {
    const { opts } = await probeOptions({ crawlDelayMs: 3_000 }, 'detail-page');
    expect(opts.maxRedirects).toBe(3);
    // Three paced requests, each plus its 3 allowed hops, and every one of
    // those 12 requests gets a 4 s wait (3 s + a full second of jitter) and
    // its own 15 s network allowance: 3 × 4 × (4 + 15) = 228 s.
    expect(opts.overallTimeoutMs).toBe(3 * (1 + 3) * (4_000 + 15_000));
  });

  it('fails a probe on its 4th redirect as a fetch_error, without hanging', async () => {
    setAuth('admin');
    const origin = 'https://redirect-loop.example.com';
    // A detail page that redirects forever, one step deeper each time.
    const fetchMock = vi.fn(async (input: string) => {
      const url = String(input);
      const ok = (body: string) => ({
        ok: true,
        status: 200,
        headers: new Headers(),
        text: async () => body,
      });
      if (url.endsWith('/robots.txt')) return ok('User-agent: *\nAllow: /\n');
      if (url.endsWith('/sitemap.xml'))
        return { ...ok(''), ok: false, status: 404 };
      if (url === `${origin}/` || url === origin)
        return ok('<a href="/e/one">One</a>');
      return {
        ok: false,
        status: 302,
        headers: new Headers({ location: `${url}/next` }),
        body: null,
        text: async () => '',
      };
    });
    vi.stubGlobal('fetch', fetchMock);
    try {
      dispatchMock.mockReturnValue(detailPageFetcher);
      const venue = await seedVenue({
        platform: 'detail-page',
        platformVenueId: null,
        websiteUrl: `${origin}/`,
      });
      const startedAt = Date.now();
      const res = await app.request(
        `/v1/admin/venues/${venue.id}/probe-platform`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({}),
        },
      );
      expect(Date.now() - startedAt).toBeLessThan(5_000);
      expect(res.status).toBe(200);
      const body: unknown = await res.json();
      expect(body).toMatchObject({
        data: {
          ok: false,
          reason: 'fetch_error',
          error: expect.stringMatching(/Too many redirects/),
        },
      });
      // The detail page and its 3 allowed hops; the 4th target never goes out.
      const detailRequests = fetchMock.mock.calls
        .map(([url]) => String(url))
        .filter((url) => url.includes('/e/one'));
      expect(detailRequests).toHaveLength(4);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('does not fetch when the site asks for a Crawl-delay over the cap', async () => {
    crawlDelayMock.mockResolvedValue(120_000);
    const { fetchMock, res } = await probeOptions({ crawlDelayMs: 3_000 });
    expect(fetchMock).not.toHaveBeenCalled();
    const body = (await res.json()) as {
      data: { ok: boolean; reason?: string; error?: string };
    };
    expect(body.data.ok).toBe(false);
    expect(body.data.reason).toBe('fetch_error');
    expect(body.data.error).toMatch(/Crawl-delay/);
  });

  it('returns 404 for unknown venue', async () => {
    setAuth('admin');
    const res = await app.request(
      '/v1/admin/venues/00000000-0000-0000-0000-000000000000/probe-platform',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      },
    );
    expect(res.status).toBe(404);
  });

  it('returns missing_config when no fetcher matches', async () => {
    setAuth('admin');
    dispatchMock.mockReturnValue(null);
    const venue = await seedVenue({ name: 'No Platform', slug: 'no-platform' });

    const res = await app.request(
      `/v1/admin/venues/${venue.id}/probe-platform`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      },
    );
    expect(res.status).toBe(200);

    const body = (await res.json()) as {
      success: boolean;
      data: { ok: boolean; reason?: string };
    };
    expect(body.success).toBe(true);
    expect(body.data.ok).toBe(false);
    expect(body.data.reason).toBe('missing_config');

    const audit = await latestAuditRow();
    expect(audit?.action).toBe('venue.platform_probe');
    expect(audit?.metadata).toMatchObject({ outcome: 'missing_config' });
  });

  it('normalizes whitespace-only platformVenueId to a cleared proposal', async () => {
    setAuth('admin');
    dispatchMock.mockReturnValue(null);
    const venue = await seedVenue({
      name: 'AEG Venue',
      slug: 'aeg-venue',
      platform: 'aeg',
      platformVenueId: '89',
    });

    const res = await app.request(
      `/v1/admin/venues/${venue.id}/probe-platform`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ platform: 'aeg', platformVenueId: '   ' }),
      },
    );
    expect(res.status).toBe(200);

    const body = (await res.json()) as {
      success: boolean;
      data: { ok: boolean; reason?: string };
    };
    expect(body.data.ok).toBe(false);
    expect(body.data.reason).toBe('missing_config');

    // The fetcher dispatch saw null, not '   ' — the whitespace never
    // reached canHandle()
    expect(dispatchMock).toHaveBeenCalledWith(
      expect.objectContaining({ platformVenueId: null }),
    );
  });

  it('clears the saved platformVenueId when probing platform: null', async () => {
    setAuth('admin');
    dispatchMock.mockReturnValue(null);
    const venue = await seedVenue({
      name: 'AEG Venue',
      slug: 'aeg-venue',
      platform: 'aeg',
      platformVenueId: '89',
    });

    const res = await app.request(
      `/v1/admin/venues/${venue.id}/probe-platform`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ platform: null }),
      },
    );
    expect(res.status).toBe(200);

    const body = (await res.json()) as {
      success: boolean;
      data: { ok: boolean; reason?: string };
    };
    expect(body.data.ok).toBe(false);
    expect(body.data.reason).toBe('missing_config');

    // Clear-on-null mirrors the PATCH route: the candidate never carries
    // the saved venue ID alongside a cleared platform
    expect(dispatchMock).toHaveBeenCalledWith(
      expect.objectContaining({ platform: null, platformVenueId: null }),
    );
  });

  it('returns ok with eventsFound and sourceUrl on success', async () => {
    setAuth('admin');
    const fetchMock = vi.fn().mockResolvedValue({
      events: [{ title: 'Show A' }, { title: 'Show B' }],
      sourceUrl: 'https://aegwebprod.blob.core.windows.net/json/events/89',
    });
    // `source`, as a real PlatformFetcher carries it: the probe sizes its
    // budget from the adapter's source.
    dispatchMock.mockReturnValue({ source: 'aeg', fetch: fetchMock });
    const venue = await seedVenue({
      name: 'AEG Venue',
      slug: 'aeg-venue',
      platform: 'aeg',
      platformVenueId: '89',
    });

    const res = await app.request(
      `/v1/admin/venues/${venue.id}/probe-platform`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      },
    );
    expect(res.status).toBe(200);

    const body = (await res.json()) as {
      success: boolean;
      data: {
        ok: boolean;
        eventsFound: number;
        fetchLatencyMs: number;
        sourceUrl: string;
      };
    };
    expect(body.data.ok).toBe(true);
    expect(body.data.eventsFound).toBe(2);
    expect(typeof body.data.fetchLatencyMs).toBe('number');
    expect(body.data.sourceUrl).toBe(
      'https://aegwebprod.blob.core.windows.net/json/events/89',
    );

    // Dry-run: paced like the crawl paces this venue (its stored 3 s, no
    // robots.txt delay), stopped after the first listing response, saved
    // config as candidate.
    expect(fetchMock).toHaveBeenCalledWith(
      expect.objectContaining({ platform: 'aeg', platformVenueId: '89' }),
      {
        crawlDelayMs: 3_000,
        perRequestTimeoutMs: 15_000,
        // Every request the adapter makes of the admin-typed site passes the
        // public-address guard.
        guard: assertPublicHttpUrl,
        // The probe's budget is a ceiling on the whole fetch, not on each
        // of an adapter's sequential requests (#1184). AEG's one request,
        // which never redirects: its paced wait (3 s + up to 1 s of jitter)
        // plus its own 15 s network allowance.
        overallTimeoutMs: 19_000,
        budgetFollowsCrawlDelay: true,
        firstPageOnly: true,
        maxRedirects: 3,
      },
    );
    expect(dispatchMock).toHaveBeenCalledWith(
      expect.objectContaining({ platform: 'aeg', platformVenueId: '89' }),
    );

    const audit = await latestAuditRow();
    expect(audit?.action).toBe('venue.platform_probe');
    expect(audit?.metadata).toMatchObject({ outcome: 'ok' });
  });

  it('overlays proposed config from the body over the saved venue', async () => {
    setAuth('admin');
    const fetchMock = vi
      .fn()
      .mockResolvedValue({ events: [], sourceUrl: 'https://example.com/feed' });
    // `source`, as a real PlatformFetcher carries it: the probe sizes its
    // budget from the adapter's source.
    dispatchMock.mockReturnValue({ source: 'aeg', fetch: fetchMock });
    const venue = await seedVenue({
      name: 'Unsaved Config',
      slug: 'unsaved-config',
    });

    const res = await app.request(
      `/v1/admin/venues/${venue.id}/probe-platform`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ platform: 'aeg', platformVenueId: '42' }),
      },
    );
    expect(res.status).toBe(200);
    expect(dispatchMock).toHaveBeenCalledWith(
      expect.objectContaining({ platform: 'aeg', platformVenueId: '42' }),
    );

    // Dry-run guarantee: nothing was written back to the venue row
    const [persisted] = await testDb
      .select({
        platform: venues.platform,
        platformVenueId: venues.platformVenueId,
      })
      .from(venues)
      .where(eq(venues.id, venue.id));
    expect(persisted?.platform).toBeNull();
    expect(persisted?.platformVenueId).toBeNull();
  });

  it('returns fetch_error when the platform fetch throws', async () => {
    setAuth('admin');
    dispatchMock.mockReturnValue({
      source: 'aeg',
      fetch: vi.fn().mockRejectedValue(new Error('AEG feed returned 503')),
    });
    const venue = await seedVenue({
      name: 'Broken Feed',
      slug: 'broken-feed',
      platform: 'aeg',
      platformVenueId: '89',
    });

    const res = await app.request(
      `/v1/admin/venues/${venue.id}/probe-platform`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      },
    );
    expect(res.status).toBe(200);

    const body = (await res.json()) as {
      success: boolean;
      data: { ok: boolean; reason?: string; error?: string };
    };
    expect(body.data.ok).toBe(false);
    expect(body.data.reason).toBe('fetch_error');
    expect(body.data.error).toBe('AEG feed returned 503');
  });

  it('returns schema_error when the fetch throws AegSchemaError', async () => {
    setAuth('admin');
    dispatchMock.mockReturnValue({
      source: 'aeg',
      fetch: vi
        .fn()
        .mockRejectedValue(
          new AegSchemaError(
            'https://example.test/events.json',
            [],
            'unexpected feed shape',
          ),
        ),
    });
    const venue = await seedVenue({
      name: 'Bad Schema',
      slug: 'bad-schema',
      platform: 'aeg',
      platformVenueId: '89',
    });

    const res = await app.request(
      `/v1/admin/venues/${venue.id}/probe-platform`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      },
    );
    expect(res.status).toBe(200);

    const body = (await res.json()) as {
      success: boolean;
      data: { ok: boolean; reason?: string };
    };
    expect(body.data.ok).toBe(false);
    expect(body.data.reason).toBe('schema_error');
  });

  it('returns 403 for non-admin users', async () => {
    setAuth('user');
    const res = await app.request(
      '/v1/admin/venues/00000000-0000-0000-0000-000000000000/probe-platform',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      },
    );
    expect(res.status).toBe(403);
  });
});
