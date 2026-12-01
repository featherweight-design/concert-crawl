// Recurring series (plan 2026-12-01, PR 2): a row an admin ruled `series` is a
// recurring night, not an act. It answers like a hidden row on every public
// artist surface, and its old URL resolves to the next listed night through
// `GET /v1/artists/:slug/next-night` (decision 7). One sweep, like
// artist-hidden.integration.test.ts, so a surface that misses the new status is
// caught in one place.
import { describe, it, expect, beforeEach, vi } from 'vitest';

interface AuthState {
  current: { userId: string } | null;
}

const { authState } = vi.hoisted((): { authState: AuthState } => ({
  authState: { current: null },
}));

vi.mock('@hono/clerk-auth', () => ({
  clerkMiddleware: () => async (_ctx: unknown, next: () => Promise<void>) =>
    next(),
  getAuth: () => authState.current,
}));

import { eq } from 'drizzle-orm';
import { venues } from '@concert-crawl/db';
import { createApp } from '../app.js';
import { testDb } from '../test/helpers/db.js';
import {
  clearTables,
  seedArtist,
  seedEvent,
  seedVenue,
} from '../test/helpers/seed.js';

const app = createApp();

const SERIES = 'Bass Bingo';
const SERIES_CANONICAL = 'bass bingo';

const nextNight = (slug: string): Promise<Response> =>
  app.request(`/v1/artists/${slug}/next-night`);

describe('recurring series on the public artist surfaces', () => {
  beforeEach(async () => {
    authState.current = null;
    await clearTables();
  });

  it('404s the detail route for a series row', async () => {
    const series = await seedArtist({
      name: SERIES,
      matchStatus: 'series',
      hidden: true,
    });

    const res = await app.request(`/v1/artists/${series.slug}`);
    expect(res.status).toBe(404);
  });

  it('answers next-night with the earliest upcoming listed night', async () => {
    const venue = await seedVenue();
    const series = await seedArtist({
      name: SERIES,
      matchStatus: 'series',
      hidden: true,
    });
    await seedEvent(venue.id, {
      artist: SERIES,
      canonicalArtist: SERIES_CANONICAL,
      date: '2099-06-12',
    });
    const first = await seedEvent(venue.id, {
      artist: SERIES,
      canonicalArtist: SERIES_CANONICAL,
      date: '2099-06-05',
    });
    // Neither of these is a night a fan can go to, so neither is the answer
    // even though both sort first.
    await seedEvent(venue.id, {
      artist: SERIES,
      canonicalArtist: SERIES_CANONICAL,
      date: '2099-06-01',
      status: 'cancelled',
    });
    await seedEvent(venue.id, {
      artist: SERIES,
      canonicalArtist: SERIES_CANONICAL,
      date: '2099-06-02',
      hiddenFromConsumer: true,
    });
    // A past night never counts.
    await seedEvent(venue.id, {
      artist: SERIES,
      canonicalArtist: SERIES_CANONICAL,
      date: '2000-01-07',
    });

    const res = await nextNight(series.slug);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      success: true,
      data: { eventId: first.id },
    });
  });

  it('404s next-night for a series with no night ahead', async () => {
    const venue = await seedVenue();
    const series = await seedArtist({
      name: SERIES,
      matchStatus: 'series',
      hidden: true,
    });
    await seedEvent(venue.id, {
      artist: SERIES,
      canonicalArtist: SERIES_CANONICAL,
      date: '2000-01-07',
    });

    expect((await nextNight(series.slug)).status).toBe(404);
  });

  it('skips a night at an inactive venue', async () => {
    const venue = await seedVenue();
    const series = await seedArtist({
      name: SERIES,
      matchStatus: 'series',
      hidden: true,
    });
    await seedEvent(venue.id, {
      artist: SERIES,
      canonicalArtist: SERIES_CANONICAL,
      date: '2099-06-05',
    });
    await testDb
      .update(venues)
      .set({ active: false })
      .where(eq(venues.id, venue.id));

    expect((await nextNight(series.slug)).status).toBe(404);
  });

  // Not an artist keeps its plain not-found: its old URL never redirects.
  it.each(['not_an_artist', 'unmatched', 'matched'] as const)(
    '404s next-night for a %s row even with a night ahead',
    async (matchStatus) => {
      const venue = await seedVenue();
      const row = await seedArtist({
        name: SERIES,
        matchStatus,
        hidden: matchStatus === 'not_an_artist',
      });
      await seedEvent(venue.id, {
        artist: SERIES,
        canonicalArtist: SERIES_CANONICAL,
        date: '2099-06-05',
      });

      expect((await nextNight(row.slug)).status).toBe(404);
      if (matchStatus === 'not_an_artist') {
        expect((await app.request(`/v1/artists/${row.slug}`)).status).toBe(404);
      }
    },
  );

  it('404s next-night for a slug that does not exist or cannot be a slug', async () => {
    expect((await nextNight('no-such-series')).status).toBe(404);
    expect((await nextNight('Not_A_Slug')).status).toBe(404);
  });

  it('refuses a new follow on a series row by slug', async () => {
    // The Series verdict always sets `hidden`, which is what the slug follow
    // reads (the MBID follow also reads the status: `unfollowable`).
    const series = await seedArtist({
      name: SERIES,
      matchStatus: 'series',
      hidden: true,
    });
    authState.current = { userId: 'user_series_test' };

    const res = await app.request(`/v1/artists/${series.slug}/follow`, {
      method: 'POST',
    });
    expect(res.status).toBe(404);
  });

  it('404s artist info for a series row', async () => {
    const series = await seedArtist({
      name: SERIES,
      matchStatus: 'series',
      hidden: false,
    });

    expect((await app.request(`/v1/artists/${series.slug}/info`)).status).toBe(
      404,
    );
  });
});
