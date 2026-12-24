import { describe, it, expect, beforeEach, vi } from 'vitest';

const { authState } = vi.hoisted(() => ({
  authState: {
    current: null as {
      userId: string;
      sessionClaims: { metadata?: { role?: string } };
    } | null,
  },
}));

vi.mock('@hono/clerk-auth', () => ({
  clerkMiddleware: () => async (_c: unknown, next: () => Promise<void>) =>
    next(),
  getAuth: () => authState.current,
}));

import { createApp } from '../../app.js';
import {
  clearTables,
  seedCrawlRun,
  seedEvent,
  seedVenue,
} from '../../test/helpers/seed.js';
import { testDb } from '../../test/helpers/db.js';
import { events, venues } from '@concert-crawl/db';
import { eq } from 'drizzle-orm';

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

describe('GET /v1/admin/venues — integration', () => {
  beforeEach(async () => {
    clearAuth();
    await clearTables();
  });

  it('counts the shows fans can see: not a hidden one, but a postponed one', async () => {
    setAuth('admin');
    const venue = await seedVenue({ slug: 'count-venue' });
    await seedEvent(venue.id, { artist: 'On Sale', date: '2099-01-01' });
    await seedEvent(venue.id, {
      artist: 'Moved',
      date: '2099-01-02',
      status: 'postponed',
    });
    await seedEvent(venue.id, {
      artist: 'Hidden',
      date: '2099-01-03',
      hiddenFromConsumer: true,
    });
    await seedEvent(venue.id, {
      artist: 'Also Hidden',
      date: '2099-01-04',
      hiddenFromConsumer: true,
    });

    const res = await app.request('/v1/admin/venues');
    const body = (await res.json()) as {
      data: { slug: string; eventCount: number }[];
    };
    expect(
      body.data.find((row) => row.slug === 'count-venue')?.eventCount,
    ).toBe(2);
  });

  it('returns 401 when unauthenticated', async () => {
    const res = await app.request('/v1/admin/venues');
    expect(res.status).toBe(401);
    const body = (await res.json()) as { success: boolean; error: string };
    expect(body.success).toBe(false);
    expect(body.error).toBe('Unauthorized');
  });

  it('returns 403 when authenticated as user role', async () => {
    setAuth('user');
    const res = await app.request('/v1/admin/venues');
    expect(res.status).toBe(403);
    const body = (await res.json()) as { success: boolean; error: string };
    expect(body.success).toBe(false);
    expect(body.error).toBe('Forbidden');
  });

  it('returns 200 with venue list as admin', async () => {
    setAuth('admin');
    await seedVenue({ name: 'Ogden Theatre', slug: 'ogden-theatre' });

    const res = await app.request('/v1/admin/venues');
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      success: boolean;
      data: { name: string }[];
    };
    expect(body.success).toBe(true);
    expect(body.data).toHaveLength(1);
    expect(body.data[0]?.name).toBe('Ogden Theatre');
  });

  it('admin returns all venues including inactive', async () => {
    setAuth('admin');
    await seedVenue({
      name: 'Active Venue',
      slug: 'active-venue',
      active: true,
    });
    await seedVenue({
      name: 'Inactive Venue',
      slug: 'inactive-venue',
      active: false,
    });

    const res = await app.request('/v1/admin/venues');
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      success: boolean;
      data: { name: string; active: boolean }[];
    };
    expect(body.success).toBe(true);
    expect(body.data).toHaveLength(2);
  });

  it('reports the most recent run status per venue', async () => {
    setAuth('admin');
    const venue = await seedVenue({ name: 'Meow Wolf', slug: 'meow-wolf' });
    await seedCrawlRun(venue.id, {
      status: 'success',
      createdAt: new Date('2026-08-01T09:00:00Z'),
    });
    await seedCrawlRun(venue.id, {
      status: 'skipped',
      createdAt: new Date('2026-08-02T09:00:00Z'),
    });

    const res = await app.request('/v1/admin/venues');
    const body = (await res.json()) as {
      data: { lastRunStatus: string | null }[];
    };
    expect(body.data[0]?.lastRunStatus).toBe('skipped');
  });

  it('reports a null run status for a venue that has never crawled', async () => {
    setAuth('admin');
    await seedVenue({ name: 'Fresh Venue', slug: 'fresh-venue' });

    const res = await app.request('/v1/admin/venues');
    const body = (await res.json()) as {
      data: { lastRunStatus: string | null }[];
    };
    expect(body.data[0]?.lastRunStatus).toBeNull();
  });
});

