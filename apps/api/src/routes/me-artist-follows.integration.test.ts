// Integration tests for the viewer-scoped follow collection (native following
// eng spec §7.5, §9.3):
//   GET  /v1/me/artist-follows       — signed-in only, no plan gate
//   POST /v1/me/artist-follows/bulk  — signed-in only, no plan gate
import { describe, it, expect, beforeEach, vi } from 'vitest';

interface MockAuth {
  userId: string;
  sessionClaims: { metadata?: { role?: string } };
}

const { authState } = vi.hoisted(() => {
  const state: { current: MockAuth | null } = { current: null };
  return { authState: state };
});

vi.mock('@hono/clerk-auth', () => ({
  clerkMiddleware: () => async (_ctx: unknown, next: () => Promise<void>) =>
    next(),
  getAuth: () => authState.current,
}));

import { eq, sql } from 'drizzle-orm';
import { artists, subscriptions, userArtistFollows } from '@concert-crawl/db';
import type {
  ArtistFollowSource,
  BulkFollowResponse,
  FollowedArtist,
} from '@concert-crawl/types';
import { testDb } from '../test/helpers/db.js';
import { createApp } from '../app.js';
import {
  clearTables,
  seedArtist,
  seedEvent,
  seedVenue,
} from '../test/helpers/seed.js';

const app = createApp();

const USER = 'user_me_follows_1';

const FUTURE_DATE = '2030-06-01';
const LATER_DATE = '2031-06-01';
const PAST_DATE = '2020-06-01';

const signIn = () => {
  authState.current = { userId: USER, sessionClaims: {} };
};

const seedFollow = async (
  artistName: string,
  source: ArtistFollowSource = 'manual',
) => {
  await testDb.insert(userArtistFollows).values({
    userId: USER,
    artistName,
    canonicalName: artistName.toLowerCase().trim(),
    source,
  });
};

const seedFollowAt = async (
  artistName: string,
  source: ArtistFollowSource,
  createdAt: Date,
) => {
  await testDb.insert(userArtistFollows).values({
    userId: USER,
    artistName,
    canonicalName: artistName.toLowerCase().trim(),
    source,
    createdAt,
  });
};

const seedPremium = async () => {
  await testDb.insert(subscriptions).values({
    userId: USER,
    stripeCustomerId: `cus_${USER}`,
    stripeSubscriptionId: `sub_${USER}`,
    tier: 'premium',
    status: 'active',
    currentPeriodEnd: new Date(Date.now() + 30 * 86400000),
  });
};

const fetchList = async () => {
  const res = await app.request('/v1/me/artist-follows');
  const body: { success: boolean; data: FollowedArtist[] } = await res.json();
  return { status: res.status, body };
};

const postBulk = async (slugs: unknown) => {
  const res = await app.request('/v1/me/artist-follows/bulk', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ slugs }),
  });
  const body: {
    success: boolean;
    data?: BulkFollowResponse;
    code?: string;
    feature?: string;
  } = await res.json();
  return { status: res.status, body };
};

beforeEach(async () => {
  await clearTables();
  await testDb.execute(sql`TRUNCATE subscriptions, gifted_comps, user_billing`);
  authState.current = null;
});

