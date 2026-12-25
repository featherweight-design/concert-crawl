// Integration tests for the Spotify identity-match job (#1115, plan PR-C
// Task 9, Step 24). Spotify is stubbed at the client boundary; the DB is real
// (per-worktree test DB), so every verdict is asserted against actual rows.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { asc, eq } from 'drizzle-orm';
import {
  artists,
  auditLog,
  db,
  mbArtistPhotos,
  mbArtists,
} from '@concert-crawl/db';
import { testDb } from '../test/helpers/db.js';
import { apiLogger } from '../lib/logger.js';
import { MATCH_ATTEMPT_LIMIT } from '../lib/artist-exhaustion.js';
import { PHOTO_MAX_AGE_DAYS } from '../lib/artist-photo.js';
import {
  AMBIGUOUS_RECHECK_DAYS,
  MATCH_BATCH_SIZE,
  NO_MATCH_RETRY_DAYS,
  PHOTO_BUDGET_CAP,
  PHOTO_BUDGET_CYCLE_DAYS,
  PHOTO_BUDGET_FLOOR,
  PHOTO_REFETCH_DAYS,
  photoBudgetFor,
  runMatchArtists,
  type MatchArtistsSummary,
} from './match-artists.js';
import type { SpotifyAppClient } from '../lib/spotify-app-client.js';
import { SpotifyRateLimitError, SpotifyTimeoutError } from '../lib/spotify.js';

const NOW = new Date('2026-08-01T12:00:00Z');
const DAY_MS = 24 * 60 * 60 * 1000;

const stubClient = (
  searchArtists: SpotifyAppClient['searchArtists'],
  fetchArtistPhoto: SpotifyAppClient['fetchArtistPhoto'] = async () => {
    throw new Error('unexpected by-id photo lookup');
  },
): SpotifyAppClient => ({
  searchArtists,
  fetchArtistDetails: async () => new Map(),
  fetchArtistPhoto,
  getCallCount: () => 1,
});