describe('GET /v1/admin/venues/:id — integration (crawl health)', () => {
  beforeEach(async () => {
    clearAuth();
    await clearTables();
  });

  it('returns 404 for unknown venue', async () => {
    setAuth('admin');
    const res = await app.request(
      '/v1/admin/venues/00000000-0000-0000-0000-000000000000',
    );
    expect(res.status).toBe(404);
  });

  it('includes crawlHealth in response', async () => {
    setAuth('admin');
    const venue = await seedVenue({ name: 'Fox Theatre', slug: 'fox-theatre' });
    await seedCrawlRun(venue.id, { status: 'success', durationMs: 1500 });
    await seedCrawlRun(venue.id, { status: 'failed', durationMs: 800 });
    await seedEvent(venue.id);

    const res = await app.request(`/v1/admin/venues/${venue.id}`);
    expect(res.status).toBe(200);

    const body = (await res.json()) as {
      success: boolean;
      data: {
        id: string;
        crawlHealth: {
          sevenDayPercent: number;
          sparkline: { date: string; success: boolean }[];
          lastCrawledAt: string | null;
          avgDurationMs: number | null;
          eventsTracked: number;
          consecutiveFails: number;
        };
      };
    };

    expect(body.success).toBe(true);
    expect(body.data.id).toBe(venue.id);
    expect(body.data.crawlHealth).toBeDefined();
    expect(body.data.crawlHealth.sparkline).toBeInstanceOf(Array);
    expect(body.data.crawlHealth.eventsTracked).toBe(1);
    expect(body.data.crawlHealth.consecutiveFails).toBe(0);
    expect(typeof body.data.crawlHealth.sevenDayPercent).toBe('number');
  });

  it('returns zero eventsTracked when no events', async () => {
    setAuth('admin');
    const venue = await seedVenue({ name: 'Empty Venue', slug: 'empty-venue' });

    const res = await app.request(`/v1/admin/venues/${venue.id}`);
    expect(res.status).toBe(200);

    const body = (await res.json()) as {
      success: boolean;
      data: { crawlHealth: { eventsTracked: number } };
    };
    expect(body.data.crawlHealth.eventsTracked).toBe(0);
  });
});

describe('POST /v1/admin/venues — integration', () => {
  beforeEach(async () => {
    clearAuth();
    await clearTables();
  });

  it('returns 401 when unauthenticated', async () => {
    const res = await app.request('/v1/admin/venues', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Test Venue',
        slug: 'test-venue',
        websiteUrl: 'https://testvenue.example.com',
      }),
    });
    expect(res.status).toBe(401);
    const body = (await res.json()) as { success: boolean; error: string };
    expect(body.success).toBe(false);
    expect(body.error).toBe('Unauthorized');
  });

  it('returns 400 on missing required fields', async () => {
    setAuth('admin');
    const res = await app.request('/v1/admin/venues', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Incomplete' }),
    });
    expect(res.status).toBe(400);
  });

  it('creates a venue and returns 201', async () => {
    setAuth('admin');
    const res = await app.request('/v1/admin/venues', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Bluebird Theater',
        slug: 'bluebird-theater',
        websiteUrl: 'https://bluebirdtheater.com',
      }),
    });
    expect(res.status).toBe(201);
    const body = (await res.json()) as {
      success: boolean;
      data: { id: string; name: string; slug: string };
    };
    expect(body.success).toBe(true);
    expect(body.data.name).toBe('Bluebird Theater');
    expect(body.data.slug).toBe('bluebird-theater');
    expect(body.data.id).toBeDefined();
  });

  it('returns 409 when slug is already in use', async () => {
    setAuth('admin');
    await seedVenue({ name: 'Existing Venue', slug: 'taken-slug' });

    const res = await app.request('/v1/admin/venues', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'New Venue',
        slug: 'taken-slug',
        websiteUrl: 'https://newvenue.example.com',
      }),
    });
    expect(res.status).toBe(409);
    const body = (await res.json()) as {
      success: boolean;
      error: string;
      field: string;
    };
    expect(body.success).toBe(false);
    expect(body.error).toBe('Slug already in use');
    expect(body.field).toBe('slug');
  });
});

