// Integration tests for the admin artist match-review endpoints (#1115, plan
// PR-C Task 9, Step 25). Auth is stubbed at the Clerk boundary; the DB and the
// audit-log write are real.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';

const { authState } = vi.hoisted(() => ({
  authState: {
    current: null as {
      userId: string;
      sessionClaims: { metadata?: { role?: string } };
    } | null,
  },
}));

vi.mock('@hono/clerk-auth', () => ({
  clerkMiddleware: () => async (_ctx: unknown, next: () => Promise<void>) =>
    next(),
  getAuth: () => authState.current,
}));

import {
  artistReports,
  artists,
  auditLog,
  events,
  userArtistFollows,
  venues,
} from '@concert-crawl/db';
import { createApp } from '../../app.js';
import { testDb } from '../../test/helpers/db.js';
import { seedEvent, seedVenue } from '../../test/helpers/seed.js';
import { MATCH_ATTEMPT_LIMIT } from '../../lib/artist-exhaustion.js';
import { todayInDenver } from '../../lib/time.js';
import { addDays } from './lib/needs-you/keys.js';

const app = createApp();

const ADMIN_HEADERS = {
  Authorization: 'Bearer admin-token',
  'Content-Type': 'application/json',
};

const setAdminAuth = (): void => {
  authState.current = {
    userId: 'admin_artist_test',
    sessionClaims: { metadata: { role: 'admin' } },
  };
};

const seedArtist = async (
  values: Partial<typeof artists.$inferInsert> & { canonicalName: string },
): Promise<string> => {
  const [row] = await testDb
    .insert(artists)
    .values({
      name: values.canonicalName,
      slug: values.canonicalName.replace(/[^a-z0-9]+/g, '-'),
      ...values,
    })
    .returning({ id: artists.id });
  if (!row) throw new Error('seed failed');
  return row.id;
};

