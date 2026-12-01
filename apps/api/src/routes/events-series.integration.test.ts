// Recurring series on event payloads: the grouped `series` field, its Denver
// weekday, and GET /v1/events/:id/related-nights.
import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('@hono/clerk-auth', () => ({
  clerkMiddleware: () => async (_ctx: unknown, next: () => Promise<void>) =>
    next(),
  getAuth: () => null,
}));

import { createApp } from '../app.js';
import {
  clearTables,
  seedArtist,
  seedEvent,
  seedVenue,
} from '../test/helpers/seed.js';

const app = createApp();

interface SeriesPayload {
  name: string;
  weekday: number | null;
}
interface DetailBody {
  data: { id: string; series: SeriesPayload | null };
}
interface ListBody {
  data: {
    data: Array<{ id: string; date: string; series?: SeriesPayload | null }>;
  };
}

const seedBingo = async (dates: string[]) => {
  const venue = await seedVenue();
  await seedArtist({ name: 'BASS BINGO', matchStatus: 'series', hidden: true });
  const nights = [];
  for (const date of dates) {
    nights.push(
      await seedEvent(venue.id, {
        artist: 'BASS BINGO',
        canonicalArtist: 'bass bingo',
        date,
        // A late show: its UTC instant falls on the next calendar day, but the
        // night is still the Denver date it was listed on.
        showTime: '23:30:00',
      }),
    );
  }
  return { venue, nights };
};

describe('event series field', () => {
  beforeEach(async () => {
    await clearTables();
  });

  it('names the shared weekday from the Denver calendar date', async () => {
    const { nights } = await seedBingo([
      '2099-06-05',
      '2099-06-12',
      '2099-06-19',
    ]);
    const first = nights[0];
    if (!first) throw new Error('no night seeded');

    const res = await app.request(`/v1/events/${first.id}`);
    const body: DetailBody = await res.json();

    expect(body.data.series).toEqual({ name: 'BASS BINGO', weekday: 5 });
  });

  it('carries no weekday when the nights fall on different days', async () => {
    const { nights } = await seedBingo(['2099-06-05', '2099-06-10']);
    const first = nights[0];
    if (!first) throw new Error('no night seeded');

    const res = await app.request(`/v1/events/${first.id}`);
    const body: DetailBody = await res.json();

    expect(body.data.series).toEqual({ name: 'BASS BINGO', weekday: null });
  });

  it('carries no weekday for a single upcoming night', async () => {
    const { nights } = await seedBingo(['2099-06-05']);
    const first = nights[0];
    if (!first) throw new Error('no night seeded');

    const res = await app.request(`/v1/events/${first.id}`);
    const body: DetailBody = await res.json();

    expect(body.data.series?.weekday).toBeNull();
  });

  it('counts nights by date, so two shows on one date carry no weekday', async () => {
    const { venue, nights } = await seedBingo(['2099-06-05']);
    // Same night, a second show: a later start keeps the row distinct.
    await seedEvent(venue.id, {
      artist: 'BASS BINGO',
      canonicalArtist: 'bass bingo',
      date: '2099-06-05',
      showTime: '21:00:00',
    });
    const first = nights[0];
    if (!first) throw new Error('no night seeded');

    const res = await app.request(`/v1/events/${first.id}`);
    const body: DetailBody = await res.json();

    expect(body.data.series?.weekday).toBeNull();
  });

  it('is null for an ordinary act', async () => {
    const venue = await seedVenue();
    const event = await seedEvent(venue.id, { date: '2099-06-05' });

    const res = await app.request(`/v1/events/${event.id}`);
    const body: DetailBody = await res.json();

    expect(body.data.series).toBeNull();
  });
});

describe('GET /v1/events/:id/related-nights', () => {
  beforeEach(async () => {
    await clearTables();
  });

  it('lists the other nights, excluding this one, capped at 3', async () => {
    const { nights } = await seedBingo([
      '2099-06-05',
      '2099-06-12',
      '2099-06-19',
      '2099-06-26',
      '2099-07-03',
    ]);
    const first = nights[0];
    if (!first) throw new Error('no night seeded');

    const res = await app.request(`/v1/events/${first.id}/related-nights`);
    const body: ListBody = await res.json();

    expect(body.data.data).toHaveLength(3);
    expect(body.data.data.map((row) => row.id)).not.toContain(first.id);
    expect(body.data.data.map((row) => row.date)).toEqual([
      '2099-06-12',
      '2099-06-19',
      '2099-06-26',
    ]);
  });

  it('answers an empty list for a night that is not in a series', async () => {
    const venue = await seedVenue();
    const event = await seedEvent(venue.id, { date: '2099-06-05' });
    await seedEvent(venue.id, { artist: 'Other Act', date: '2099-06-12' });

    const res = await app.request(`/v1/events/${event.id}/related-nights`);
    const body: ListBody = await res.json();

    expect(body.data.data).toEqual([]);
  });

  it('keeps series nights out of More at the venue', async () => {
    const { venue, nights } = await seedBingo(['2099-06-05', '2099-06-12']);
    const other = await seedEvent(venue.id, {
      artist: 'Other Act',
      date: '2099-06-20',
    });
    const first = nights[0];
    if (!first) throw new Error('no night seeded');

    const res = await app.request(`/v1/events/${first.id}/related`);
    const body: ListBody = await res.json();

    expect(body.data.data.map((row) => row.id)).toEqual([other.id]);
  });
});