describe('GET /v1/me/artist-follows', () => {
  it('401s an anonymous request', async () => {
    const { status } = await fetchList();
    expect(status).toBe(401);
  });

  // No plan gate: a free-tier account reads its list like any other.
  it('succeeds for a FREE-tier user without a 403', async () => {
    await seedFollow('Phoebe Bridgers');
    signIn();

    const { status, body } = await fetchList();
    expect(status).toBe(200);
    expect(body.data).toHaveLength(1);
    expect(body.data[0]?.name).toBe('Phoebe Bridgers');
  });

  it('returns an empty array when the user follows nobody', async () => {
    signIn();
    const { status, body } = await fetchList();
    expect(status).toBe(200);
    expect(body.data).toEqual([]);
  });

  it('carries the follow source and a page slug when the artist has one', async () => {
    await seedArtist({
      name: 'Phoebe Bridgers',
      photoUrl: 'https://img/pb.jpg',
    });
    await seedFollow('Phoebe Bridgers', 'spotify_top');
    signIn();

    const { body } = await fetchList();
    const [row] = body.data;
    expect(row?.source).toBe('spotify_top');
    expect(row?.slug).toBe('phoebe-bridgers');
    expect(row?.photoUrl).toBe('https://img/pb.jpg');
    expect(row?.canonicalName).toBe('phoebe bridgers');
    expect(typeof row?.followedAt).toBe('string');
  });

  // The partial unique index is (user_id, canonical_name) WHERE source='manual',
  // so a manual row and a Spotify one coexist for the same artist by design.
  // The list is a read, and reads are source-agnostic: one entry, manual wins.
  it('shows the name the artist page shows, not the one saved at follow time', async () => {
    const artist = await seedArtist({ name: 'Mvtant' });
    await seedFollow('Mvtant');
    await testDb
      .update(artists)
      .set({ name: 'MVTANT' })
      .where(eq(artists.id, artist.id));
    signIn();

    const { body } = await fetchList();
    expect(body.data[0]?.name).toBe('MVTANT');
  });

  it('lists an artist once when both a manual and a Spotify row exist', async () => {
    await seedArtist({ name: 'Phoebe Bridgers' });
    await seedFollow('Phoebe Bridgers', 'spotify_followed');
    await seedFollow('Phoebe Bridgers', 'manual');
    signIn();

    const { body } = await fetchList();
    expect(body.data).toHaveLength(1);
    expect(body.data[0]?.source).toBe('manual');
  });

  // The collapse picks the manual row but the Spotify one may be newer, so the
  // slot it occupied is not the slot its `followedAt` belongs in. Ordering has
  // to be re-derived from the rows that actually ship.
  it('orders by the followedAt it returns, not by the row the collapse dropped', async () => {
    await seedArtist({ name: 'Alpha Act' });
    await seedArtist({ name: 'Beta Act' });
    // Alpha: an old manual row plus a NEWER Spotify row. The manual row wins
    // the collapse, so Alpha must sort by its old date and fall behind Beta.
    await seedFollowAt('Alpha Act', 'manual', new Date('2026-01-01'));
    await seedFollowAt('Alpha Act', 'spotify_followed', new Date('2026-06-01'));
    await seedFollowAt('Beta Act', 'manual', new Date('2026-03-01'));
    signIn();

    const { body } = await fetchList();
    expect(body.data.map((row) => row.name)).toEqual(['Beta Act', 'Alpha Act']);
    expect(body.data[1]?.followedAt.startsWith('2026-01-01')).toBe(true);
  });

  // A Spotify-synced follow for an act never billed in Denver has no
  // projection row, so there is nothing to link to. Not an error.
  it.each(['series', 'not_an_artist'] as const)(
    'leaves out a follow on a name since ruled %s, and brings it back when the ruling is lifted',
    async (matchStatus) => {
      signIn();
      const ruled = await seedArtist({
        name: 'Swing Nights',
        matchStatus,
        hidden: true,
      });
      await seedFollow('Swing Nights');
      await seedFollow('Wooli');

      const { body } = await fetchList();
      expect(body.data.map((follow) => follow.name)).toEqual(['Wooli']);

      await testDb
        .update(artists)
        .set({ matchStatus: 'unmatched', hidden: false })
        .where(eq(artists.id, ruled.id));
      const lifted = await fetchList();
      expect(lifted.body.data.map((follow) => follow.name).sort()).toEqual([
        'Swing Nights',
        'Wooli',
      ]);
    },
  );

  it('still lists a follow on an artist hidden for another reason', async () => {
    signIn();
    await seedArtist({ name: 'Phoebe Bridgers', hidden: true });
    await seedFollow('Phoebe Bridgers');

    const { body } = await fetchList();
    expect(body.data.map((follow) => follow.name)).toEqual(['Phoebe Bridgers']);
  });

  it('returns a null slug when no projection row exists', async () => {
    await seedFollow('Never Played Denver');
    signIn();

    const { body } = await fetchList();
    expect(body.data[0]?.slug).toBeNull();
    expect(body.data[0]?.photoUrl).toBeNull();
  });

  it('returns a null nextShow for a followed artist with no upcoming show', async () => {
    const venue = await seedVenue();
    await seedArtist({ name: 'Phoebe Bridgers' });
    await seedEvent(venue.id, { artist: 'Phoebe Bridgers', date: PAST_DATE });
    await seedFollow('Phoebe Bridgers');
    signIn();

    const { status, body } = await fetchList();
    expect(status).toBe(200);
    expect(body.data[0]?.nextShow).toBeNull();
  });

  it('returns the EARLIEST upcoming show as nextShow', async () => {
    const venue = await seedVenue({ name: 'Globe Hall', slug: 'globe-hall' });
    await seedArtist({ name: 'Phoebe Bridgers' });
    const soonest = await seedEvent(venue.id, {
      artist: 'Phoebe Bridgers',
      date: FUTURE_DATE,
      ticketPriceMin: '28.50',
    });
    await seedEvent(venue.id, {
      artist: 'Phoebe Bridgers',
      title: 'Phoebe later',
      date: LATER_DATE,
    });
    await seedFollow('Phoebe Bridgers');
    signIn();

    const { body } = await fetchList();
    // The shelf card prints the price under the date line, so nextShow carries
    // it — and carries it raw, because the card colours the row on the
    // null-vs-priced distinction.
    expect(body.data[0]?.nextShow).toEqual({
      eventId: soonest.id,
      iso: FUTURE_DATE,
      venue: 'Globe Hall',
      venueSlug: 'globe-hall',
      price: 28.5,
      genres: [],
    });
  });

  it('ignores a hidden-from-consumer show when picking nextShow', async () => {
    const venue = await seedVenue();
    await seedArtist({ name: 'Phoebe Bridgers' });
    await seedEvent(venue.id, {
      artist: 'Phoebe Bridgers',
      date: FUTURE_DATE,
      hiddenFromConsumer: true,
    });
    await seedFollow('Phoebe Bridgers');
    signIn();

    const { body } = await fetchList();
    expect(body.data[0]?.nextShow).toBeNull();
  });

  it('scopes to the requesting viewer', async () => {
    await testDb.insert(userArtistFollows).values({
      userId: 'user_someone_else',
      artistName: 'Phoebe Bridgers',
      canonicalName: 'phoebe bridgers',
      source: 'manual',
    });
    signIn();

    const { body } = await fetchList();
    expect(body.data).toEqual([]);
  });
});

