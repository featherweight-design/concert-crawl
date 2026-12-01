import { describe, it, expect, beforeEach, vi } from 'vitest';
import { auditLog } from '@concert-crawl/db';

vi.mock('@hono/clerk-auth', () => ({
  clerkMiddleware: () => async (_c: unknown, next: () => Promise<void>) =>
    next(),
  getAuth: () => null,
}));

import { createApp } from '../app.js';
import {
  clearTables,
  seedArtist,
  seedCrawlRun,
  seedEvent,
  seedPriceSubmission,
  seedVenue,
} from '../test/helpers/seed.js';
import { testDb } from '../test/helpers/db.js';

const app = createApp();

const generation = async (): Promise<string> => {
  const res = await app.request('/v1/catalog/generation');
  expect(res.status).toBe(200);
  const body = (await res.json()) as { data: { generation: string } };
  return body.data.generation;
};

describe('GET /v1/catalog/generation — integration', () => {
  beforeEach(async () => {
    await clearTables();
  });

  it('is a fixed "0" with no crawl and no admin action, never an error', async () => {
    expect(await generation()).toBe('0');
  });

  it('carries no personal data and is not cached by a shared cache (the web holds it for a minute)', async () => {
    const res = await app.request('/v1/catalog/generation');
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(Object.keys((await res.json()).data)).toEqual(['generation']);
  });

  it('moves when a crawl run lands', async () => {
    const venue = await seedVenue();
    await seedCrawlRun(venue.id, {
      createdAt: new Date('2026-11-12T09:00:00Z'),
    });
    const first = await generation();
    expect(first).toBe(String(Date.parse('2026-11-12T09:00:00Z')));
    await seedCrawlRun(venue.id, {
      createdAt: new Date('2026-11-12T10:00:00Z'),
    });
    expect(await generation()).toBe(String(Date.parse('2026-11-12T10:00:00Z')));
  });

  it('moves when an admin action is audited, and takes the later of the two', async () => {
    const venue = await seedVenue();
    await seedCrawlRun(venue.id, {
      createdAt: new Date('2026-11-12T09:00:00Z'),
    });
    await testDb.insert(auditLog).values({
      actorId: 'admin_1',
      action: 'venue.update',
      createdAt: new Date('2026-11-12T11:30:00Z'),
    });
    expect(await generation()).toBe(String(Date.parse('2026-11-12T11:30:00Z')));
  });

  it('moves when a community price submission lands', async () => {
    const venue = await seedVenue();
    const event = await seedEvent(venue.id);
    await seedCrawlRun(venue.id, {
      createdAt: new Date('2026-11-12T09:00:00Z'),
    });
    await seedPriceSubmission(event.id, 'user_1', {
      createdAt: new Date('2026-11-12T12:15:00Z'),
    });
    expect(await generation()).toBe(String(Date.parse('2026-11-12T12:15:00Z')));
  });
});

interface SitemapBody {
  data: {
    events: { id: string; updatedAt: string }[];
    venues: { slug: string; updatedAt: string }[];
    artists: { slug: string; updatedAt: string }[];
  };
}

const readSitemap = async (): Promise<SitemapBody['data']> => {
  const res = await app.request('/v1/catalog/sitemap');
  expect(res.status).toBe(200);
  const body: SitemapBody = await res.json();
  return body.data;
};

describe('GET /v1/catalog/sitemap — integration', () => {
  const FUTURE = '2099-01-01';

  beforeEach(async () => {
    await clearTables();
  });

  it('lists upcoming visible shows, active venues and the artists they bill', async () => {
    const venue = await seedVenue({ slug: 'bluebird' });
    const closed = await seedVenue({
      name: 'Closed Room',
      slug: 'closed-room',
      active: false,
    });
    const listed = await seedEvent(venue.id, {
      artist: 'Listed Band',
      date: FUTURE,
    });
    await seedEvent(venue.id, { artist: 'Past Band', date: '2020-01-01' });
    await seedEvent(venue.id, {
      artist: 'Hidden Show',
      date: FUTURE,
      hiddenFromConsumer: true,
    });
    await seedEvent(venue.id, {
      artist: 'Missing Show',
      date: FUTURE,
      firstMissingAt: new Date(),
    });
    await seedEvent(closed.id, { artist: 'Closed Band', date: FUTURE });
    const hiddenArtistShow = await seedEvent(venue.id, {
      artist: 'Hidden Artist',
      date: FUTURE,
      showTime: '21:00',
    });
    await seedEvent(venue.id, {
      artist: 'Bass Bingo',
      date: FUTURE,
      showTime: '22:00',
    });
    await seedEvent(venue.id, {
      artist: 'Swing Nights',
      date: FUTURE,
      showTime: '19:00',
    });
    const billed = await seedArtist({ name: 'Listed Band' });
    await seedArtist({ name: 'Bass Bingo', matchStatus: 'not_an_artist' });
    await seedArtist({ name: 'Swing Nights', matchStatus: 'series' });
    await seedArtist({ name: 'Past Band' });
    await seedArtist({ name: 'Closed Band' });
    await seedArtist({ name: 'Hidden Show' });
    await seedArtist({ name: 'Missing Show' });
    await seedArtist({ name: 'Hidden Artist', hidden: true });
    await seedArtist({ name: 'Unbilled Band' });

    const data = await readSitemap();

    // A hidden artist hides only their own page; the show stays listed.
    expect(data.events.map((row) => row.id)).toEqual(
      expect.arrayContaining([listed.id, hiddenArtistShow.id]),
    );
    expect(data.events).toHaveLength(4);
    expect(data.venues.map((row) => row.slug)).toEqual(['bluebird']);
    expect(data.artists.map((row) => row.slug)).toEqual([billed.slug]);
  });

  // The detail page keeps rendering a cancelled or postponed show.
  it('lists cancelled and postponed shows, and the artists they bill', async () => {
    const venue = await seedVenue();
    const cancelled = await seedEvent(venue.id, {
      artist: 'Called Off',
      date: FUTURE,
      status: 'cancelled',
    });
    const postponed = await seedEvent(venue.id, {
      artist: 'Moved Later',
      date: FUTURE,
      status: 'postponed',
    });
    const artist = await seedArtist({ name: 'Called Off' });

    const data = await readSitemap();

    expect(data.events.map((row) => row.id)).toEqual(
      expect.arrayContaining([cancelled.id, postponed.id]),
    );
    expect(data.artists.map((row) => row.slug)).toEqual([artist.slug]);
  });

  it('names each artist once, however many shows bill them', async () => {
    const venue = await seedVenue();
    await seedEvent(venue.id, { artist: 'Twice', date: FUTURE });
    await seedEvent(venue.id, { artist: 'Twice', date: '2099-02-01' });
    const artist = await seedArtist({ name: 'Twice' });

    expect((await readSitemap()).artists.map((row) => row.slug)).toEqual([
      artist.slug,
    ]);
  });

  it('may be held by a shared cache when no token is sent', async () => {
    const res = await app.request('/v1/catalog/sitemap');
    expect(res.headers.get('cache-control')).toContain('s-maxage');
  });
});