describe('PATCH /v1/admin/venues/:id — integration', () => {
  beforeEach(async () => {
    clearAuth();
    await clearTables();
  });

  it('returns 409 when slug is taken by another venue', async () => {
    setAuth('admin');
    const venue1 = await seedVenue({ name: 'Venue One', slug: 'venue-one' });
    await seedVenue({ name: 'Venue Two', slug: 'venue-two' });

    const res = await app.request(`/v1/admin/venues/${venue1.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ slug: 'venue-two' }),
    });
    expect(res.status).toBe(409);
    const body = (await res.json()) as {
      success: boolean;
      error: string;
      field: string;
    };
    expect(body.success).toBe(false);
    expect(body.error).toBe('Slug already in use');
    expect(body.field).toBe('slug');
  });

  it('allows updating to the same slug on the same venue', async () => {
    setAuth('admin');
    const venue = await seedVenue({ name: 'Ogden', slug: 'ogden' });

    const res = await app.request(`/v1/admin/venues/${venue.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ slug: 'ogden', name: 'Ogden Theatre' }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      success: boolean;
      data: { name: string; slug: string };
    };
    expect(body.success).toBe(true);
    expect(body.data.name).toBe('Ogden Theatre');
    expect(body.data.slug).toBe('ogden');
  });

  it('clears apiAccountId when apiProvider is set back to null', async () => {
    setAuth('admin');
    const venue = await seedVenue({
      name: 'Levitt Pavilion',
      slug: 'levitt-pavilion',
      apiProvider: 'venuepilot',
      apiAccountId: '1105',
    });

    const res = await app.request(`/v1/admin/venues/${venue.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apiProvider: null, apiAccountId: null }),
    });
    expect(res.status).toBe(200);

    const [row] = await testDb
      .select()
      .from(venues)
      .where(eq(venues.id, venue.id));
    expect(row?.apiProvider).toBeNull();
    expect(row?.apiAccountId).toBeNull();
  });

  it('rejects a partial PATCH that would orphan apiAccountId (no provider)', async () => {
    setAuth('admin');
    const venue = await seedVenue({
      name: 'Orphan Account Venue',
      slug: 'orphan-account-venue',
    });

    const res = await app.request(`/v1/admin/venues/${venue.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apiAccountId: '1105' }),
    });
    expect(res.status).toBe(400);

    const [row] = await testDb
      .select()
      .from(venues)
      .where(eq(venues.id, venue.id));
    expect(row?.apiProvider).toBeNull();
    expect(row?.apiAccountId).toBeNull();
  });

  describe('crawlModeSource', () => {
    async function patch(id: string, payload: Record<string, unknown>) {
      return app.request(`/v1/admin/venues/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
    }

    async function sourceOf(id: string) {
      const [row] = await testDb
        .select({ crawlModeSource: venues.crawlModeSource })
        .from(venues)
        .where(eq(venues.id, id));
      return row?.crawlModeSource;
    }

    it('records an admin-set crawl mode as forced', async () => {
      setAuth('admin');
      const venue = await seedVenue({ crawlMode: null });

      const res = await patch(venue.id, { crawlMode: 'http' });
      expect(res.status).toBe(200);
      const body = (await res.json()) as {
        data: { crawlMode: string; crawlModeSource: string | null };
      };
      expect(body.data.crawlMode).toBe('http');
      expect(body.data.crawlModeSource).toBe('admin');
      expect(await sourceOf(venue.id)).toBe('admin');

      // The admin detail payload carries it too.
      const detail = await app.request(`/v1/admin/venues/${venue.id}`);
      const detailBody = (await detail.json()) as {
        data: { crawlModeSource: string | null };
      };
      expect(detailBody.data.crawlModeSource).toBe('admin');
    });

    it('overrides a crawler pick when an admin sets the mode', async () => {
      setAuth('admin');
      const venue = await seedVenue({
        crawlMode: 'http',
        crawlModeSource: 'auto',
      });

      expect((await patch(venue.id, { crawlMode: 'http' })).status).toBe(200);
      expect(await sourceOf(venue.id)).toBe('admin');
    });

    it('clears the source when an admin clears the mode', async () => {
      setAuth('admin');
      const venue = await seedVenue({
        crawlMode: 'http',
        crawlModeSource: 'admin',
      });

      expect((await patch(venue.id, { crawlMode: null })).status).toBe(200);
      const [row] = await testDb
        .select()
        .from(venues)
        .where(eq(venues.id, venue.id));
      expect(row?.crawlMode).toBeNull();
      expect(row?.crawlModeSource).toBeNull();
    });

    it('leaves the source alone on a PATCH without crawlMode', async () => {
      setAuth('admin');
      const venue = await seedVenue({
        crawlMode: 'http',
        crawlModeSource: 'auto',
      });

      expect((await patch(venue.id, { name: 'Renamed' })).status).toBe(200);
      expect(await sourceOf(venue.id)).toBe('auto');
    });

    it('refuses a source outside admin and auto at the database', async () => {
      await expect(
        seedVenue({
          // @ts-expect-error -- the CHECK constraint is what this exercises
          crawlModeSource: 'robot',
        }),
      ).rejects.toThrow();
    });
  });

  it('rejects a partial PATCH that sets a provider with no saved account ID', async () => {
    setAuth('admin');
    const venue = await seedVenue({
      name: 'Orphan Provider Venue',
      slug: 'orphan-provider-venue',
    });

    const res = await app.request(`/v1/admin/venues/${venue.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apiProvider: 'venuepilot' }),
    });
    expect(res.status).toBe(400);

    const [row] = await testDb
      .select()
      .from(venues)
      .where(eq(venues.id, venue.id));
    expect(row?.apiProvider).toBeNull();
    expect(row?.apiAccountId).toBeNull();
  });
});

