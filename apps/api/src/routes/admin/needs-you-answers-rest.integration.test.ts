import { describe, it, expect, beforeEach, vi } from 'vitest';

interface TestAuth {
  userId: string;
  sessionClaims: { metadata?: { role?: string } };
}

const { authState } = vi.hoisted(() => {
  const state: { current: TestAuth | null } = { current: null };
  return { authState: state };
});

vi.mock('@hono/clerk-auth', () => ({
  clerkMiddleware: () => async (_c: unknown, next: () => Promise<void>) =>
    next(),
  getAuth: () => authState.current,
}));

import { eq } from 'drizzle-orm';
import { createApp } from '../../app.js';
import {
  clearTables,
  seedArtist,
  seedEvent,
  seedPriceSubmission,
  seedVenue,
} from '../../test/helpers/seed.js';
import { testDb } from '../../test/helpers/db.js';
import { artists, auditLog, events, priceSubmissions } from '@concert-crawl/db';
import type { NeedsYouItem } from '@concert-crawl/types';
import { addDays, denverDate } from './lib/needs-you/keys.js';

const app = createApp();

function setAuth(role: 'admin' | 'user', userId = 'test-admin-1'): void {
  authState.current = { userId, sessionClaims: { metadata: { role } } };
}

const inDays = (days: number): string => addDays(denverDate(new Date()), days);

const itemsOf = async (kind: string): Promise<NeedsYouItem[]> => {
  const res = await app.request(`/v1/admin/needs-you?kind=${kind}`);
  expect(res.status).toBe(200);
  const body: { data: NeedsYouItem[] } = await res.json();
  return body.data;
};