describe('admin artists routes', () => {
  beforeEach(async () => {
    await testDb
      .delete(auditLog)
      .where(eq(auditLog.actorId, 'admin_artist_test'));
    // Events before venues — the FK points that way. Both are cleared because
    // the list now joins through them, so a leftover show from another test
    // decides whether an artist is listed.
    await testDb.delete(events);
    await testDb.delete(venues);
    await testDb.delete(artists);
    // No FK from either to artists, so they are cleared by hand.
    await testDb.delete(artistReports);
    await testDb.delete(userArtistFollows);
    setAdminAuth();
  });

  describe('GET /v1/admin/artists', () => {
    it('filters to the ambiguous review queue', async () => {
      await seedArtist({ canonicalName: 'nirvana', matchStatus: 'ambiguous' });
      await seedArtist({ canonicalName: 'khruangbin', matchStatus: 'matched' });

      const res = await app.request(
        '/v1/admin/artists?status=ambiguous&upcoming=false',
        {
          headers: ADMIN_HEADERS,
        },
      );
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body.success).toBe(true);
      expect(body.data).toHaveLength(1);
      expect(body.data[0].canonicalName).toBe('nirvana');
    });

    it('treats an empty search as no filter', async () => {
      await seedArtist({ canonicalName: 'nirvana', matchStatus: 'ambiguous' });

      const res = await app.request(
        '/v1/admin/artists?search=&upcoming=false',
        {
          headers: ADMIN_HEADERS,
        },
      );
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body.data).toHaveLength(1);
    });

    // `%` and `_` are LIKE wildcards; a search must match them literally.
    it('matches LIKE metacharacters literally', async () => {
      await seedArtist({ canonicalName: 'a_b', matchStatus: 'ambiguous' });
      await seedArtist({ canonicalName: 'axb', matchStatus: 'ambiguous' });
      await seedArtist({ canonicalName: 'a%c', matchStatus: 'ambiguous' });

      const underscore = await app.request(
        '/v1/admin/artists?search=_&upcoming=false',
        { headers: ADMIN_HEADERS },
      );
      const underscoreBody = await underscore.json();
      expect(underscore.status).toBe(200);
      expect(
        underscoreBody.data.map(
          (row: { canonicalName: string }) => row.canonicalName,
        ),
      ).toEqual(['a_b']);

      const percent = await app.request(
        '/v1/admin/artists?search=%25&upcoming=false',
        { headers: ADMIN_HEADERS },
      );
      const percentBody = await percent.json();
      expect(percent.status).toBe(200);
      expect(
        percentBody.data.map(
          (row: { canonicalName: string }) => row.canonicalName,
        ),
      ).toEqual(['a%c']);
    });

    it('matches a backslash literally', async () => {
      // Explicit slugs: 'a\b' and 'a_b' both derive to 'a-b'.
      await seedArtist({
        canonicalName: 'a\\b',
        slug: 'a-backslash-b',
        matchStatus: 'ambiguous',
      });
      await seedArtist({
        canonicalName: 'a_b',
        slug: 'a-underscore-b',
        matchStatus: 'ambiguous',
      });
      await seedArtist({
        canonicalName: 'axb',
        slug: 'axb',
        matchStatus: 'ambiguous',
      });

      const res = await app.request(
        '/v1/admin/artists?search=%5C&upcoming=false',
        { headers: ADMIN_HEADERS },
      );
      const body = await res.json();
      expect(res.status).toBe(200);
      expect(
        body.data.map((row: { canonicalName: string }) => row.canonicalName),
      ).toEqual(['a\\b']);
    });

    it('filters to the not_an_artist tombstones', async () => {
      await seedArtist({
        canonicalName: 'bass bingo night',
        matchStatus: 'not_an_artist',
      });
      await seedArtist({ canonicalName: 'nirvana', matchStatus: 'ambiguous' });

      const res = await app.request(
        '/v1/admin/artists?status=not_an_artist&upcoming=false',
        { headers: ADMIN_HEADERS },
      );
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body.data).toHaveLength(1);
      expect(body.data[0].canonicalName).toBe('bass bingo night');
    });

    // An admin who types a name wants that artist wherever it sits, not that
    // artist inside whichever chip happens to be selected.
    it('searches across every status, ignoring the status filter', async () => {
      await seedArtist({ canonicalName: 'nirvana', matchStatus: 'matched' });

      const res = await app.request(
        '/v1/admin/artists?status=ambiguous&search=nirv',
        { headers: ADMIN_HEADERS },
      );
      const body = await res.json();

      expect(body.data).toHaveLength(1);
      expect(body.data[0].canonicalName).toBe('nirvana');
    });

    it('pages with offset and reports the filtered total', async () => {
      await seedArtist({ canonicalName: 'aaa', matchStatus: 'ambiguous' });
      await seedArtist({ canonicalName: 'bbb', matchStatus: 'ambiguous' });
      await seedArtist({ canonicalName: 'ccc', matchStatus: 'matched' });

      const res = await app.request(
        '/v1/admin/artists?status=ambiguous&limit=1&offset=1&upcoming=false',
        { headers: ADMIN_HEADERS },
      );
      const body = await res.json();

      expect(body.data).toHaveLength(1);
      expect(body.data[0].canonicalName).toBe('bbb');
      // The total counts the filter, not the page.
      expect(body.total).toBe(2);
    });

    it('lists exhausted rows and drops them from their original queue', async () => {
      await seedArtist({
        canonicalName: 'nirvana',
        matchStatus: 'ambiguous',
        matchAttempts: MATCH_ATTEMPT_LIMIT,
      });
      await seedArtist({
        canonicalName: 'nobody at all',
        matchStatus: 'no_match',
        matchAttempts: MATCH_ATTEMPT_LIMIT,
      });
      await seedArtist({ canonicalName: 'aaa', matchStatus: 'ambiguous' });

      const exhausted = await app.request(
        '/v1/admin/artists?status=exhausted&upcoming=false',
        { headers: ADMIN_HEADERS },
      );
      const exhaustedBody = await exhausted.json();
      expect(exhausted.status).toBe(200);
      expect(
        exhaustedBody.data.map(
          (row: { canonicalName: string }) => row.canonicalName,
        ),
      ).toEqual(expect.arrayContaining(['nirvana', 'nobody at all']));
      expect(exhaustedBody.total).toBe(2);
      expect(
        exhaustedBody.data.every(
          (row: { isExhausted: boolean }) => row.isExhausted,
        ),
      ).toBe(true);

      const ambiguous = await app.request(
        '/v1/admin/artists?status=ambiguous&upcoming=false',
        { headers: ADMIN_HEADERS },
      );
      const ambiguousBody = await ambiguous.json();
      expect(ambiguousBody.data).toHaveLength(1);
      expect(ambiguousBody.data[0].canonicalName).toBe('aaa');
      expect(ambiguousBody.data[0].isExhausted).toBe(false);

      const noMatch = await app.request(
        '/v1/admin/artists?status=no_match&upcoming=false',
        { headers: ADMIN_HEADERS },
      );
      expect((await noMatch.json()).data).toHaveLength(0);
    });

    // A match resets the counter, so attempts left on a `matched` row are a
    // leftover from before it resolved — not something the job gave up on. The
    // row belongs to `matched` only, and must not be listed in both queues.
    it('ignores a spent counter on a status that cannot be exhausted', async () => {
      await seedArtist({
        canonicalName: 'khruangbin',
        matchStatus: 'matched',
        matchAttempts: MATCH_ATTEMPT_LIMIT,
      });

      const matched = await app.request(
        '/v1/admin/artists?status=matched&upcoming=false',
        { headers: ADMIN_HEADERS },
      );
      const matchedBody = await matched.json();
      expect(matchedBody.data).toHaveLength(1);
      expect(matchedBody.data[0].canonicalName).toBe('khruangbin');
      expect(matchedBody.data[0].isExhausted).toBe(false);

      const exhausted = await app.request(
        '/v1/admin/artists?status=exhausted&upcoming=false',
        { headers: ADMIN_HEADERS },
      );
      expect((await exhausted.json()).data).toHaveLength(0);

      const counts = await app.request(
        '/v1/admin/artists/counts?upcoming=false',
        {
          headers: ADMIN_HEADERS,
        },
      );
      const countsBody = await counts.json();
      expect(countsBody.data.matched).toBe(1);
      expect(countsBody.data.exhausted).toBe(0);
    });

    it('rejects an unknown status with a 400', async () => {
      const res = await app.request('/v1/admin/artists?status=bogus', {
        headers: ADMIN_HEADERS,
      });
      expect(res.status).toBe(400);
    });

    it('requires an admin role', async () => {
      authState.current = {
        userId: 'user_plain',
        sessionClaims: { metadata: { role: 'user' } },
      };
      const res = await app.request('/v1/admin/artists', {
        headers: ADMIN_HEADERS,
      });
      expect(res.status).toBe(403);
    });
  });

  // The list carries an open wrong_photo report count beside the total.
  describe('GET /v1/admin/artists wrong-photo count', () => {
    const listBody = z.object({
      data: z.array(z.record(z.string(), z.unknown())),
    });

    const listOne = async (
      canonicalName: string,
    ): Promise<Record<string, unknown>> => {
      const res = await app.request(
        `/v1/admin/artists?search=${encodeURIComponent(canonicalName)}`,
        { headers: ADMIN_HEADERS },
      );
      expect(res.status).toBe(200);
      const parsed = listBody.safeParse(await res.json());
      expect(parsed.success).toBe(true);
      if (!parsed.success) {
        throw new Error(`unexpected list body: ${parsed.error.message}`);
      }
      const row = parsed.data.data.find(
        (item) => item.canonicalName === canonicalName,
      );
      if (!row) throw new Error(`no row for ${canonicalName}`);
      return row;
    };

    it('counts only open wrong_photo reports', async () => {
      const id = await seedArtist({
        canonicalName: 'photo reported',
        matchStatus: 'matched',
      });
      const otherId = await seedArtist({
        canonicalName: 'photo elsewhere',
        matchStatus: 'matched',
      });
      await testDb.insert(artistReports).values([
        { artistId: id, reporterId: 'fan_1', reason: 'wrong_photo' },
        { artistId: id, reporterId: 'fan_2', reason: 'wrong_photo' },
        // Another reason counts as open but not as wrong photo.
        { artistId: id, reporterId: 'fan_3', reason: 'different_artist' },
        // Resolved wrong_photo reports are not open.
        {
          artistId: id,
          reporterId: 'fan_4',
          reason: 'wrong_photo',
          status: 'fixed',
          resolvedAt: new Date(),
        },
        {
          artistId: id,
          reporterId: 'fan_5',
          reason: 'wrong_photo',
          status: 'dismissed',
          resolvedAt: new Date(),
        },
        // Another artist's report stays with that artist.
        { artistId: otherId, reporterId: 'fan_1', reason: 'wrong_photo' },
      ]);

      const row = await listOne('photo reported');
      expect(row.openReportCount).toBe(3);
      expect(row.wrongPhotoReportCount).toBe(2);
      expect((await listOne('photo elsewhere')).wrongPhotoReportCount).toBe(1);
    });

    it('is zero for an artist with no reports', async () => {
      await seedArtist({
        canonicalName: 'photo clean',
        matchStatus: 'matched',
      });

      const row = await listOne('photo clean');
      expect(row.openReportCount).toBe(0);
      expect(row.wrongPhotoReportCount).toBe(0);
    });
  });

  describe('GET /v1/admin/artists series suggestion', () => {
    // Four Sundays and one Monday-based set, all inside the Denver window.
    const nextSundays = (count: number): string[] => {
      const start = new Date(`${todayInDenver()}T12:00:00Z`);
      const ahead = (7 - start.getUTCDay()) % 7 || 7;
      return Array.from({ length: count }, (_, i) =>
        new Date(start.getTime() + (ahead + i * 7) * 86_400_000)
          .toISOString()
          .slice(0, 10),
      );
    };

    const seedNights = async (
      canonical: string,
      venueName: string,
      dates: string[],
    ) => {
      const venue = await seedVenue({
        name: venueName,
        slug: `${venueName}-${canonical}`.toLowerCase().replace(/\W+/g, '-'),
      });
      for (const date of dates) {
        await seedEvent(venue.id, {
          artist: canonical,
          canonicalArtist: canonical,
          date,
        });
      }
    };

    const listAll = async () => {
      const res = await app.request('/v1/admin/artists?upcoming=false', {
        headers: ADMIN_HEADERS,
      });
      expect(res.status).toBe(200);
      return (await res.json()).data as Array<Record<string, unknown>>;
    };

    const seriesOf = (rows: Array<Record<string, unknown>>, name: string) =>
      rows.find((row) => row.canonicalName === name)?.series;

    it('suggests three or more nights on one weekday at one venue', async () => {
      await seedArtist({ canonicalName: 'jazz jam', matchStatus: 'unmatched' });
      await seedNights('jazz jam', 'Hi-Dive', nextSundays(4));

      expect(seriesOf(await listAll(), 'jazz jam')).toMatchObject({
        venueName: 'Hi-Dive',
        weekday: 7,
        nights: 4,
      });
    });

    it('does not suggest two nights, a matched row or a Spotify id', async () => {
      await seedArtist({
        canonicalName: 'two nights',
        matchStatus: 'unmatched',
      });
      await seedNights('two nights', 'Hi-Dive', nextSundays(2));
      await seedArtist({ canonicalName: 'real band', matchStatus: 'matched' });
      await seedNights('real band', 'Hi-Dive', nextSundays(4));
      await seedArtist({
        canonicalName: 'has spotify',
        matchStatus: 'unmatched',
        spotifyArtistId: 'sp-1',
      });
      await seedNights('has spotify', 'Hi-Dive', nextSundays(4));

      const rows = await listAll();
      expect(seriesOf(rows, 'two nights')).toBeNull();
      expect(seriesOf(rows, 'real band')).toBeNull();
      expect(seriesOf(rows, 'has spotify')).toBeNull();
    });

    it('does not suggest nights spread over two venues', async () => {
      await seedArtist({ canonicalName: 'split', matchStatus: 'unmatched' });
      const [first = '', second = '', third = '', fourth = ''] = nextSundays(4);
      await seedNights('split', 'Hi-Dive', [first, second]);
      await seedNights('split', 'Globe Hall', [third, fourth]);

      expect(seriesOf(await listAll(), 'split')).toBeNull();
    });

    it('returns stats for a ruled series and lists it under status=series', async () => {
      await seedArtist({ canonicalName: 'bass bingo', matchStatus: 'series' });
      await seedNights('bass bingo', 'Cervantes', nextSundays(3));
      await seedArtist({ canonicalName: 'other', matchStatus: 'matched' });

      const res = await app.request(
        '/v1/admin/artists?status=series&upcoming=false',
        { headers: ADMIN_HEADERS },
      );
      const rows = (await res.json()).data as Array<Record<string, unknown>>;
      expect(rows.map((row) => row.canonicalName)).toEqual(['bass bingo']);
      expect(rows[0]?.series).toMatchObject({ nights: 3, weekday: 7 });
    });
  });

  describe('GET /v1/admin/artists/counts', () => {
    it('returns a count per match status', async () => {
      await seedArtist({ canonicalName: 'aaa', matchStatus: 'ambiguous' });
      await seedArtist({ canonicalName: 'bbb', matchStatus: 'ambiguous' });
      await seedArtist({ canonicalName: 'ccc', matchStatus: 'matched' });

      const res = await app.request('/v1/admin/artists/counts?upcoming=false', {
        headers: ADMIN_HEADERS,
      });
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body.data).toEqual({
        to_check: 2,
        to_check_soon: 0,
        to_check_later: 0,
        to_check_none: 2,
        reported: 0,
        unmatched: 0,
        matched: 1,
        ambiguous: 2,
        no_match: 0,
        not_an_artist: 0,
        series: 0,
        exhausted: 0,
        auto_matched: 0,
      });
    });

    it('returns the name lock with each row', async () => {
      const lockedAt = new Date('2026-11-11T00:00:00Z');
      await seedArtist({
        canonicalName: 'mgmt',
        matchStatus: 'matched',
        nameLockedAt: lockedAt,
      });

      const listed = await (
        await app.request('/v1/admin/artists?status=matched&upcoming=false', {
          headers: ADMIN_HEADERS,
        })
      ).json();
      expect(listed.data[0].nameLockedAt).toBe(lockedAt.toISOString());
    });

    it('counts and lists an auto-matched row apart from matched', async () => {
      await seedArtist({ canonicalName: 'ccc', matchStatus: 'matched' });
      await seedArtist({
        canonicalName: 'bahamas',
        matchStatus: 'matched',
        autoMatchedAt: new Date('2026-11-10T00:00:00Z'),
      });

      const counts = await (
        await app.request('/v1/admin/artists/counts?upcoming=false', {
          headers: ADMIN_HEADERS,
        })
      ).json();
      expect(counts.data).toMatchObject({ matched: 1, auto_matched: 1 });

      const listed = await (
        await app.request(
          '/v1/admin/artists?status=auto_matched&upcoming=false',
          { headers: ADMIN_HEADERS },
        )
      ).json();
      expect(
        listed.data.map((row: { canonicalName: string }) => row.canonicalName),
      ).toEqual(['bahamas']);
      expect(listed.data[0].autoMatchedAt).not.toBeNull();

      const matched = await (
        await app.request('/v1/admin/artists?status=matched&upcoming=false', {
          headers: ADMIN_HEADERS,
        })
      ).json();
      expect(
        matched.data.map((row: { canonicalName: string }) => row.canonicalName),
      ).toEqual(['ccc']);
    });

    it('counts a not_an_artist row', async () => {
      await seedArtist({
        canonicalName: 'bass bingo night',
        matchStatus: 'not_an_artist',
      });

      const res = await app.request('/v1/admin/artists/counts?upcoming=false', {
        headers: ADMIN_HEADERS,
      });
      const body = await res.json();

      expect(body.data.not_an_artist).toBe(1);
    });

    it('counts a series row under its own key', async () => {
      await seedArtist({ canonicalName: 'bass bingo', matchStatus: 'series' });

      const res = await app.request('/v1/admin/artists/counts?upcoming=false', {
        headers: ADMIN_HEADERS,
      });
      const body = await res.json();

      expect(body.data.series).toBe(1);
      expect(body.data.not_an_artist).toBe(0);
    });

    // Counted once, under `exhausted`. A row counted in both buckets never
    // lets the ambiguous number visibly drop, which is the entire point of
    // giving up on it.
    it('moves an exhausted row out of the bucket it came from', async () => {
      await seedArtist({
        canonicalName: 'nirvana',
        matchStatus: 'ambiguous',
        matchAttempts: MATCH_ATTEMPT_LIMIT,
      });
      await seedArtist({
        canonicalName: 'nobody at all',
        matchStatus: 'no_match',
        matchAttempts: MATCH_ATTEMPT_LIMIT,
      });
      await seedArtist({ canonicalName: 'aaa', matchStatus: 'ambiguous' });

      const res = await app.request('/v1/admin/artists/counts?upcoming=false', {
        headers: ADMIN_HEADERS,
      });
      const body = await res.json();

      expect(body.data).toEqual({
        // Exhausted rows still wait on a person, so To check keeps them.
        to_check: 3,
        to_check_soon: 0,
        to_check_later: 0,
        to_check_none: 3,
        reported: 0,
        unmatched: 0,
        matched: 0,
        ambiguous: 1,
        no_match: 0,
        not_an_artist: 0,
        series: 0,
        exhausted: 2,
        auto_matched: 0,
      });
    });
  });

  describe('the To check tab (redesign 4c)', () => {
    // Ten days out sits inside the 60-day window wherever Denver's date falls
    // against UTC; 2099 sits after it.
    const SOON = new Date(Date.now() + 10 * 86_400_000)
      .toISOString()
      .slice(0, 10);
    const LATER = '2099-01-01';

    const list = async (query: string) => {
      const res = await app.request(`/v1/admin/artists?${query}`, {
        headers: ADMIN_HEADERS,
      });
      expect(res.status).toBe(200);
      return (await res.json()).data as Array<Record<string, unknown>>;
    };

    const seedShow = async (canonical: string, date: string) => {
      const venue = await seedVenue({
        name: `Venue for ${canonical}`,
        slug: `venue-${canonical}-${date}`,
      });
      await seedEvent(venue.id, {
        artist: canonical,
        canonicalArtist: canonical,
        date,
      });
    };

    it('lists every undecided row and leaves decided ones out', async () => {
      await seedArtist({ canonicalName: 'unsure', matchStatus: 'ambiguous' });
      await seedArtist({ canonicalName: 'unseen', matchStatus: 'unmatched' });
      await seedArtist({ canonicalName: 'nothing', matchStatus: 'no_match' });
      await seedArtist({
        canonicalName: 'auto',
        matchStatus: 'matched',
        autoMatchedAt: new Date(),
      });
      await seedArtist({ canonicalName: 'confirmed', matchStatus: 'matched' });
      await seedArtist({
        canonicalName: 'a tour',
        matchStatus: 'not_an_artist',
      });
      const reportedId = await seedArtist({
        canonicalName: 'reported',
        matchStatus: 'matched',
      });
      await testDb.insert(artistReports).values({
        artistId: reportedId,
        reporterId: 'fan_1',
        reason: 'different_artist',
      });

      const rows = await list('status=to_check&upcoming=false');
      // Reported first, then unsure, then unchecked or no match, then the
      // auto-matched glance; alphabetical within a rank when no show orders it.
      expect(rows.map((row) => row.canonicalName)).toEqual([
        'reported',
        'unsure',
        'nothing',
        'unseen',
        'auto',
      ]);
    });

    it('orders soonest show first within a rank and carries the next show', async () => {
      // Named against the date order, so only the date sort can pass.
      await seedArtist({ canonicalName: 'aaa late', matchStatus: 'ambiguous' });
      await seedArtist({
        canonicalName: 'zzz early',
        matchStatus: 'ambiguous',
      });
      await seedShow('aaa late', LATER);
      await seedShow('zzz early', SOON);

      const rows = await list('status=to_check');
      expect(rows.map((row) => row.canonicalName)).toEqual([
        'zzz early',
        'aaa late',
      ]);
      expect(rows[0]?.nextShow).toEqual({
        date: SOON,
        venueName: 'Venue for zzz early',
      });
    });

    it('takes the venue of the earlier set when two shows share the next date', async () => {
      await seedArtist({ canonicalName: 'two sets', matchStatus: 'ambiguous' });
      const late = await seedVenue({
        name: 'Aaa Late Room',
        slug: 'late-room',
      });
      const early = await seedVenue({
        name: 'Zzz Early Room',
        slug: 'early-room',
      });
      await seedEvent(late.id, {
        artist: 'two sets',
        canonicalArtist: 'two sets',
        date: SOON,
        showTime: '21:00',
      });
      await seedEvent(early.id, {
        artist: 'two sets',
        canonicalArtist: 'two sets',
        date: SOON,
        showTime: '18:00',
      });

      const [row] = await list('status=to_check');
      expect(row?.nextShow).toEqual({
        date: SOON,
        venueName: 'Zzz Early Room',
      });
    });

    it('filters by show window', async () => {
      await seedArtist({ canonicalName: 'soon', matchStatus: 'ambiguous' });
      await seedArtist({ canonicalName: 'later', matchStatus: 'ambiguous' });
      await seedArtist({ canonicalName: 'never', matchStatus: 'ambiguous' });
      await seedShow('soon', SOON);
      await seedShow('later', LATER);

      const names = async (query: string) =>
        (await list(`status=to_check&${query}`)).map(
          (row) => row.canonicalName,
        );
      const counts = async (query: string) =>
        (
          await (
            await app.request(`/v1/admin/artists/counts?${query}`, {
              headers: ADMIN_HEADERS,
            })
          ).json()
        ).data;

      expect(await names('window=soon&upcoming=false')).toEqual(['soon']);
      expect(await names('window=later&upcoming=false')).toEqual(['later']);
      expect(await names('window=none&upcoming=false')).toEqual(['never']);
      expect(await counts('upcoming=false')).toMatchObject({
        to_check: 3,
        to_check_soon: 1,
        to_check_later: 1,
        to_check_none: 1,
      });

      // The window sits on top of `upcoming`, so with it on, No show is empty
      // in both the list and its chip, and the chips add up to the tab.
      expect(await names('window=none')).toEqual([]);
      expect(await counts('')).toMatchObject({
        to_check: 2,
        to_check_soon: 1,
        to_check_later: 1,
        to_check_none: 0,
      });
    });

    it('counts a fan Watching by hand and through Spotify once', async () => {
      await seedArtist({ canonicalName: 'twice', matchStatus: 'matched' });
      await seedShow('twice', SOON);
      await testDb.insert(userArtistFollows).values([
        { userId: 'fan_1', artistName: 'Twice', canonicalName: 'twice' },
        {
          userId: 'fan_1',
          artistName: 'Twice',
          canonicalName: 'twice',
          source: 'spotify_followed',
          spotifyArtistId: 'sp_twice',
        },
      ]);
      const [row] = await list('status=matched');
      expect(row?.watchingCount).toBe(1);
    });

    // The window is Needs you's 60-day artist window (README "Decided"), so
    // the two must agree on day 60: it counts as soon on both.
    it('counts a show exactly 60 days out as soon, as Needs you does', async () => {
      // Midday in Denver, so this test's "today" and the one the route binds
      // into its SQL (`todayInDenver()`, computed in JS from `Date`) are the
      // same day however long the requests take. Only `Date` is faked; the DB
      // driver's timers stay real.
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2030-06-15T12:00:00-06:00'));
      try {
        const today = todayInDenver();
        expect(today).toBe('2030-06-15');
        await seedArtist({ canonicalName: 'day 60', matchStatus: 'ambiguous' });
        await seedArtist({ canonicalName: 'day 61', matchStatus: 'ambiguous' });
        await seedShow('day 60', addDays(today, 60));
        await seedShow('day 61', addDays(today, 61));

        const names = async (query: string) =>
          (await list(`status=to_check&${query}`)).map(
            (row) => row.canonicalName,
          );
        expect(await names('window=soon')).toEqual(['day 60']);
        expect(await names('window=later')).toEqual(['day 61']);

        const res = await app.request('/v1/admin/artists/counts', {
          headers: ADMIN_HEADERS,
        });
        expect((await res.json()).data).toMatchObject({
          to_check_soon: 1,
          to_check_later: 1,
        });
      } finally {
        vi.useRealTimers();
      }
    });

    it('rejects a window with a search, which ignores it', async () => {
      for (const query of [
        'status=to_check&window=soon&search=nirvana',
        'window=later&search=nirvana',
      ]) {
        const res = await app.request(`/v1/admin/artists?${query}`, {
          headers: ADMIN_HEADERS,
        });
        expect(res.status).toBe(400);
      }
      // An empty search is no search, so the window still applies.
      const ok = await app.request(
        '/v1/admin/artists?status=to_check&window=soon&search=',
        { headers: ADMIN_HEADERS },
      );
      expect(ok.status).toBe(200);
    });

    it('rejects a window off the To check tab', async () => {
      for (const query of ['status=matched&window=soon', 'window=soon']) {
        const res = await app.request(`/v1/admin/artists?${query}`, {
          headers: ADMIN_HEADERS,
        });
        expect(res.status).toBe(400);
      }
      const ok = await app.request(
        '/v1/admin/artists?status=to_check&window=soon',
        { headers: ADMIN_HEADERS },
      );
      expect(ok.status).toBe(200);
    });

    it('rejects an unknown window', async () => {
      const res = await app.request('/v1/admin/artists?window=someday', {
        headers: ADMIN_HEADERS,
      });
      expect(res.status).toBe(400);
    });

    it('returns upcoming and Watching counts, and candidates only on To check', async () => {
      await seedArtist({
        canonicalName: 'popular',
        matchStatus: 'matched',
        spotifyCandidatesFetchedAt: new Date(),
        spotifyCandidates: [
          {
            id: 'sp1',
            name: 'Popular',
            imageUrl: null,
            genres: null,
            spotifyUrl: null,
          },
        ],
      });
      await seedShow('popular', SOON);
      await seedShow('popular', LATER);
      await testDb.insert(userArtistFollows).values([
        { userId: 'fan_1', artistName: 'Popular', canonicalName: 'popular' },
        { userId: 'fan_2', artistName: 'Popular', canonicalName: 'popular' },
        {
          userId: 'fan_3',
          artistName: 'Popular',
          canonicalName: 'popular',
          source: 'spotify_top',
          rank: 1,
        },
      ]);

      const [matched] = await list('status=matched');
      expect(matched?.upcomingCount).toBe(2);
      // Listening history is not Watching.
      expect(matched?.watchingCount).toBe(2);
      expect(matched?.candidates).toBeNull();

      await testDb
        .update(artists)
        .set({ matchStatus: 'ambiguous' })
        .where(eq(artists.canonicalName, 'popular'));
      const [toCheck] = await list('status=to_check');
      expect(toCheck?.candidates).toEqual([
        {
          id: 'sp1',
          name: 'Popular',
          imageUrl: null,
          genres: null,
          spotifyUrl: null,
        },
      ]);
    });
  });

  // The `upcoming` filter, which is ON by default. It must agree with the
  // public artist page's own upcoming query — a row the admin hides is a row
  // nobody will fix, so hiding one the site is still rendering is the failure
  // this block exists to catch.
  describe('the upcoming filter', () => {
    // Fixed rather than derived from the clock: the boundary these tests care
    // about is past-vs-future, and a date computed at run time makes a failure
    // depend on when it ran.
    const FUTURE = '2099-01-01';
    const PAST = '2000-01-01';

    const listNames = async (query: string): Promise<string[]> => {
      const res = await app.request(`/v1/admin/artists?${query}`, {
        headers: ADMIN_HEADERS,
      });
      expect(res.status).toBe(200);
      const body = await res.json();
      return body.data.map(
        (row: { canonicalName: string }) => row.canonicalName,
      );
    };

    it('hides an artist whose only show has already happened', async () => {
      await seedArtist({ canonicalName: 'gone last year' });
      const venue = await seedVenue();
      await seedEvent(venue.id, {
        artist: 'gone last year',
        canonicalArtist: 'gone last year',
        date: PAST,
      });

      expect(await listNames('')).toEqual([]);
      // Nothing was deleted — untick and the row is there.
      expect(await listNames('upcoming=false')).toEqual(['gone last year']);
    });

    it('lists an artist billed as the headliner of a future show', async () => {
      await seedArtist({ canonicalName: 'still playing' });
      const venue = await seedVenue();
      await seedEvent(venue.id, {
        artist: 'still playing',
        canonicalArtist: 'still playing',
        date: FUTURE,
      });

      expect(await listNames('')).toEqual(['still playing']);
    });

    // #1203 — the artist↔event join is a three-arm OR, and only the first arm
    // is the indexed `canonical_artist` column. An act that only ever appears
    // inside a co-headline or support billing has a public page, so filtering
    // on the fast path alone would hide exactly the rows the site renders.
    it('counts a co-headliner and a support billing, not just canonicalArtist', async () => {
      await seedArtist({ canonicalName: 'co headliner' });
      await seedArtist({ canonicalName: 'opener' });
      const venue = await seedVenue();
      await seedEvent(venue.id, {
        artist: 'top of the bill',
        canonicalArtist: 'top of the bill',
        canonicalHeadliners: ['co headliner', 'top of the bill'],
        canonicalSupporting: ['opener'],
        date: FUTURE,
      });

      expect((await listNames('')).sort()).toEqual(['co headliner', 'opener']);
    });

    // A cancelled or postponed night is still a page a visitor can land on,
    // and every other list surface keeps it.
    it('counts a cancelled future show', async () => {
      await seedArtist({ canonicalName: 'called off' });
      const venue = await seedVenue();
      await seedEvent(venue.id, {
        artist: 'called off',
        canonicalArtist: 'called off',
        date: FUTURE,
        status: 'cancelled',
      });

      expect(await listNames('')).toEqual(['called off']);
    });

    it.each([
      ['hidden from consumers', { hiddenFromConsumer: true }],
      ['gone from the venue site', { firstMissingAt: new Date() }],
    ])('does not count a future show %s', async (_label, overrides) => {
      await seedArtist({ canonicalName: 'invisible act' });
      const venue = await seedVenue();
      await seedEvent(venue.id, {
        artist: 'invisible act',
        canonicalArtist: 'invisible act',
        date: FUTURE,
        ...overrides,
      });

      expect(await listNames('')).toEqual([]);
    });

    it('does not count a future show at a deactivated venue', async () => {
      await seedArtist({ canonicalName: 'shuttered room act' });
      const venue = await seedVenue({ active: false });
      await seedEvent(venue.id, {
        artist: 'shuttered room act',
        canonicalArtist: 'shuttered room act',
        date: FUTURE,
      });

      expect(await listNames('')).toEqual([]);
    });

    // A row the admin has to untick a box to find is a row they will conclude
    // we do not have.
    it('is bypassed by a search', async () => {
      await seedArtist({ canonicalName: 'gone last year' });
      const venue = await seedVenue();
      await seedEvent(venue.id, {
        artist: 'gone last year',
        canonicalArtist: 'gone last year',
        date: PAST,
      });

      expect(await listNames('search=gone')).toEqual(['gone last year']);
    });

    // A chip promising a number its own table cannot produce is worse than no
    // number, so /counts takes the same param and must move with the list.
    it('counts agree with the list under both values', async () => {
      await seedArtist({
        canonicalName: 'playing soon',
        matchStatus: 'ambiguous',
      });
      await seedArtist({
        canonicalName: 'played already',
        matchStatus: 'ambiguous',
      });
      const venue = await seedVenue();
      await seedEvent(venue.id, {
        artist: 'playing soon',
        canonicalArtist: 'playing soon',
        date: FUTURE,
      });
      await seedEvent(venue.id, {
        artist: 'played already',
        canonicalArtist: 'played already',
        date: PAST,
      });

      const filtered = await app.request('/v1/admin/artists/counts', {
        headers: ADMIN_HEADERS,
      });
      expect((await filtered.json()).data.ambiguous).toBe(1);

      const everything = await app.request(
        '/v1/admin/artists/counts?upcoming=false',
        { headers: ADMIN_HEADERS },
      );
      expect((await everything.json()).data.ambiguous).toBe(2);
    });

    it('rejects a non-boolean upcoming value on both endpoints', async () => {
      const list = await app.request('/v1/admin/artists?upcoming=yes', {
        headers: ADMIN_HEADERS,
      });
      expect(list.status).toBe(400);

      const counts = await app.request(
        '/v1/admin/artists/counts?upcoming=yes',
        {
          headers: ADMIN_HEADERS,
        },
      );
      expect(counts.status).toBe(400);
    });
  });

  describe('PATCH /v1/admin/artists/:id', () => {
    it('promotes an ambiguous row to matched and writes an audit row', async () => {
      const id = await seedArtist({
        canonicalName: 'nirvana',
        matchStatus: 'ambiguous',
      });

      const res = await app.request(`/v1/admin/artists/${id}`, {
        method: 'PATCH',
        headers: ADMIN_HEADERS,
        body: JSON.stringify({ spotifyArtistId: 'sp_nirvana' }),
      });
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body.data.matchStatus).toBe('matched');
      expect(body.data.spotifyArtistId).toBe('sp_nirvana');
      expect(body.data.matchConfidence).toBeNull();

      const audits = await testDb
        .select()
        .from(auditLog)
        .where(
          and(
            eq(auditLog.actorId, 'admin_artist_test'),
            eq(auditLog.action, 'artist.match.update'),
          ),
        );
      expect(audits).toHaveLength(1);
      expect(audits[0]?.targetId).toBe(id);
    });

    it('clears the auto-match mark when an admin confirms the same pick', async () => {
      const id = await seedArtist({
        canonicalName: 'bahamas',
        matchStatus: 'matched',
        spotifyArtistId: 'sp_bahamas',
        autoMatchedAt: new Date('2026-11-10T00:00:00Z'),
      });

      const res = await app.request(`/v1/admin/artists/${id}`, {
        method: 'PATCH',
        headers: ADMIN_HEADERS,
        body: JSON.stringify({ spotifyArtistId: 'sp_bahamas' }),
      });

      expect(res.status).toBe(200);
      const [row] = await testDb
        .select({ autoMatchedAt: artists.autoMatchedAt })
        .from(artists)
        .where(eq(artists.id, id));
      expect(row?.autoMatchedAt).toBeNull();
    });

    const confirm = (id: string, spotifyArtistId: string) =>
      app.request(`/v1/admin/artists/${id}`, {
        method: 'PATCH',
        headers: ADMIN_HEADERS,
        body: JSON.stringify({ spotifyArtistId, confirmAutoMatch: true }),
      });

    it('refuses Looks right when the pick has moved to another id', async () => {
      const id = await seedArtist({
        canonicalName: 'bahamas',
        matchStatus: 'matched',
        spotifyArtistId: 'sp_new',
        autoMatchedAt: new Date('2026-11-10T00:00:00Z'),
      });
      expect((await confirm(id, 'sp_old')).status).toBe(409);
    });

    it('refuses Looks right when a human or exact match already answered', async () => {
      const id = await seedArtist({
        canonicalName: 'bahamas',
        matchStatus: 'matched',
        spotifyArtistId: 'sp_new',
        autoMatchedAt: null,
      });
      expect((await confirm(id, 'sp_new')).status).toBe(409);
    });

    it('confirms a current pick and audits it as a confirm', async () => {
      const auto = new Date('2026-11-10T00:00:00Z');
      const id = await seedArtist({
        canonicalName: 'bahamas',
        matchStatus: 'matched',
        spotifyArtistId: 'sp_new',
        autoMatchedAt: auto,
      });

      expect((await confirm(id, 'sp_new')).status).toBe(200);
      const audits = await testDb
        .select()
        .from(auditLog)
        .where(eq(auditLog.action, 'artist.match.confirm_auto'));
      expect(audits).toHaveLength(1);
      expect(audits[0]?.targetId).toBe(id);
      expect(audits[0]?.metadata).toMatchObject({
        previousAutoMatchedAt: auto.toISOString(),
      });
    });

    it('demotes to no_match when the id is cleared', async () => {
      const id = await seedArtist({
        canonicalName: 'nirvana',
        matchStatus: 'matched',
        spotifyArtistId: 'sp_wrong',
      });

      const res = await app.request(`/v1/admin/artists/${id}`, {
        method: 'PATCH',
        headers: ADMIN_HEADERS,
        body: JSON.stringify({ spotifyArtistId: null }),
      });
      const body = await res.json();

      expect(body.data.matchStatus).toBe('no_match');
      expect(body.data.spotifyArtistId).toBeNull();
    });

    // The ruling and the visibility switch record the same fact, but only
    // `hidden` is read by the public surfaces — so before this, a row ruled
    // not-an-artist kept its follow button, its slot on the bill and its page.
    it('hides a row ruled not-an-artist', async () => {
      const id = await seedArtist({
        canonicalName: 'son little: cityfolk tour 2026',
        matchStatus: 'ambiguous',
      });

      const res = await app.request(`/v1/admin/artists/${id}`, {
        method: 'PATCH',
        headers: ADMIN_HEADERS,
        body: JSON.stringify({
          spotifyArtistId: null,
          matchStatus: 'not_an_artist',
        }),
      });
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body.data.matchStatus).toBe('not_an_artist');
      expect(body.data.hidden).toBe(true);
    });

    it("un-hides a not-an-artist row sent back as unmatched (It's an artist)", async () => {
      const id = await seedArtist({
        canonicalName: 'bassline events',
        matchStatus: 'not_an_artist',
        hidden: true,
      });

      const res = await app.request(`/v1/admin/artists/${id}`, {
        method: 'PATCH',
        headers: ADMIN_HEADERS,
        body: JSON.stringify({
          spotifyArtistId: null,
          matchStatus: 'unmatched',
        }),
      });
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body.data.matchStatus).toBe('unmatched');
      expect(body.data.hidden).toBe(false);
    });

    it('hides a row ruled a series and drops its Spotify identity', async () => {
      const id = await seedArtist({
        canonicalName: 'bass bingo',
        matchStatus: 'matched',
        spotifyArtistId: 'sp_bass_bingo',
        photoUrl: 'https://i.scdn.co/image/bass-bingo',
      });

      const res = await app.request(`/v1/admin/artists/${id}`, {
        method: 'PATCH',
        headers: ADMIN_HEADERS,
        body: JSON.stringify({ spotifyArtistId: null, matchStatus: 'series' }),
      });
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body.data.matchStatus).toBe('series');
      expect(body.data.hidden).toBe(true);
      expect(body.data.spotifyArtistId).toBeNull();
      expect(body.data.photoUrl).toBeNull();
    });

    it("un-hides a series row sent back as unmatched (It's an artist)", async () => {
      const id = await seedArtist({
        canonicalName: 'swing nights',
        matchStatus: 'series',
        hidden: true,
      });

      const res = await app.request(`/v1/admin/artists/${id}`, {
        method: 'PATCH',
        headers: ADMIN_HEADERS,
        body: JSON.stringify({
          spotifyArtistId: null,
          matchStatus: 'unmatched',
        }),
      });
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body.data.matchStatus).toBe('unmatched');
      expect(body.data.hidden).toBe(false);
    });

    it('keeps the hide when a series is re-ruled not an artist, and back', async () => {
      const id = await seedArtist({
        canonicalName: 'swing nights',
        matchStatus: 'series',
        hidden: true,
      });

      const toNotArtist = await app.request(`/v1/admin/artists/${id}`, {
        method: 'PATCH',
        headers: ADMIN_HEADERS,
        body: JSON.stringify({
          spotifyArtistId: null,
          matchStatus: 'not_an_artist',
        }),
      });
      expect((await toNotArtist.json()).data.hidden).toBe(true);

      const toSeries = await app.request(`/v1/admin/artists/${id}`, {
        method: 'PATCH',
        headers: ADMIN_HEADERS,
        body: JSON.stringify({ spotifyArtistId: null, matchStatus: 'series' }),
      });
      const body = await toSeries.json();
      expect(body.data.matchStatus).toBe('series');
      expect(body.data.hidden).toBe(true);
    });

    it('lists series rows by status filter', async () => {
      await seedArtist({ canonicalName: 'bass bingo', matchStatus: 'series' });
      await seedArtist({
        canonicalName: 'real band',
        matchStatus: 'unmatched',
      });

      const res = await app.request(
        '/v1/admin/artists?status=series&upcoming=false',
        { headers: ADMIN_HEADERS },
      );
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(
        body.data.map((row: { canonicalName: string }) => row.canonicalName),
      ).toEqual(['bass bingo']);
    });

    it('keeps a hidden row hidden when it goes unmatched from anything but not-an-artist', async () => {
      const id = await seedArtist({
        canonicalName: 'hidden by hand',
        matchStatus: 'no_match',
        hidden: true,
      });

      const res = await app.request(`/v1/admin/artists/${id}`, {
        method: 'PATCH',
        headers: ADMIN_HEADERS,
        body: JSON.stringify({
          spotifyArtistId: null,
          matchStatus: 'unmatched',
        }),
      });
      expect((await res.json()).data.hidden).toBe(true);
    });

    it('leaves visibility alone on any other ruling', async () => {
      const id = await seedArtist({
        canonicalName: 'nirvana',
        matchStatus: 'ambiguous',
      });

      const res = await app.request(`/v1/admin/artists/${id}`, {
        method: 'PATCH',
        headers: ADMIN_HEADERS,
        body: JSON.stringify({ spotifyArtistId: 'sp_nirvana' }),
      });
      const body = await res.json();

      expect(body.data.hidden).toBe(false);
    });

    // Deriving the switch is one-directional: unhiding is its own admin action
    // on its own endpoint, so re-matching must not quietly restore a page an
    // admin took down.
    it('leaves a hidden row hidden when it is re-matched', async () => {
      const id = await seedArtist({
        canonicalName: 'son little: cityfolk tour 2026',
        matchStatus: 'not_an_artist',
        hidden: true,
      });

      const res = await app.request(`/v1/admin/artists/${id}`, {
        method: 'PATCH',
        headers: ADMIN_HEADERS,
        body: JSON.stringify({ spotifyArtistId: 'sp_son_little' }),
      });
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body.data.matchStatus).toBe('matched');
      expect(body.data.hidden).toBe(true);
    });

    it('clears the photo when a matched row is demoted', async () => {
      const id = await seedArtist({
        canonicalName: 'nirvana',
        matchStatus: 'matched',
        spotifyArtistId: 'sp_wrong',
        photoUrl: 'https://i.scdn.co/image/wrong.jpg',
      });

      const res = await app.request(`/v1/admin/artists/${id}`, {
        method: 'PATCH',
        headers: ADMIN_HEADERS,
        body: JSON.stringify({ spotifyArtistId: null }),
      });
      const body = await res.json();

      expect(body.data.photoUrl).toBeNull();
      expect(body.data.photoFetchedAt).toBeNull();
    });

    it('clears the photo when a matched row is repointed at a new identity', async () => {
      const id = await seedArtist({
        canonicalName: 'nirvana',
        matchStatus: 'matched',
        spotifyArtistId: 'sp_wrong',
        photoUrl: 'https://i.scdn.co/image/wrong.jpg',
      });

      const res = await app.request(`/v1/admin/artists/${id}`, {
        method: 'PATCH',
        headers: ADMIN_HEADERS,
        body: JSON.stringify({ spotifyArtistId: 'sp_right' }),
      });
      const body = await res.json();

      expect(body.data.spotifyArtistId).toBe('sp_right');
      expect(body.data.photoUrl).toBeNull();
      expect(body.data.photoFetchedAt).toBeNull();
    });

    it('keeps the photo when the identity is unchanged', async () => {
      const id = await seedArtist({
        canonicalName: 'nirvana',
        matchStatus: 'ambiguous',
        spotifyArtistId: 'sp_same',
        photoUrl: 'https://i.scdn.co/image/keep.jpg',
      });

      const res = await app.request(`/v1/admin/artists/${id}`, {
        method: 'PATCH',
        headers: ADMIN_HEADERS,
        body: JSON.stringify({ spotifyArtistId: 'sp_same' }),
      });
      const body = await res.json();

      expect(body.data.matchStatus).toBe('matched');
      expect(body.data.photoUrl).toBe('https://i.scdn.co/image/keep.jpg');
    });

    it('rejects a non-matched status carrying an id', async () => {
      const id = await seedArtist({ canonicalName: 'nirvana' });

      const res = await app.request(`/v1/admin/artists/${id}`, {
        method: 'PATCH',
        headers: ADMIN_HEADERS,
        body: JSON.stringify({
          spotifyArtistId: 'sp_1',
          matchStatus: 'ambiguous',
        }),
      });

      expect(res.status).toBe(400);
    });

    it('rejects a non-matched status carrying a photoUrl', async () => {
      const id = await seedArtist({ canonicalName: 'nirvana' });

      const res = await app.request(`/v1/admin/artists/${id}`, {
        method: 'PATCH',
        headers: ADMIN_HEADERS,
        body: JSON.stringify({
          spotifyArtistId: null,
          photoUrl: 'https://i.scdn.co/image/x.jpg',
        }),
      });

      expect(res.status).toBe(400);
    });

    it('rejects matched without an id', async () => {
      const id = await seedArtist({ canonicalName: 'nirvana' });

      const res = await app.request(`/v1/admin/artists/${id}`, {
        method: 'PATCH',
        headers: ADMIN_HEADERS,
        body: JSON.stringify({ spotifyArtistId: null, matchStatus: 'matched' }),
      });

      expect(res.status).toBe(400);
    });

    it('rejects an unknown field and a non-http photoUrl', async () => {
      const id = await seedArtist({ canonicalName: 'nirvana' });

      const unknownField = await app.request(`/v1/admin/artists/${id}`, {
        method: 'PATCH',
        headers: ADMIN_HEADERS,
        body: JSON.stringify({ spotifyArtistId: 'sp_x', nope: true }),
      });
      expect(unknownField.status).toBe(400);

      const badPhoto = await app.request(`/v1/admin/artists/${id}`, {
        method: 'PATCH',
        headers: ADMIN_HEADERS,
        body: JSON.stringify({
          spotifyArtistId: 'sp_x',
          photoUrl: 'javascript:alert(1)',
        }),
      });
      expect(badPhoto.status).toBe(400);
    });

    // A human has answered the question the job gave up on, so the row goes
    // back into the rotation with a full budget rather than carrying strikes
    // that describe a search nobody is running any more.
    it('returns an exhausted row to the rotation', async () => {
      const id = await seedArtist({
        canonicalName: 'nirvana',
        matchStatus: 'ambiguous',
        matchAttempts: MATCH_ATTEMPT_LIMIT,
      });

      const res = await app.request(`/v1/admin/artists/${id}`, {
        method: 'PATCH',
        headers: ADMIN_HEADERS,
        body: JSON.stringify({ spotifyArtistId: 'sp_nirvana' }),
      });
      expect(res.status).toBe(200);

      const [row] = await testDb
        .select()
        .from(artists)
        .where(eq(artists.id, id));
      expect(row?.matchAttempts).toBe(0);
      expect(row?.matchCheckedAt).not.toBeNull();
    });

    describe('concurrent changes and expectedStatus', () => {
      // Runs `between` after the request has read the row and before it
      // writes: the window another admin or the match job can land in.
      const patchWithChangeBeforeWrite = async (
        id: string,
        body: Record<string, unknown>,
        between: () => Promise<unknown>,
      ): Promise<Response> => {
        const realTransaction = testDb.transaction.bind(testDb);
        const transactionSpy = vi
          .spyOn(testDb, 'transaction')
          .mockImplementationOnce(async (run, config) => {
            await between();
            return realTransaction(run, config);
          });
        try {
          return await app.request(`/v1/admin/artists/${id}`, {
            method: 'PATCH',
            headers: ADMIN_HEADERS,
            body: JSON.stringify(body),
          });
        } finally {
          transactionSpy.mockRestore();
        }
      };
      const setStatus = (id: string, matchStatus: 'unmatched' | 'ambiguous') =>
        testDb.update(artists).set({ matchStatus }).where(eq(artists.id, id));
      const readRow = async (id: string) =>
        (await testDb.select().from(artists).where(eq(artists.id, id)))[0];

      it('lands over a harmless concurrent change when no expectedStatus is sent', async () => {
        const id = await seedArtist({
          canonicalName: 'nirvana',
          matchStatus: 'unmatched',
        });

        // The match job moves the row on while the admin's answer is in flight.
        const res = await patchWithChangeBeforeWrite(
          id,
          { spotifyArtistId: null, matchStatus: 'no_match' },
          () => setStatus(id, 'ambiguous'),
        );

        expect(res.status).toBe(200);
        expect((await readRow(id))?.matchStatus).toBe('no_match');
      });

      it('409s when the row changed under a sent expectedStatus mid-write', async () => {
        const id = await seedArtist({
          canonicalName: 'nirvana',
          matchStatus: 'ambiguous',
        });

        const res = await patchWithChangeBeforeWrite(
          id,
          {
            spotifyArtistId: null,
            matchStatus: 'no_match',
            expectedStatus: 'ambiguous',
          },
          () => setStatus(id, 'unmatched'),
        );

        expect(res.status).toBe(409);
        expect((await res.json()).error).toBe(
          'The artist has changed since it was loaded',
        );
        expect((await readRow(id))?.matchStatus).toBe('unmatched');
      });

      it('409s a stale expectedStatus before writing anything', async () => {
        const id = await seedArtist({
          canonicalName: 'nirvana',
          matchStatus: 'unmatched',
        });

        const res = await app.request(`/v1/admin/artists/${id}`, {
          method: 'PATCH',
          headers: ADMIN_HEADERS,
          body: JSON.stringify({
            spotifyArtistId: 'sp_nirvana',
            expectedStatus: 'ambiguous',
          }),
        });

        expect(res.status).toBe(409);
        expect((await res.json()).error).toBe(
          'The artist has changed since it was loaded',
        );
        expect((await readRow(id))?.matchStatus).toBe('unmatched');
      });

      it('writes when expectedStatus still holds', async () => {
        const id = await seedArtist({
          canonicalName: 'nirvana',
          matchStatus: 'ambiguous',
        });

        const res = await app.request(`/v1/admin/artists/${id}`, {
          method: 'PATCH',
          headers: ADMIN_HEADERS,
          body: JSON.stringify({
            spotifyArtistId: 'sp_nirvana',
            expectedStatus: 'ambiguous',
          }),
        });

        expect(res.status).toBe(200);
        expect((await readRow(id))?.matchStatus).toBe('matched');
      });

      describe('a confirm refused mid-write names its cause', () => {
        const seedAutoMatched = () =>
          seedArtist({
            canonicalName: 'bahamas',
            matchStatus: 'matched',
            spotifyArtistId: 'sp_a',
            autoMatchedAt: new Date(),
          });
        const confirm = {
          spotifyArtistId: 'sp_a',
          confirmAutoMatch: true,
          expectedStatus: 'matched',
        };

        it('the auto-match moved: the auto-match message', async () => {
          const id = await seedAutoMatched();
          const res = await patchWithChangeBeforeWrite(id, confirm, () =>
            testDb
              .update(artists)
              .set({ spotifyArtistId: 'sp_b' })
              .where(eq(artists.id, id)),
          );
          expect(res.status).toBe(409);
          expect((await res.json()).error).toBe(
            'The auto-match has changed since it was loaded',
          );
        });

        it('only the status moved: the artist message', async () => {
          const id = await seedAutoMatched();
          const res = await patchWithChangeBeforeWrite(id, confirm, () =>
            setStatus(id, 'ambiguous'),
          );
          expect(res.status).toBe(409);
          expect((await res.json()).error).toBe(
            'The artist has changed since it was loaded',
          );
        });
      });

      it('404s rather than 409s when the row is deleted mid-write', async () => {
        const id = await seedArtist({
          canonicalName: 'nirvana',
          matchStatus: 'ambiguous',
        });

        const res = await patchWithChangeBeforeWrite(
          id,
          { spotifyArtistId: null, expectedStatus: 'ambiguous' },
          () => testDb.delete(artists).where(eq(artists.id, id)),
        );

        expect(res.status).toBe(404);
      });

      it('rejects an expectedStatus that is not a match status', async () => {
        const id = await seedArtist({ canonicalName: 'nirvana' });

        const res = await app.request(`/v1/admin/artists/${id}`, {
          method: 'PATCH',
          headers: ADMIN_HEADERS,
          body: JSON.stringify({
            spotifyArtistId: null,
            expectedStatus: 'exhausted',
          }),
        });

        expect(res.status).toBe(400);
      });
    });

    it('404s an unknown artist', async () => {
      const res = await app.request(
        '/v1/admin/artists/11111111-1111-1111-1111-111111111111',
        {
          method: 'PATCH',
          headers: ADMIN_HEADERS,
          body: JSON.stringify({ spotifyArtistId: 'sp_x' }),
        },
      );
      expect(res.status).toBe(404);
    });
  });

  describe('PATCH /:id/visibility', () => {
    it('hides and restores a row without touching its match state', async () => {
      setAdminAuth();
      const id = await seedArtist({
        canonicalName: 'ghost canyon weekend passes',
        matchStatus: 'no_match',
      });

      const hide = await app.request(`/v1/admin/artists/${id}/visibility`, {
        method: 'PATCH',
        headers: ADMIN_HEADERS,
        body: JSON.stringify({ hidden: true }),
      });
      expect(hide.status).toBe(200);
      const hidden = await testDb
        .select()
        .from(artists)
        .where(eq(artists.id, id));
      expect(hidden[0]?.hidden).toBe(true);
      // Visibility is orthogonal to identity — the match job must keep working
      // the row so an unhide needs no repair pass.
      expect(hidden[0]?.matchStatus).toBe('no_match');

      const restore = await app.request(`/v1/admin/artists/${id}/visibility`, {
        method: 'PATCH',
        headers: ADMIN_HEADERS,
        body: JSON.stringify({ hidden: false }),
      });
      expect(restore.status).toBe(200);
      const restored = await testDb
        .select()
        .from(artists)
        .where(eq(artists.id, id));
      expect(restored[0]?.hidden).toBe(false);
    });

    it('writes an audit row', async () => {
      setAdminAuth();
      const id = await seedArtist({ canonicalName: 'audited package' });

      await app.request(`/v1/admin/artists/${id}/visibility`, {
        method: 'PATCH',
        headers: ADMIN_HEADERS,
        body: JSON.stringify({ hidden: true }),
      });

      const rows = await testDb
        .select()
        .from(auditLog)
        .where(
          and(
            eq(auditLog.actorId, 'admin_artist_test'),
            eq(auditLog.action, 'artist.visibility.update'),
          ),
        );
      expect(rows).toHaveLength(1);
    });

    it('rejects a non-boolean and 404s an unknown artist', async () => {
      setAdminAuth();
      const id = await seedArtist({ canonicalName: 'strict body' });

      const bad = await app.request(`/v1/admin/artists/${id}/visibility`, {
        method: 'PATCH',
        headers: ADMIN_HEADERS,
        body: JSON.stringify({ hidden: 'yes' }),
      });
      expect(bad.status).toBe(400);

      const missing = await app.request(
        '/v1/admin/artists/11111111-1111-1111-1111-111111111111/visibility',
        {
          method: 'PATCH',
          headers: ADMIN_HEADERS,
          body: JSON.stringify({ hidden: true }),
        },
      );
      expect(missing.status).toBe(404);
    });
  });
  describe('PATCH /:id/name', () => {
    const rename = (id: string, body: unknown) =>
      app.request(`/v1/admin/artists/${id}/name`, {
        method: 'PATCH',
        headers: ADMIN_HEADERS,
        body: JSON.stringify(body),
      });

    it('sets the name, locks it, and leaves canonical name and slug alone', async () => {
      setAdminAuth();
      const id = await seedArtist({
        canonicalName: 'mgmt',
        matchStatus: 'matched',
        spotifyArtistId: 'sp_mgmt',
      });

      const res = await rename(id, { name: '  MGMT  ' });
      expect(res.status).toBe(200);
      const [row] = await testDb
        .select()
        .from(artists)
        .where(eq(artists.id, id));
      expect(row?.name).toBe('MGMT');
      expect(row?.nameLockedAt).toBeInstanceOf(Date);
      expect(row?.canonicalName).toBe('mgmt');
      expect(row?.slug).toBe('mgmt');
      // A rename never touches the match.
      expect(row?.matchStatus).toBe('matched');
      expect(row?.spotifyArtistId).toBe('sp_mgmt');
    });

    it('refuses a save from a page that shows an older name', async () => {
      setAdminAuth();
      const id = await seedArtist({ canonicalName: 'mvtant', name: 'MVTANT' });

      const stale = await rename(id, {
        name: 'Mvtant',
        expectedName: 'Mvtant',
      });
      expect(stale.status).toBe(409);
      const [kept] = await testDb
        .select()
        .from(artists)
        .where(eq(artists.id, id));
      expect(kept?.name).toBe('MVTANT');
      expect(kept?.nameLockedAt).toBeNull();

      const fresh = await rename(id, {
        name: 'MVTANT',
        expectedName: 'MVTANT',
      });
      expect(fresh.status).toBe(200);
    });

    it('releases the lock without changing the name', async () => {
      setAdminAuth();
      const id = await seedArtist({
        canonicalName: 'bbno$',
        name: 'bbno$',
        nameLockedAt: new Date(),
      });

      const res = await rename(id, { nameLocked: false });
      expect(res.status).toBe(200);
      const [row] = await testDb
        .select()
        .from(artists)
        .where(eq(artists.id, id));
      expect(row?.name).toBe('bbno$');
      expect(row?.nameLockedAt).toBeNull();
    });

    it('neither writes nor audits an unlock of a row that is not locked', async () => {
      setAdminAuth();
      const updatedAt = new Date('2026-01-01T00:00:00Z');
      const id = await seedArtist({ canonicalName: 'never locked', updatedAt });

      const res = await rename(id, { nameLocked: false });
      expect(res.status).toBe(200);
      const [row] = await testDb
        .select()
        .from(artists)
        .where(eq(artists.id, id));
      expect(row?.updatedAt).toEqual(updatedAt);
      const audits = await testDb
        .select()
        .from(auditLog)
        .where(eq(auditLog.action, 'artist.name.unlock'));
      expect(audits).toHaveLength(0);
    });

    it('writes an audit row with the previous name', async () => {
      setAdminAuth();
      const id = await seedArtist({ canonicalName: 'renamed act' });

      await rename(id, { name: 'Renamed Act' });

      const rows = await testDb
        .select()
        .from(auditLog)
        .where(
          and(
            eq(auditLog.actorId, 'admin_artist_test'),
            eq(auditLog.action, 'artist.name.update'),
          ),
        );
      expect(rows).toHaveLength(1);
      expect(rows[0]?.metadata).toMatchObject({
        previousName: 'renamed act',
        name: 'Renamed Act',
      });
    });

    it('rejects a blank name, a locking true, extra fields, and 404s an unknown artist', async () => {
      setAdminAuth();
      const id = await seedArtist({ canonicalName: 'strict name' });

      expect((await rename(id, { name: '   ' })).status).toBe(400);
      expect((await rename(id, { nameLocked: true })).status).toBe(400);
      expect(
        (await rename(id, { name: 'Strict Name', spotifyArtistId: null }))
          .status,
      ).toBe(400);
      expect(
        (
          await rename('11111111-1111-1111-1111-111111111111', {
            name: 'Nobody',
          })
        ).status,
      ).toBe(404);
    });
  });
});