describe('DELETE /v1/admin/venues/:id — integration (hard delete)', () => {
  beforeEach(async () => {
    clearAuth();
    await clearTables();
  });

  it('returns 404 for unknown venue', async () => {
    setAuth('admin');
    const res = await app.request(
      '/v1/admin/venues/00000000-0000-0000-0000-000000000000',
      { method: 'DELETE' },
    );
    expect(res.status).toBe(404);
  });

  it('refuses to delete a venue that has shows, and keeps the venue and its shows', async () => {
    setAuth('admin');
    const venue = await seedVenue({ name: 'Venue X', slug: 'venue-x' });
    const event = await seedEvent(venue.id, { date: '2099-01-01' });
    await seedEvent(venue.id, { artist: 'Second Artist', date: '2020-01-01' });

    const res = await app.request(`/v1/admin/venues/${venue.id}`, {
      method: 'DELETE',
    });
    expect(res.status).toBe(409);
    const body = (await res.json()) as {
      code: string;
      pastShows: number;
      upcomingShows: number;
      watchers: number;
    };
    expect(body).toMatchObject({
      code: 'has_history',
      pastShows: 1,
      upcomingShows: 1,
      watchers: 0,
    });

    const [kept] = await testDb
      .select({ venueId: events.venueId })
      .from(events)
      .where(eq(events.id, event.id));
    expect(kept?.venueId).toBe(venue.id);
    expect((await app.request(`/v1/admin/venues/${venue.id}`)).status).toBe(
      200,
    );
  });

  it('venue is gone from DB after delete', async () => {
    setAuth('admin');
    const venue = await seedVenue({ name: 'Gone Venue', slug: 'gone-venue' });

    await app.request(`/v1/admin/venues/${venue.id}`, { method: 'DELETE' });

    const getRes = await app.request(`/v1/admin/venues/${venue.id}`);
    expect(getRes.status).toBe(404);
  });

  it('deletes a venue that has no shows and no Watchers', async () => {
    setAuth('admin');
    const venue = await seedVenue({
      name: 'No Events Venue',
      slug: 'no-events-venue',
    });

    const res = await app.request(`/v1/admin/venues/${venue.id}`, {
      method: 'DELETE',
    });
    expect(res.status).toBe(200);

    const body = (await res.json()) as {
      success: boolean;
      data: { eventsDetached: number };
    };
    expect(body.data.eventsDetached).toBe(0);
  });
});