const answer = (key: string, body: unknown): Promise<Response> =>
  app.request(`/v1/admin/needs-you/items/${encodeURIComponent(key)}/answer`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

const undo = (auditId: string): Promise<Response> =>
  app.request(`/v1/admin/needs-you/answers/${auditId}/undo`, {
    method: 'POST',
  });

interface AnswerBody {
  success: boolean;
  data: { auditId: string; undoable: boolean };
}

const auditRows = (action: string) =>
  testDb.select().from(auditLog).where(eq(auditLog.action, action));

describe('admin needs-you answers', () => {
  beforeEach(async () => {
    authState.current = null;
    await clearTables();
  });

  it('answers keep_this_match (confirming an auto-match) and undoes it', async () => {
    setAuth('admin');
    const venue = await seedVenue({ name: 'Levitt', slug: 'levitt' });
    const autoMatchedAt = new Date(Date.now() - 60_000);
    const artist = await seedArtist({
      name: 'Auto Act',
      matchStatus: 'ambiguous',
      spotifyArtistId: 'sp-auto',
      autoMatchedAt,
    });
    await seedEvent(venue.id, { artist: artist.name, date: inDays(10) });
    const [item] = await itemsOf('artist');
    expect(item?.key).toBe(`artist:${artist.id}:ambiguous`);

    const res = await answer(item?.key ?? '', { answer: 'keep_this_match' });
    expect(res.status).toBe(200);
    const body: AnswerBody = await res.json();
    expect(body.data.undoable).toBe(true);
    const [confirmed] = await testDb
      .select()
      .from(artists)
      .where(eq(artists.id, artist.id));
    expect(confirmed?.autoMatchedAt).toBeNull();
    expect(confirmed?.matchStatus).toBe('matched');

    expect((await undo(body.data.auditId)).status).toBe(200);
    const [restored] = await testDb
      .select()
      .from(artists)
      .where(eq(artists.id, artist.id));
    expect(restored?.autoMatchedAt?.getTime()).toBe(autoMatchedAt.getTime());
    expect(restored?.matchStatus).toBe('ambiguous');
    expect(await auditRows('needs_you.undo')).toHaveLength(1);
  });

  it('refuses an artist answer whose key names a status the row has since left, writing nothing', async () => {
    setAuth('admin');
    const venue = await seedVenue({ name: 'Levitt', slug: 'levitt' });
    const artist = await seedArtist({
      name: 'Moved On',
      matchStatus: 'ambiguous',
      spotifyArtistId: 'sp-moved',
    });
    await seedEvent(venue.id, { artist: artist.name, date: inDays(10) });
    const [item] = await itemsOf('artist');
    expect(item?.key).toBe(`artist:${artist.id}:ambiguous`);
    // Another admin rules on it while this one's screen still shows it.
    await testDb
      .update(artists)
      .set({ matchStatus: 'no_match', spotifyArtistId: null })
      .where(eq(artists.id, artist.id));

    const res = await answer(item?.key ?? '', { answer: 'no_photo' });
    expect(res.status).toBe(404);
    const [row] = await testDb
      .select()
      .from(artists)
      .where(eq(artists.id, artist.id));
    expect(row?.matchStatus).toBe('no_match');
    expect(await auditRows('needs_you.answer')).toHaveLength(0);
  });

  const seedCheckWithTwoUpdates = async () => {
    const venue = await seedVenue({ name: 'Levitt', slug: 'levitt' });
    const event = await seedEvent(venue.id, {
      artist: 'Two Updates',
      date: inDays(10),
    });
    const listed = await seedPriceSubmission(event.id, 'fan-listed', {
      priceMin: '50.00',
      status: 'disputed',
    });
    const first = await seedPriceSubmission(event.id, 'fan-first', {
      priceMin: '60.00',
      disputedSubmissionId: listed.id,
      createdAt: new Date(Date.now() - 120_000),
    });
    const second = await seedPriceSubmission(event.id, 'fan-second', {
      priceMin: '45.00',
      disputedSubmissionId: listed.id,
      createdAt: new Date(Date.now() - 60_000),
    });
    return { listed, first, second };
  };

  it('lists a check with several updates once, and publishes the update it showed', async () => {
    setAuth('admin');
    const { listed, first, second } = await seedCheckWithTwoUpdates();
    // The later update leads once it has more fans behind it.
    await testDb
      .update(priceSubmissions)
      .set({ corroborationCount: 2 })
      .where(eq(priceSubmissions.id, second.id));

    const items = await itemsOf('price-check');
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      contestId: listed.id,
      counterId: second.id,
      checkedPrice: '45.00',
    });
    const res = await answer(items[0]?.key ?? '', {
      answer: 'use_checked_price',
      reason: 'The ticket page says so.',
    });
    expect(res.status).toBe(200);
    const rows = await testDb.select().from(priceSubmissions);
    const statusOf = (id: string) => rows.find((row) => row.id === id)?.status;
    expect(statusOf(second.id)).toBe('corroborated');
    expect(statusOf(first.id)).toBe('archived');
  });

  it('refuses an answer for an update that no longer leads, publishing nothing', async () => {
    setAuth('admin');
    const { first, second } = await seedCheckWithTwoUpdates();
    const [item] = await itemsOf('price-check');
    expect(item).toMatchObject({ counterId: first.id });
    await testDb
      .update(priceSubmissions)
      .set({ corroborationCount: 2 })
      .where(eq(priceSubmissions.id, second.id));

    const res = await answer(item?.key ?? '', {
      answer: 'use_checked_price',
      reason: 'The ticket page says so.',
    });
    expect(res.status).toBe(404);
    const rows = await testDb.select().from(priceSubmissions);
    expect(rows.filter((row) => row.status === 'pending')).toHaveLength(2);
  });

  it('approve_all promotes every batch submission once, through the approve path', async () => {
    setAuth('admin');
    const venue = await seedVenue({ name: 'Levitt', slug: 'levitt' });
    const event = await seedEvent(venue.id, {
      artist: 'Batch Act',
      date: inDays(10),
    });
    const first = await seedPriceSubmission(event.id, 'user-1', {
      corroborationCount: 2,
      priceMin: '30',
    });
    const otherEvent = await seedEvent(venue.id, {
      artist: 'Second Batch Act',
      date: inDays(11),
    });
    const second = await seedPriceSubmission(otherEvent.id, 'user-2', {
      corroborationCount: 2,
      priceMin: '45',
    });
    const [item] = await itemsOf('price-batch');
    expect(item?.key).toMatch(/^price-batch:[0-9a-f]{12}$/);
    const batchKey = item?.key ?? '';

    const res = await answer(batchKey, { answer: 'approve_all' });
    expect(res.status).toBe(200);
    for (const submission of [first, second]) {
      const [approved] = await testDb
        .select()
        .from(priceSubmissions)
        .where(eq(priceSubmissions.id, submission.id));
      expect(approved?.status).toBe('corroborated');
    }
    const [projected] = await testDb
      .select()
      .from(events)
      .where(eq(events.id, event.id));
    expect(projected?.ticketPriceMin).toBe('30.00');
    expect(await auditRows('needs_you.answer')).toHaveLength(1);

    // The batch is now empty, so a second approve is a stale key.
    expect((await answer(batchKey, { answer: 'approve_all' })).status).toBe(
      404,
    );
  });

  it('approve_all skips a second box-office price in a tier and approves the rest', async () => {
    setAuth('admin');
    const venue = await seedVenue({ name: 'Levitt', slug: 'levitt' });
    const event = await seedEvent(venue.id, {
      artist: 'Box Office Act',
      date: inDays(10),
    });
    const boxOffice = {
      vendor: 'VenueBoxOffice',
      sourceCategory: 'boxoffice',
    } as const;
    await seedPriceSubmission(event.id, 'user-0', {
      ...boxOffice,
      status: 'corroborated',
    });
    const second = await seedPriceSubmission(event.id, 'user-1', {
      ...boxOffice,
      corroborationCount: 2,
      priceMin: '30',
    });
    const otherEvent = await seedEvent(venue.id, {
      artist: 'Free Tier Act',
      date: inDays(11),
    });
    const free = await seedPriceSubmission(otherEvent.id, 'user-2', {
      corroborationCount: 2,
      priceMin: '45',
    });
    const [item] = await itemsOf('price-batch');

    const res = await answer(item?.key ?? '', { answer: 'approve_all' });
    expect(res.status).toBe(200);
    const statusOf = async (id: string) =>
      (
        await testDb
          .select()
          .from(priceSubmissions)
          .where(eq(priceSubmissions.id, id))
      )[0]?.status;
    expect(await statusOf(second.id)).toBe('pending');
    expect(await statusOf(free.id)).toBe('corroborated');
  });
});