describe('POST /v1/me/artist-follows/bulk', () => {
  it('401s an anonymous request', async () => {
    const { status } = await postBulk(['phoebe-bridgers']);
    expect(status).toBe(401);
  });

  it('401s an anonymous request before validating the body', async () => {
    const { status } = await postBulk('not-an-array');
    expect(status).toBe(401);
  });

  it('follows for a free-tier user now that following is unlocked', async () => {
    await seedArtist({ name: 'Phoebe Bridgers' });
    signIn();

    const { status, body } = await postBulk(['phoebe-bridgers']);
    expect(status).toBe(200);
    expect(body.data?.followedCount).toBe(1);
    const rows = await testDb.select().from(userArtistFollows);
    expect(rows).toHaveLength(1);
  });

  it('rejects a malformed body with 400', async () => {
    await seedPremium();
    signIn();

    expect((await postBulk([])).status).toBe(400);
    expect((await postBulk('phoebe-bridgers')).status).toBe(400);
    expect((await postBulk(['Not A Slug'])).status).toBe(400);
  });

  it('rejects a slug list over the cap with 400', async () => {
    await seedPremium();
    signIn();

    const tooMany = Array.from({ length: 51 }, (_, i) => `artist-${i}`);
    expect((await postBulk(tooMany)).status).toBe(400);
  });

  it('follows every matched slug and reports per-slug results', async () => {
    await seedArtist({ name: 'Phoebe Bridgers' });
    await seedArtist({ name: 'MJ Lenderman' });
    await seedPremium();
    signIn();

    const { status, body } = await postBulk([
      'phoebe-bridgers',
      'mj-lenderman',
      'no-such-artist',
    ]);
    expect(status).toBe(200);
    expect(body.data?.followedCount).toBe(2);
    expect(body.data?.results).toEqual([
      { slug: 'phoebe-bridgers', status: 'followed' },
      { slug: 'mj-lenderman', status: 'followed' },
      { slug: 'no-such-artist', status: 'artist_not_found' },
    ]);

    const rows = await testDb.select().from(userArtistFollows);
    expect(rows).toHaveLength(2);
  });

  // Idempotence: re-committing a selection that half landed is a success, not
  // a conflict.
  it('is idempotent on a repeat call', async () => {
    await seedArtist({ name: 'Phoebe Bridgers' });
    await seedPremium();
    signIn();

    const first = await postBulk(['phoebe-bridgers']);
    expect(first.body.data?.followedCount).toBe(1);

    const second = await postBulk(['phoebe-bridgers']);
    expect(second.status).toBe(200);
    expect(second.body.data?.followedCount).toBe(0);
    expect(second.body.data?.results).toEqual([
      { slug: 'phoebe-bridgers', status: 'already_following' },
    ]);

    const rows = await testDb.select().from(userArtistFollows);
    expect(rows).toHaveLength(1);
  });

  // A Spotify-sourced row is already visible as "following" everywhere else,
  // so bulk must agree with the screen the caller came from. It still writes
  // the manual anchor, which is what survives the user unfollowing on Spotify.
  it('reports a Spotify-sourced follow as already following, and still anchors it', async () => {
    await seedArtist({ name: 'Phoebe Bridgers' });
    await seedPremium();
    await seedFollow('Phoebe Bridgers', 'spotify_followed');
    signIn();

    const { body } = await postBulk(['phoebe-bridgers']);
    expect(body.data?.results).toEqual([
      { slug: 'phoebe-bridgers', status: 'already_following' },
    ]);
    expect(body.data?.followedCount).toBe(0);

    const rows = await testDb.select().from(userArtistFollows);
    expect(rows.map((row) => row.source).sort()).toEqual([
      'manual',
      'spotify_followed',
    ]);
  });

  it('dedupes a repeated slug within one body', async () => {
    await seedArtist({ name: 'Phoebe Bridgers' });
    await seedPremium();
    signIn();

    const { body } = await postBulk(['phoebe-bridgers', 'phoebe-bridgers']);
    expect(body.data?.results).toEqual([
      { slug: 'phoebe-bridgers', status: 'followed' },
    ]);
    expect(body.data?.followedCount).toBe(1);
  });

  it('reports a hidden artist as not found', async () => {
    await seedArtist({ name: 'Phoebe Bridgers', hidden: true });
    await seedPremium();
    signIn();

    const { body } = await postBulk(['phoebe-bridgers']);
    expect(body.data?.results).toEqual([
      { slug: 'phoebe-bridgers', status: 'artist_not_found' },
    ]);
    expect(body.data?.followedCount).toBe(0);
  });

  it('rows written by bulk read back on the list endpoint', async () => {
    await seedArtist({ name: 'Phoebe Bridgers' });
    await seedPremium();
    signIn();

    await postBulk(['phoebe-bridgers']);
    const { body } = await fetchList();
    expect(body.data).toHaveLength(1);
    expect(body.data[0]?.source).toBe('manual');
    expect(body.data[0]?.slug).toBe('phoebe-bridgers');
  });
});