describe('GET /v1/admin/venues/robots-audit — integration', () => {
  beforeEach(async () => {
    clearAuth();
    await clearTables();
  });

  it('returns 401 when unauthenticated', async () => {
    const res = await app.request('/v1/admin/venues/robots-audit');
    expect(res.status).toBe(401);
  });

  it('returns 403 when authenticated as user role', async () => {
    setAuth('user');
    const res = await app.request('/v1/admin/venues/robots-audit');
    expect(res.status).toBe(403);
  });

  it('returns only active venues with stored robots status', async () => {
    setAuth('admin');
    const checkedAt = new Date('2026-07-01T12:00:00.000Z');
    await seedVenue({
      name: 'Allowed Venue',
      slug: 'allowed-venue',
      active: true,
      robotsTxtAllowed: true,
      robotsTxtCheckedAt: checkedAt,
    });
    await seedVenue({
      name: 'Blocked Venue',
      slug: 'blocked-venue',
      active: true,
      robotsTxtAllowed: false,
      robotsTxtCheckedAt: checkedAt,
    });
    await seedVenue({
      name: 'Unchecked Venue',
      slug: 'unchecked-venue',
      active: true,
      robotsTxtAllowed: null,
      robotsTxtCheckedAt: null,
    });
    await seedVenue({
      name: 'Inactive Venue',
      slug: 'inactive-venue',
      active: false,
      robotsTxtAllowed: true,
      robotsTxtCheckedAt: checkedAt,
    });

    const res = await app.request('/v1/admin/venues/robots-audit');
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      success: boolean;
      data: {
        name: string;
        slug: string;
        websiteUrl: string;
        robotsTxtAllowed: boolean | null;
        robotsTxtCheckedAt: string | null;
      }[];
    };
    expect(body.success).toBe(true);
    // Inactive venue is excluded; the three active venues are returned by name.
    expect(body.data).toHaveLength(3);
    expect(body.data.map((row) => row.name)).toEqual([
      'Allowed Venue',
      'Blocked Venue',
      'Unchecked Venue',
    ]);

    const allowed = body.data.find((row) => row.slug === 'allowed-venue');
    expect(allowed?.robotsTxtAllowed).toBe(true);
    expect(allowed?.robotsTxtCheckedAt).toBe(checkedAt.toISOString());

    const unchecked = body.data.find((row) => row.slug === 'unchecked-venue');
    expect(unchecked?.robotsTxtAllowed).toBeNull();
    expect(unchecked?.robotsTxtCheckedAt).toBeNull();
  });
});