// The photo pass never searches: it looks the stored id up directly.
const noSearch: SpotifyAppClient['searchArtists'] = async () => {
  throw new Error('the photo pass must not search by name');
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

// Every row the job considers lands in exactly one of these.
const bucketTotal = (summary: MatchArtistsSummary): number =>
  summary.matched +
  summary.ambiguous +
  summary.autoMatched +
  summary.noMatch +
  summary.photosRefreshed +
  summary.photosCleared +
  summary.photosAbsent +
  summary.superseded +
  summary.failures;

const readArtist = async (id: string) => {
  const [row] = await testDb.select().from(artists).where(eq(artists.id, id));
  return row;
};

describe('runMatchArtists', () => {
  beforeEach(async () => {
    await testDb.delete(artists);
  });

  it("auto-matches Spotify's top result when two photographed namesakes tie", async () => {
    const id = await seedArtist({ name: 'Bahamas', canonicalName: 'bahamas' });

    const summary = await runMatchArtists({
      now: () => NOW,
      client: stubClient(async () => [
        {
          id: 'sp_bahamas_top',
          name: 'Bahamas',
          images: [{ url: 'https://i.scdn.co/image/top' }],
          genres: [],
          spotifyUrl: null,
        },
        {
          id: 'sp_bahamas_other',
          name: 'Bahamas',
          images: [{ url: 'https://i.scdn.co/image/other' }],
          genres: [],
          spotifyUrl: null,
        },
      ]),
    });

    expect(summary).toMatchObject({ autoMatched: 1, ambiguous: 0, matched: 0 });
    const row = await readArtist(id);
    expect(row?.matchStatus).toBe('matched');
    expect(row?.spotifyArtistId).toBe('sp_bahamas_top');
    expect(row?.photoUrl).toBe('https://i.scdn.co/image/top');
    expect(row?.autoMatchedAt).toEqual(NOW);
    expect(row?.matchConfidence).toBeNull();
    const audits = await testDb
      .select()
      .from(auditLog)
      .where(eq(auditLog.targetId, id));
    expect(audits.map((audit) => audit.action)).toEqual(['artist.match.auto']);
  });

  it('leaves a row alone when an admin answers it while Spotify searches', async () => {
    const id = await seedArtist({ name: 'Bahamas', canonicalName: 'bahamas' });

    const summary = await runMatchArtists({
      now: () => NOW,
      client: stubClient(async () => {
        await testDb
          .update(artists)
          .set({ matchStatus: 'no_match', updatedAt: new Date() })
          .where(eq(artists.id, id));
        return [
          {
            id: 'sp_a',
            name: 'Bahamas',
            images: [{ url: 'https://i.scdn.co/image/a' }],
            genres: [],
            spotifyUrl: null,
          },
          {
            id: 'sp_b',
            name: 'Bahamas',
            images: [{ url: 'https://i.scdn.co/image/b' }],
            genres: [],
            spotifyUrl: null,
          },
        ];
      }),
    });

    const row = await readArtist(id);
    expect(row?.matchStatus).toBe('no_match');
    expect(row?.autoMatchedAt).toBeNull();
    // The refused write is counted, not silently skipped.
    expect(summary).toMatchObject({
      considered: 1,
      superseded: 1,
      autoMatched: 0,
    });
    expect(bucketTotal(summary)).toBe(summary.considered);
  });

  it('never overwrites a human change made during a photo refresh', async () => {
    const id = await seedArtist({
      canonicalName: 'khruangbin',
      matchStatus: 'matched',
      spotifyArtistId: 'sp_khru',
      photoUrl: 'https://i.scdn.co/image/expired',
      photoFetchedAt: new Date(
        NOW.getTime() - (PHOTO_REFETCH_DAYS + 1) * DAY_MS,
      ),
    });

    const summary = await runMatchArtists({
      now: () => NOW,
      client: stubClient(noSearch, async () => {
        // An admin demotes the row while Spotify answers.
        await testDb
          .update(artists)
          .set({
            matchStatus: 'no_match',
            spotifyArtistId: null,
            photoUrl: null,
            photoFetchedAt: null,
            updatedAt: new Date(),
          })
          .where(eq(artists.id, id));
        return {
          found: true,
          imageUrl: 'https://i.scdn.co/image/renewed',
          name: null,
        };
      }),
    });

    const row = await readArtist(id);
    expect(row?.matchStatus).toBe('no_match');
    expect(row?.photoUrl).toBeNull();
    expect(summary).toMatchObject({ considered: 1, superseded: 1 });
    expect(bucketTotal(summary)).toBe(summary.considered);
  });

  it("refreshes an auto-matched row's photo by its stored id", async () => {
    const id = await seedArtist({
      name: 'Bahamas',
      canonicalName: 'bahamas',
      matchStatus: 'matched',
      spotifyArtistId: 'sp_a',
      photoUrl: 'https://i.scdn.co/image/old',
      photoFetchedAt: new Date('2026-01-01T00:00:00Z'),
      autoMatchedAt: new Date('2026-01-01T00:00:00Z'),
    });
    const lookup = vi.fn(async () => ({
      found: true as const,
      imageUrl: 'https://i.scdn.co/image/new',
      name: null,
    }));

    await runMatchArtists({
      now: () => NOW,
      client: stubClient(noSearch, lookup),
    });

    const row = await readArtist(id);
    expect(lookup).toHaveBeenCalledTimes(1);
    expect(lookup).toHaveBeenCalledWith('sp_a');
    expect(row?.spotifyArtistId).toBe('sp_a');
    expect(row?.photoUrl).toBe('https://i.scdn.co/image/new');
    expect(row?.photoFetchedAt).toEqual(NOW);
  });

  describe('spelling', () => {
    const stale = {
      matchStatus: 'matched' as const,
      spotifyArtistId: 'sp_am',
      photoUrl: 'https://i.scdn.co/image/old',
      photoFetchedAt: new Date('2026-01-01T00:00:00Z'),
    };
    const answers =
      (name: string | null, imageUrl: string | null = 'https://i.scdn.co/n') =>
      async () => ({ found: true as const, imageUrl, name });

    it("takes the act's own spelling from the photo lookup", async () => {
      const lowercase = await seedArtist({
        ...stale,
        name: 'Almost Monday',
        canonicalName: 'almost monday',
      });

      const summary = await runMatchArtists({
        now: () => NOW,
        client: stubClient(noSearch, answers('almost monday')),
      });

      expect((await readArtist(lowercase))?.name).toBe('almost monday');
      expect(summary).toMatchObject({ namesRespelled: 1, photosRefreshed: 1 });
      expect(bucketTotal(summary)).toBe(summary.considered);
    });

    it('leaves a name an admin locked, and still refreshes its photo', async () => {
      const id = await seedArtist({
        ...stale,
        name: 'Almost Monday',
        canonicalName: 'almost monday',
        nameLockedAt: new Date('2026-07-01T00:00:00Z'),
      });

      const summary = await runMatchArtists({
        now: () => NOW,
        client: stubClient(noSearch, answers('almost monday')),
      });

      const row = await readArtist(id);
      expect(row?.name).toBe('Almost Monday');
      expect(row?.photoUrl).toBe('https://i.scdn.co/n');
      expect(summary.namesRespelled).toBe(0);
    });

    it('asks a photoless matched row once per cycle, after the photos', async () => {
      const photoless = await seedArtist({
        canonicalName: 'mvtant',
        matchStatus: 'matched',
        spotifyArtistId: 'sp_mv',
        matchCheckedAt: new Date('2026-01-01T00:00:00Z'),
      });
      await seedArtist({ ...stale, canonicalName: 'almost monday' });
      const lookup = vi.fn(answers('MVTANT', null));
      const run = (photoBudget?: number) =>
        runMatchArtists({
          now: () => NOW,
          photoBudget,
          client: stubClient(noSearch, lookup),
        });

      await run(1);
      expect(lookup.mock.calls).toEqual([['sp_am']]);

      const summary = await run();
      expect((await readArtist(photoless))?.name).toBe('MVTANT');
      expect(summary).toMatchObject({ photosAbsent: 1, photosCleared: 0 });
      expect(bucketTotal(summary)).toBe(summary.considered);

      expect((await run()).considered).toBe(0);
    });

    it('takes the spelling when a new artist is matched', async () => {
      const id = await seedArtist({
        name: 'Almost Monday',
        canonicalName: 'almost monday',
      });

      const summary = await runMatchArtists({
        now: () => NOW,
        client: stubClient(async () => [
          {
            id: 'sp_am',
            name: 'almost monday',
            images: [],
            genres: [],
            spotifyUrl: null,
          },
        ]),
      });

      const row = await readArtist(id);
      expect(row?.matchStatus).toBe('matched');
      expect(row?.name).toBe('almost monday');
      expect(summary.namesRespelled).toBe(1);
    });
  });

  it('never auto-matches a hidden row', async () => {
    const id = await seedArtist({
      name: 'Bahamas',
      canonicalName: 'bahamas',
      hidden: true,
    });

    await runMatchArtists({
      now: () => NOW,
      client: stubClient(async () => [
        {
          id: 'sp_a',
          name: 'Bahamas',
          images: [{ url: 'https://i.scdn.co/image/a' }],
          genres: [],
          spotifyUrl: null,
        },
        {
          id: 'sp_b',
          name: 'Bahamas',
          images: [{ url: 'https://i.scdn.co/image/b' }],
          genres: [],
          spotifyUrl: null,
        },
      ]),
    });

    expect((await readArtist(id))?.matchStatus).toBe('ambiguous');
  });

  it('clears the auto-match mark when an exact answer supersedes it', async () => {
    const id = await seedArtist({
      canonicalName: 'khruangbin',
      matchStatus: 'unmatched',
      autoMatchedAt: new Date('2026-07-01T00:00:00Z'),
    });

    await runMatchArtists({
      now: () => NOW,
      client: stubClient(async () => [
        {
          id: 'sp_khru',
          name: 'Khruangbin',
          images: [{ url: 'https://i.scdn.co/image/khru' }],
          genres: [],
          spotifyUrl: null,
        },
      ]),
    });

    expect((await readArtist(id))?.autoMatchedAt).toBeNull();
  });

  it('no-ops when the app-token client is unavailable (credentials unset)', async () => {
    const id = await seedArtist({ canonicalName: 'khruangbin' });

    const summary = await runMatchArtists({ client: null, now: () => NOW });

    expect(summary.skipped).toBe('unconfigured');
    expect(summary.considered).toBe(0);
    expect((await readArtist(id))?.matchStatus).toBe('unmatched');
  });

  it('clears only saved searches past 30 days, and keeps the match', async () => {
    const saved = [
      {
        id: 'sp-1',
        name: 'Old Search',
        imageUrl: null,
        genres: null,
        spotifyUrl: null,
      },
    ];
    const seedSaved = (canonicalName: string, days: number) =>
      seedArtist({
        canonicalName,
        matchStatus: 'matched',
        spotifyArtistId: 'sp-1',
        spotifyCandidates: saved,
        spotifyCandidatesFetchedAt: new Date(
          NOW.getTime() - days * 24 * 60 * 60 * 1000,
        ),
      });
    const oldId = await seedSaved('old search', 31);
    const freshId = await seedSaved('fresh search', 29);

    // No client: the clearing must not depend on Spotify being configured.
    const summary = await runMatchArtists({ client: null, now: () => NOW });

    expect(summary.candidatesCleared).toBe(1);
    const old = await readArtist(oldId);
    expect(old?.spotifyCandidates).toBeNull();
    expect(old?.spotifyCandidatesFetchedAt).toBeNull();
    expect(old?.matchStatus).toBe('matched');
    expect(old?.spotifyArtistId).toBe('sp-1');
    expect((await readArtist(freshId))?.spotifyCandidates).toEqual(saved);
  });

  it('still matches artists when clearing old searches fails', async () => {
    await seedArtist({ canonicalName: 'nobody known' });
    const update = vi.spyOn(db, 'update').mockImplementationOnce(() => {
      throw new Error('statement timeout');
    });

    const summary = await runMatchArtists({
      client: stubClient(async () => []),
      now: () => NOW,
    });
    update.mockRestore();

    expect(summary.candidatesCleared).toBe(0);
    expect(summary.noMatch).toBe(1);
  });

  // The whole point of the tombstone: a human ruled there is no act here, so
  // the job must not search the name again, and must not flip the row back to
  // `matched` on a coincidental hit. The selection query never names the
  // status, so this guards that omission staying deliberate.
  it.each(['not_an_artist', 'series'] as const)(
    'never picks up a %s row',
    async (matchStatus) => {
      const id = await seedArtist({
        canonicalName: 'bass bingo night',
        matchStatus,
      });
      const searchArtists = vi.fn();

      const summary = await runMatchArtists({
        now: () => NOW,
        client: stubClient(searchArtists),
      });

      expect(summary.considered).toBe(0);
      expect(searchArtists).not.toHaveBeenCalled();
      const row = await readArtist(id);
      expect(row?.matchStatus).toBe(matchStatus);
      expect(row?.matchCheckedAt).toBeNull();
    },
  );

  it('keeps a not-an-artist ruling made while Spotify searches', async () => {
    const id = await seedArtist({ canonicalName: 'nobody at all' });

    const summary = await runMatchArtists({
      now: () => NOW,
      client: stubClient(async () => {
        await testDb
          .update(artists)
          .set({
            matchStatus: 'not_an_artist',
            hidden: true,
            updatedAt: new Date(),
          })
          .where(eq(artists.id, id));
        // No candidates: the job's verdict would be no_match.
        return [];
      }),
    });

    expect(summary).toMatchObject({ noMatch: 0, ambiguous: 0, superseded: 1 });
    expect(bucketTotal(summary)).toBe(summary.considered);
    const row = await readArtist(id);
    expect(row?.matchStatus).toBe('not_an_artist');
    expect(row?.hidden).toBe(true);
    expect(row?.matchAttempts).toBe(0);
  });

  it('keeps a not-an-artist ruling made while Spotify finds an exact match', async () => {
    const id = await seedArtist({ canonicalName: 'khruangbin' });

    const summary = await runMatchArtists({
      now: () => NOW,
      client: stubClient(async () => {
        await testDb
          .update(artists)
          .set({
            matchStatus: 'not_an_artist',
            hidden: true,
            updatedAt: new Date(),
          })
          .where(eq(artists.id, id));
        // One exact, photographed result: the job's verdict would be matched.
        return [
          {
            id: 'sp_khru',
            name: 'Khruangbin',
            images: [{ url: 'https://i.scdn.co/image/khru' }],
            genres: [],
            spotifyUrl: null,
          },
        ];
      }),
    });

    expect(summary).toMatchObject({ matched: 0, superseded: 1 });
    expect(bucketTotal(summary)).toBe(summary.considered);
    const row = await readArtist(id);
    expect(row?.matchStatus).toBe('not_an_artist');
    expect(row?.spotifyArtistId).toBeNull();
    expect(row?.hidden).toBe(true);
  });

  it('writes matched / ambiguous / no_match verdicts and stamps matchCheckedAt', async () => {
    const matchedId = await seedArtist({ canonicalName: 'khruangbin' });
    const ambiguousId = await seedArtist({ canonicalName: 'nirvana' });
    const noMatchId = await seedArtist({ canonicalName: 'nobody at all' });

    const summary = await runMatchArtists({
      now: () => NOW,
      client: stubClient(async (query) => {
        if (query === 'khruangbin') {
          return [
            {
              id: 'sp_khru',
              name: 'Khruangbin',
              images: [{ url: 'https://i.scdn.co/image/khru' }],
              genres: [],
              spotifyUrl: null,
            },
          ];
        }
        if (query === 'nirvana') {
          return [
            {
              id: 'sp_a',
              name: 'Nirvana',
              images: [],
              genres: [],
              spotifyUrl: null,
            },
            {
              id: 'sp_b',
              name: 'NIRVANA',
              images: [],
              genres: [],
              spotifyUrl: null,
            },
          ];
        }
        return [];
      }),
    });

    expect(summary).toMatchObject({
      skipped: null,
      considered: 3,
      matched: 1,
      ambiguous: 1,
      noMatch: 1,
      failures: 0,
      abortedReason: null,
    });

    const matched = await readArtist(matchedId);
    expect(matched?.matchStatus).toBe('matched');
    expect(matched?.spotifyArtistId).toBe('sp_khru');
    expect(matched?.matchConfidence).toBe('1.000');
    expect(matched?.photoUrl).toBe('https://i.scdn.co/image/khru');
    expect(matched?.photoFetchedAt).toEqual(NOW);
    expect(matched?.matchCheckedAt).toEqual(NOW);

    const ambiguous = await readArtist(ambiguousId);
    expect(ambiguous?.matchStatus).toBe('ambiguous');
    expect(ambiguous?.spotifyArtistId).toBeNull();
    expect(ambiguous?.matchCheckedAt).toEqual(NOW);

    expect((await readArtist(noMatchId))?.matchStatus).toBe('no_match');
  });

  // #1525 — the picker opens on this instead of re-running the same search.
  it('snapshots the candidate list on every verdict, unhydrated', async () => {
    const ambiguousId = await seedArtist({ canonicalName: 'nirvana' });
    const noMatchId = await seedArtist({ canonicalName: 'nobody at all' });

    await runMatchArtists({
      now: () => NOW,
      client: stubClient(async (query) =>
        query === 'nirvana'
          ? [
              {
                id: 'sp_a',
                name: 'Nirvana',
                images: [{ url: 'https://i.scdn.co/image/a' }],
                genres: [],
                spotifyUrl: null,
              },
              {
                id: 'sp_b',
                name: 'NIRVANA',
                images: [],
                genres: [],
                spotifyUrl: null,
              },
            ]
          : [],
      ),
    });

    const ambiguous = await readArtist(ambiguousId);
    expect(ambiguous?.spotifyCandidates).toEqual([
      {
        id: 'sp_a',
        name: 'Nirvana',
        imageUrl: 'https://i.scdn.co/image/a',
        // `/search` carries no genres and the job spends no second call to get
        // them — the picker hydrates lazily on first open.
        genres: null,
        spotifyUrl: null,
      },
      {
        id: 'sp_b',
        name: 'NIRVANA',
        imageUrl: null,
        genres: null,
        spotifyUrl: null,
      },
    ]);
    expect(ambiguous?.spotifyCandidatesFetchedAt).toEqual(NOW);

    // An empty search is still an answer: the picker should show "nothing
    // found" from cache rather than paying to rediscover it.
    const noMatch = await readArtist(noMatchId);
    expect(noMatch?.spotifyCandidates).toEqual([]);
    expect(noMatch?.spotifyCandidatesFetchedAt).toEqual(NOW);
  });

  it('selects oldest-checked rows first and caps at the batch size', async () => {
    const never = await seedArtist({ canonicalName: 'never checked' });
    await seedArtist({
      canonicalName: 'recently checked',
      matchCheckedAt: new Date(NOW.getTime() - 1000),
    });

    const seen: string[] = [];
    const summary = await runMatchArtists({
      batchSize: 1,
      now: () => NOW,
      client: stubClient(async (query) => {
        seen.push(query);
        return [];
      }),
    });

    expect(summary.considered).toBe(1);
    expect(seen).toEqual(['never checked']);
    expect((await readArtist(never))?.matchStatus).toBe('no_match');
  });

  it('aborts the batch on a rate limit, leaving remaining rows unmatched', async () => {
    await seedArtist({ canonicalName: 'aaa first' });
    await seedArtist({ canonicalName: 'bbb second' });

    const summary = await runMatchArtists({
      now: () => NOW,
      client: stubClient(async () => {
        throw new SpotifyRateLimitError();
      }),
    });

    expect(summary.abortedReason).toBe('rate_limit');
    expect(summary.considered).toBe(0);
    const rows = await testDb.select().from(artists).orderBy(asc(artists.name));
    expect(rows.map((row) => row.matchStatus)).toEqual([
      'unmatched',
      'unmatched',
    ]);
    expect(rows.every((row) => row.matchCheckedAt === null)).toBe(true);
  });

  it('logs the rate-limit error itself, not just the artist id', async () => {
    await seedArtist({ canonicalName: 'aaa first' });
    const warn = vi.spyOn(apiLogger, 'warn');

    await runMatchArtists({
      now: () => NOW,
      client: stubClient(async () => {
        throw new SpotifyRateLimitError('Spotify asked for a 3600s cooldown');
      }),
    });

    // The error message carries Spotify's Retry-After. Dropping it leaves an
    // operator with no way to tell a 60s cooldown from an all-day one.
    const logged = warn.mock.calls.find(
      ([context]) =>
        typeof context === 'object' && context !== null && 'err' in context,
    );
    expect(logged?.[0]).toMatchObject({
      err: { message: 'Spotify asked for a 3600s cooldown' },
    });
    warn.mockRestore();
  });

  it('aborts the batch on a Spotify timeout rather than retrying every row', async () => {
    await seedArtist({ canonicalName: 'aaa first' });
    await seedArtist({ canonicalName: 'bbb second' });
    let searches = 0;

    const summary = await runMatchArtists({
      now: () => NOW,
      client: stubClient(async () => {
        searches += 1;
        throw new SpotifyTimeoutError();
      }),
    });

    expect(summary.abortedReason).toBe('timeout');
    expect(summary.considered).toBe(0);
    expect(searches).toBe(1);
    const rows = await testDb.select().from(artists).orderBy(asc(artists.name));
    expect(rows.map((row) => row.matchStatus)).toEqual([
      'unmatched',
      'unmatched',
    ]);
    expect(rows.every((row) => row.matchCheckedAt === null)).toBe(true);
  });

  it(`re-fetches photos older than ${PHOTO_REFETCH_DAYS} days by stored id`, async () => {
    const staleId = await seedArtist({
      canonicalName: 'khruangbin',
      matchStatus: 'matched',
      spotifyArtistId: 'sp_khru',
      photoUrl: 'https://i.scdn.co/image/expired',
      photoFetchedAt: new Date(
        NOW.getTime() - (PHOTO_REFETCH_DAYS + 1) * DAY_MS,
      ),
    });
    const freshId = await seedArtist({
      canonicalName: 'the beatles',
      matchStatus: 'matched',
      spotifyArtistId: 'sp_beatles',
      photoUrl: 'https://i.scdn.co/image/fresh',
      photoFetchedAt: new Date(NOW.getTime() - DAY_MS),
    });
    const lookup = vi.fn(async () => ({
      found: true as const,
      imageUrl: 'https://i.scdn.co/image/renewed',
      name: null,
    }));

    const summary = await runMatchArtists({
      now: () => NOW,
      client: stubClient(noSearch, lookup),
    });

    expect(lookup).toHaveBeenCalledTimes(1);
    expect(lookup).toHaveBeenCalledWith('sp_khru');
    expect(summary.photosRefreshed).toBe(1);
    expect(bucketTotal(summary)).toBe(summary.considered);
    expect((await readArtist(staleId))?.photoUrl).toBe(
      'https://i.scdn.co/image/renewed',
    );
    expect((await readArtist(freshId))?.photoUrl).toBe(
      'https://i.scdn.co/image/fresh',
    );
  });

  it('clears the photo, keeps the identity and counts it when Spotify no longer has the artist', async () => {
    const id = await seedArtist({
      canonicalName: 'khruangbin',
      matchStatus: 'matched',
      spotifyArtistId: 'sp_khru',
      photoUrl: 'https://i.scdn.co/image/expired',
      photoFetchedAt: new Date(
        NOW.getTime() - (PHOTO_REFETCH_DAYS + 1) * DAY_MS,
      ),
    });

    const summary = await runMatchArtists({
      now: () => NOW,
      client: stubClient(noSearch, async () => ({ found: false })),
    });

    const row = await readArtist(id);
    expect(row?.photoUrl).toBeNull();
    expect(row?.photoFetchedAt).toBeNull();
    expect(row?.matchStatus).toBe('matched');
    expect(row?.spotifyArtistId).toBe('sp_khru');
    expect(row?.matchAttempts).toBe(0);
    expect(summary.photosCleared).toBe(1);
    expect(summary.photosRefreshed).toBe(0);
    expect(bucketTotal(summary)).toBe(summary.considered);
  });

  it('clears the photo when Spotify returns the artist with no image', async () => {
    const id = await seedArtist({
      canonicalName: 'khruangbin',
      matchStatus: 'matched',
      spotifyArtistId: 'sp_khru',
      photoUrl: 'https://i.scdn.co/image/expired',
      photoFetchedAt: new Date(
        NOW.getTime() - (PHOTO_REFETCH_DAYS + 1) * DAY_MS,
      ),
    });

    const summary = await runMatchArtists({
      now: () => NOW,
      client: stubClient(noSearch, async () => ({
        found: true,
        imageUrl: null,
        name: null,
      })),
    });

    const row = await readArtist(id);
    expect(row?.photoUrl).toBeNull();
    expect(row?.photoFetchedAt).toBeNull();
    expect(summary.photosCleared).toBe(1);
  });

  it('keeps the photo when the lookup fails for a reason other than "gone"', async () => {
    const id = await seedArtist({
      canonicalName: 'khruangbin',
      matchStatus: 'matched',
      spotifyArtistId: 'sp_khru',
      photoUrl: 'https://i.scdn.co/image/expired',
      photoFetchedAt: new Date(
        NOW.getTime() - (PHOTO_REFETCH_DAYS + 1) * DAY_MS,
      ),
    });

    const summary = await runMatchArtists({
      now: () => NOW,
      client: stubClient(noSearch, async () => {
        throw new SpotifyRateLimitError();
      }),
    });

    expect(summary.abortedReason).toBe('rate_limit');
    expect((await readArtist(id))?.photoUrl).toBe(
      'https://i.scdn.co/image/expired',
    );
  });

  it('refreshes a photo that has no fetch stamp rather than serving it forever', async () => {
    const id = await seedArtist({
      canonicalName: 'khruangbin',
      matchStatus: 'matched',
      spotifyArtistId: 'sp_khru',
      photoUrl: 'https://i.scdn.co/image/unstamped',
    });

    await runMatchArtists({
      now: () => NOW,
      client: stubClient(noSearch, async () => ({ found: false })),
    });

    expect((await readArtist(id))?.photoUrl).toBeNull();
  });

  it(`retries a no_match row checked over ${NO_MATCH_RETRY_DAYS} days ago`, async () => {
    const staleId = await seedArtist({
      canonicalName: 'khruangbin',
      matchStatus: 'no_match',
      matchCheckedAt: new Date(
        NOW.getTime() - (NO_MATCH_RETRY_DAYS + 1) * DAY_MS,
      ),
    });

    const summary = await runMatchArtists({
      now: () => NOW,
      client: stubClient(async () => [
        {
          id: 'sp_khru',
          name: 'Khruangbin',
          images: [{ url: 'https://i.scdn.co/image/khru' }],
          genres: [],
          spotifyUrl: null,
        },
      ]),
    });

    // A retry that resolves is a new identity, not a photo refresh.
    expect(summary).toMatchObject({ considered: 1, matched: 1 });
    const row = await readArtist(staleId);
    expect(row?.matchStatus).toBe('matched');
    expect(row?.spotifyArtistId).toBe('sp_khru');
    expect(row?.photoUrl).toBe('https://i.scdn.co/image/khru');
    expect(row?.matchCheckedAt).toEqual(NOW);
  });

  it('leaves a recently checked no_match row alone', async () => {
    const freshId = await seedArtist({
      canonicalName: 'khruangbin',
      matchStatus: 'no_match',
      matchCheckedAt: new Date(
        NOW.getTime() - (NO_MATCH_RETRY_DAYS - 1) * DAY_MS,
      ),
    });

    const summary = await runMatchArtists({
      now: () => NOW,
      client: stubClient(async () => {
        throw new Error('Spotify must not be asked about a fresh no_match');
      }),
    });

    expect(summary.considered).toBe(0);
    expect((await readArtist(freshId))?.matchStatus).toBe('no_match');
  });

  it(`re-checks an ambiguous row checked over ${AMBIGUOUS_RECHECK_DAYS} days ago`, async () => {
    const staleId = await seedArtist({
      canonicalName: 'nirvana',
      matchStatus: 'ambiguous',
      matchCheckedAt: new Date(
        NOW.getTime() - (AMBIGUOUS_RECHECK_DAYS + 1) * DAY_MS,
      ),
    });

    // The tie itself is unchanged by re-asking, but the catalogue under it is
    // not: one of the same-named acts gaining a release resolves the row.
    const summary = await runMatchArtists({
      now: () => NOW,
      client: stubClient(async () => [
        {
          id: 'sp_nirvana',
          name: 'Nirvana',
          images: [],
          genres: [],
          spotifyUrl: null,
        },
      ]),
    });

    expect(summary).toMatchObject({ considered: 1, matched: 1 });
    const row = await readArtist(staleId);
    expect(row?.matchStatus).toBe('matched');
    expect(row?.spotifyArtistId).toBe('sp_nirvana');
    expect(row?.matchAttempts).toBe(0);
  });

  it('leaves a recently checked ambiguous row alone', async () => {
    const freshId = await seedArtist({
      canonicalName: 'nirvana',
      matchStatus: 'ambiguous',
      matchCheckedAt: new Date(
        NOW.getTime() - (AMBIGUOUS_RECHECK_DAYS - 1) * DAY_MS,
      ),
    });

    const summary = await runMatchArtists({
      now: () => NOW,
      client: stubClient(async () => {
        throw new Error(
          'Spotify must not be asked about a fresh ambiguous row',
        );
      }),
    });

    expect(summary.considered).toBe(0);
    expect((await readArtist(freshId))?.matchStatus).toBe('ambiguous');
  });

  it(`stops re-checking an ambiguous row at ${MATCH_ATTEMPT_LIMIT} attempts`, async () => {
    // Without the budget this cadence would be permanent: a row whose tie no
    // catalogue change ever breaks would come back every fortnight forever.
    const spentId = await seedArtist({
      canonicalName: 'nirvana',
      matchStatus: 'ambiguous',
      matchAttempts: MATCH_ATTEMPT_LIMIT,
      matchCheckedAt: new Date(NOW.getTime() - 365 * DAY_MS),
    });

    const summary = await runMatchArtists({
      now: () => NOW,
      client: stubClient(async () => {
        throw new Error('Spotify must not be asked about an exhausted row');
      }),
    });

    expect(summary.considered).toBe(0);
    const row = await readArtist(spentId);
    expect(row?.matchStatus).toBe('ambiguous');
    expect(row?.matchAttempts).toBe(MATCH_ATTEMPT_LIMIT);
  });

  it('spends an attempt when a re-check reproduces the tie', async () => {
    const staleId = await seedArtist({
      canonicalName: 'nirvana',
      matchStatus: 'ambiguous',
      matchAttempts: 1,
      matchCheckedAt: new Date(
        NOW.getTime() - (AMBIGUOUS_RECHECK_DAYS + 1) * DAY_MS,
      ),
    });

    const summary = await runMatchArtists({
      now: () => NOW,
      client: stubClient(async () => [
        {
          id: 'sp_nirvana_a',
          name: 'Nirvana',
          images: [],
          genres: [],
          spotifyUrl: null,
        },
        {
          id: 'sp_nirvana_b',
          name: 'Nirvana',
          images: [],
          genres: [],
          spotifyUrl: null,
        },
      ]),
    });

    expect(summary).toMatchObject({ considered: 1, ambiguous: 1 });
    const row = await readArtist(staleId);
    expect(row?.matchStatus).toBe('ambiguous');
    expect(row?.matchAttempts).toBe(2);
    expect(row?.matchCheckedAt).toEqual(NOW);
  });

  it('counts a fruitless verdict against the row and clears it on a match', async () => {
    const noMatchId = await seedArtist({ canonicalName: 'nobody at all' });
    const ambiguousId = await seedArtist({ canonicalName: 'nirvana' });
    // Carries a used-up budget from earlier runs; resolving must wipe it, or a
    // row that flips back to no_match later would start one strike from the end.
    const resolvesId = await seedArtist({
      canonicalName: 'khruangbin',
      matchAttempts: MATCH_ATTEMPT_LIMIT - 1,
    });

    await runMatchArtists({
      now: () => NOW,
      client: stubClient(async (query) => {
        if (query === 'khruangbin') {
          return [
            {
              id: 'sp_khru',
              name: 'Khruangbin',
              images: [],
              genres: [],
              spotifyUrl: null,
            },
          ];
        }
        if (query === 'nirvana') {
          return [
            {
              id: 'sp_a',
              name: 'Nirvana',
              images: [],
              genres: [],
              spotifyUrl: null,
            },
            {
              id: 'sp_b',
              name: 'NIRVANA',
              images: [],
              genres: [],
              spotifyUrl: null,
            },
          ];
        }
        return [];
      }),
    });

    expect((await readArtist(noMatchId))?.matchAttempts).toBe(1);
    expect((await readArtist(ambiguousId))?.matchAttempts).toBe(1);
    expect((await readArtist(resolvesId))?.matchAttempts).toBe(0);
  });

  it(`stops retrying a no_match row at ${MATCH_ATTEMPT_LIMIT} attempts`, async () => {
    const exhaustedId = await seedArtist({
      canonicalName: 'nobody at all',
      matchStatus: 'no_match',
      matchAttempts: MATCH_ATTEMPT_LIMIT,
      matchCheckedAt: new Date(
        NOW.getTime() - (NO_MATCH_RETRY_DAYS + 1) * DAY_MS,
      ),
    });

    const summary = await runMatchArtists({
      now: () => NOW,
      client: stubClient(async () => {
        throw new Error('Spotify must not be asked about an exhausted row');
      }),
    });

    expect(summary.considered).toBe(0);
    const row = await readArtist(exhaustedId);
    expect(row?.matchStatus).toBe('no_match');
    expect(row?.matchAttempts).toBe(MATCH_ATTEMPT_LIMIT);
  });

  // The budget is for identity work. A matched row whose photo keeps failing to
  // re-resolve still needs its next refresh, so the refresh path must not spend
  // an attempt — otherwise three flaky searches would freeze the image forever.
  it('spends no attempt on a photo refresh that clears', async () => {
    const staleId = await seedArtist({
      canonicalName: 'khruangbin',
      matchStatus: 'matched',
      spotifyArtistId: 'sp_khru',
      photoUrl: 'https://i.scdn.co/image/expired',
      photoFetchedAt: new Date(
        NOW.getTime() - (PHOTO_REFETCH_DAYS + 1) * DAY_MS,
      ),
    });

    await runMatchArtists({
      now: () => NOW,
      client: stubClient(noSearch, async () => ({ found: false })),
    });

    expect((await readArtist(staleId))?.matchAttempts).toBe(0);
  });

  it('logs and continues past a single-row failure', async () => {
    await seedArtist({ canonicalName: 'aaa boom' });
    const okId = await seedArtist({ canonicalName: 'bbb fine' });

    const summary = await runMatchArtists({
      now: () => NOW,
      client: stubClient(async (query) => {
        if (query === 'aaa boom') throw new Error('transient');
        return [];
      }),
    });

    expect(summary.failures).toBe(1);
    expect(summary.noMatch).toBe(1);
    expect((await readArtist(okId))?.matchStatus).toBe('no_match');
  });

  it('sizes the photo budget from the catalogue, within a floor and a cap', () => {
    expect(photoBudgetFor(0)).toBe(PHOTO_BUDGET_FLOOR);
    expect(photoBudgetFor(100)).toBe(PHOTO_BUDGET_FLOOR);
    // ceil(3400 / 15): enough to walk the catalogue in 15 days.
    expect(photoBudgetFor(3400)).toBe(227);
    expect(photoBudgetFor(1_000_000)).toBe(PHOTO_BUDGET_CAP);
  });

  it('gives photo refreshes a budget that identity rows cannot spend', async () => {
    await seedArtist({ canonicalName: 'unmatched one' });
    await seedArtist({ canonicalName: 'unmatched two' });
    for (const name of ['photo a', 'photo b']) {
      await seedArtist({
        canonicalName: name,
        matchStatus: 'matched',
        spotifyArtistId: `sp_${name}`,
        photoUrl: 'https://i.scdn.co/image/old',
        photoFetchedAt: new Date(NOW.getTime() - 25 * DAY_MS),
      });
    }
    const lookup = vi.fn(async () => ({
      found: true as const,
      imageUrl: 'https://i.scdn.co/image/renewed',
      name: null,
    }));
    const searched: string[] = [];

    const summary = await runMatchArtists({
      batchSize: 1,
      photoBudget: 2,
      now: () => NOW,
      client: stubClient(async (query) => {
        searched.push(query);
        return [];
      }, lookup),
    });

    expect(searched).toHaveLength(1);
    expect(lookup).toHaveBeenCalledTimes(2);
    expect(summary.photosRefreshed).toBe(2);
    expect(summary.considered).toBe(3);
    expect(bucketTotal(summary)).toBe(summary.considered);
  });

  it('refreshes the oldest photo first, unstamped rows ahead of all', async () => {
    const days = { unstamped: null, oldest: 28, middle: 24, newest: 21 };
    for (const [name, age] of Object.entries(days)) {
      await seedArtist({
        canonicalName: name,
        matchStatus: 'matched',
        spotifyArtistId: `sp_${name}`,
        photoUrl: 'https://i.scdn.co/image/old',
        photoFetchedAt:
          age === null ? null : new Date(NOW.getTime() - age * DAY_MS),
      });
    }
    const asked: string[] = [];

    await runMatchArtists({
      photoBudget: 2,
      now: () => NOW,
      client: stubClient(noSearch, async (spotifyId) => {
        asked.push(spotifyId);
        return {
          found: true as const,
          imageUrl: 'https://i.scdn.co/image/n',
          name: null,
        };
      }),
    });

    expect(asked).toEqual(['sp_unstamped', 'sp_oldest']);
  });

  it('keeps every photo under the readers 30-day ceiling across a simulated cycle', async () => {
    // 60 photos aged 0..29 days, two of each, and the budget the sizing rule
    // gives for 60 photos (ceil(60 / cycle days) = 4), passed explicitly because it
    // is below the production floor.
    const total = 60;
    const budget = Math.ceil(total / PHOTO_BUDGET_CYCLE_DAYS);
    const ceilingDays = PHOTO_MAX_AGE_DAYS;
    for (let n = 0; n < total; n += 1) {
      await seedArtist({
        canonicalName: `photo ${String(n).padStart(2, '0')}`,
        matchStatus: 'matched',
        spotifyArtistId: `sp_${n}`,
        photoUrl: 'https://i.scdn.co/image/old',
        photoFetchedAt: new Date(NOW.getTime() - (n % 30) * DAY_MS),
      });
    }
    const lookup = vi.fn(async () => ({
      found: true as const,
      imageUrl: 'https://i.scdn.co/image/renewed',
      name: null,
    }));

    for (let day = 0; day < 45; day += 1) {
      const runAt = new Date(NOW.getTime() + day * DAY_MS);
      await runMatchArtists({
        photoBudget: budget,
        now: () => runAt,
        client: stubClient(noSearch, lookup),
      });
      // The next night's run is the next chance to refresh: nothing may be
      // past the ceiling by then.
      const nextRun = runAt.getTime() + DAY_MS;
      const rows = await testDb.select().from(artists);
      for (const row of rows) {
        const ageDays =
          (nextRun - (row.photoFetchedAt?.getTime() ?? nextRun)) / DAY_MS;
        expect(ageDays).toBeLessThan(ceilingDays);
      }
    }
    expect(lookup.mock.calls.length).toBeLessThanOrEqual(45 * budget);
  });

  it('defaults the batch size to the exported constant', () => {
    expect(MATCH_BATCH_SIZE).toBeGreaterThan(0);
  });
  describe('MusicBrainz-row photo pass', () => {
    const MB_ID = '00000000-0000-4000-8000-0000000000aa';
    const seedNotableAct = () =>
      testDb.insert(mbArtists).values({
        mbid: MB_ID,
        name: 'Notable Act',
        spotifyId: 'sp_notable',
        wikidataId: 'Q1',
      });
    const cleanMb = async () => {
      await testDb.delete(mbArtistPhotos);
      await testDb.delete(mbArtists);
    };

    it('runs after our own artists and counts its photos in the summary', async () => {
      await cleanMb();
      await seedNotableAct();
      try {
        const summary = await runMatchArtists({
          now: () => NOW,
          client: stubClient(noSearch, async () => ({
            found: true,
            imageUrl: 'https://i.scdn.co/image/mb',
            name: null,
          })),
        });

        expect(summary).toMatchObject({
          mbPhotosRefreshed: 1,
          mbPhotosEmpty: 0,
          abortedReason: null,
        });
        const [photo] = await testDb.select().from(mbArtistPhotos);
        expect(photo?.photoUrl).toBe('https://i.scdn.co/image/mb');
      } finally {
        await cleanMb();
      }
    });

    it('is skipped when our own artists pass hit a rate limit', async () => {
      await cleanMb();
      await seedNotableAct();
      await seedArtist({ name: 'Ours', canonicalName: 'ours' });
      try {
        const summary = await runMatchArtists({
          now: () => NOW,
          client: stubClient(async () => {
            throw new SpotifyRateLimitError();
          }),
        });

        expect(summary.abortedReason).toBe('rate_limit');
        expect(summary.mbPhotosRefreshed).toBe(0);
        expect(await testDb.select().from(mbArtistPhotos)).toEqual([]);
      } finally {
        await cleanMb();
      }
    });
  });
});
