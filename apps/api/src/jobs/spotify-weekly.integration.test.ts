// Integration tests for the weekly Spotify job (#763 PR 4, eng spec §8.1).
// Clerk is stubbed at the SDK boundary and Resend at the module boundary —
// the DB is real (per-worktree test DB), so the email dedupe log and the
// observability row are asserted against actual rows.
//
// fetch is stubbed to throw: the job no longer imports from Spotify, and any
// outbound call would be the resurrection bug coming back. Spotify-sourced
// follows are seeded directly, the way connect and Refresh write them.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const { clerkState, resendState, shellState } = vi.hoisted(() => ({
  shellState: { mailingAddress: null as string | null },
  clerkState: {
    // userId → primary email address (absent = no recipient).
    emails: new Map<string, string>(),
    // userId → public metadata role, for the flag's Beta rung.
    roles: new Map<string, string>(),
  },
  resendState: {
    sends: [] as Array<{ to: string; subject: string; html: string }>,
  },
}));

vi.mock('@clerk/backend', () => ({
  createClerkClient: () => ({
    users: {
      getUser: async (userId: string) => ({
        primaryEmailAddressId: 'em_primary',
        emailAddresses: clerkState.emails.has(userId)
          ? [
              {
                id: 'em_primary',
                emailAddress: clerkState.emails.get(userId),
              },
            ]
          : [],
        externalAccounts: [],
      }),
      getUserList: async ({ userId }: { userId: string[] }) => ({
        data: userId.map((id) => ({
          id,
          publicMetadata: { role: clerkState.roles.get(id) },
        })),
      }),
    },
  }),
}));

vi.mock('resend', () => ({
  Resend: class {
    emails = {
      send: async (payload: { to: string; subject: string; html: string }) => {
        resendState.sends.push(payload);
        return { data: { id: `re_${resendState.sends.length}` }, error: null };
      },
    };
  },
}));

// The real address is a constant that is null until one is picked; the job
// must be testable on both sides of it.
vi.mock('../emails/layout.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../emails/layout.js')>()),
  get MAILING_ADDRESS() {
    return shellState.mailingAddress;
  },
}));

import { and, eq, inArray } from 'drizzle-orm';
import {
  costTracking,
  emailSendLog,
  featureFlags,
  featureFlagUsers,
  userArtistFollows,
  userNotificationPreferences,
  userEvents,
  userSpotifyConnections,
} from '@concert-crawl/db';
import { canonicalizeArtist } from '@concert-crawl/crawler-core/canonical';
import {
  clearTables,
  seedArtist,
  seedEvent,
  seedVenue,
} from '../test/helpers/seed.js';
import { testDb } from '../test/helpers/db.js';
import { setFeatureFlag } from '../test/helpers/feature-flags.js';
import { clearFeatureFlagCache } from '../lib/feature-flags.js';
import { runSpotifyWeekly } from './spotify-weekly.js';

// The job makes no outbound calls at all. Any fetch is a regression, so the
// stub fails the test rather than answering it.
const rejectAllFetch = async (input: RequestInfo | URL): Promise<Response> => {
  const url =
    typeof input === 'string'
      ? input
      : input instanceof URL
        ? input.toString()
        : input.url;
  throw new Error(`spotify-weekly made an outbound request: ${url}`);
};

// Fixed clock: Monday 2026-07-20 (Denver). ISO week 2026-W30; digest window
// is 2026-07-20 … 2026-07-26 inclusive.
const NOW = new Date('2026-07-20T18:00:00Z');
const ISO_WEEK = '2026-W30';

let userSeq = 0;
let USER = 'user-weekly-1';

// The weekly digest is opt-in (migration 0124): nobody is mailed without a
// preferences row that says so. An upsert, so a test can flip it after a
// helper has already opted the user in.
async function seedDigestOptIn(userId: string, enabled = true): Promise<void> {
  await testDb
    .insert(userNotificationPreferences)
    .values({ userId, weeklyDigestEnabled: enabled })
    .onConflictDoUpdate({
      target: userNotificationPreferences.userId,
      set: { weeklyDigestEnabled: enabled },
    });
}

// Opts the user in as well: nearly every test here is about what happens to
// someone who wants the mail.
async function seedConnection(
  userId: string,
  overrides: Partial<typeof userSpotifyConnections.$inferInsert> = {},
): Promise<void> {
  await testDb.insert(userSpotifyConnections).values({
    userId,
    spotifyUserId: `spotify-${userId}`,
    status: 'connected',
    digestEnabled: true,
    ...overrides,
  });
  await seedDigestOptIn(userId);
}

// Stands in for what connect and Refresh write — the job itself no longer
// creates these rows.
async function seedSpotifyFollow(
  userId: string,
  artists: Array<{ id: string; name: string }>,
): Promise<void> {
  if (artists.length === 0) return;
  await testDb.insert(userArtistFollows).values(
    artists.map((artist) => ({
      userId,
      artistName: artist.name,
      canonicalName: canonicalizeArtist(artist.name),
      spotifyArtistId: artist.id,
      source: 'spotify_followed' as const,
    })),
  );
}

async function getDigestLogRows(userId: string) {
  return testDb
    .select()
    .from(emailSendLog)
    .where(
      and(
        eq(emailSendLog.templateKey, 'spotify_digest'),
        eq(emailSendLog.userId, userId),
      ),
    );
}

async function getSpotifyFollows(userId: string) {
  return testDb
    .select()
    .from(userArtistFollows)
    .where(
      and(
        eq(userArtistFollows.userId, userId),
        inArray(userArtistFollows.source, ['spotify_followed', 'spotify_top']),
      ),
    );
}

beforeEach(async () => {
  userSeq += 1;
  USER = `user-weekly-${userSeq}`;
  clerkState.emails.clear();
  clerkState.roles.clear();
  shellState.mailingAddress = 'PO Box 123, Denver, CO 80202';
  resendState.sends = [];
  await clearTables();
  // Off by default; every suite but the holds one is about a digest that runs.
  await setFeatureFlag('weekly-digest', true);
  // Not covered by clearTables' truncate list — clean up per test.
  await testDb.delete(emailSendLog);
  // The drain-background setup installs a reject-all fetch guard in a
  // beforeAll that runs after this module evaluates; re-stub per test.
  vi.stubGlobal('fetch', rejectAllFetch);
  vi.stubEnv('RESEND_API_KEY', 're_test_key');
  // sendTransactionalEmail resolves the recipient's address through Clerk.
  vi.stubEnv('CLERK_SECRET_KEY', 'sk_test_key');
  vi.stubEnv('EMAIL_UNSUBSCRIBE_SECRET', 'weekly-job-test-secret');
  vi.stubEnv('SPOTIFY_SYNC_DRY_RUN', '');
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('runSpotifyWeekly — never imports from Spotify', () => {
  it('adds no follows and leaves the connection row untouched', async () => {
    // The unfollow this job used to undo: the artist is gone from our table,
    // and a resurrecting run would put it back within the week.
    await seedConnection(USER);

    await runSpotifyWeekly(NOW);

    expect(await getSpotifyFollows(USER)).toHaveLength(0);
    const [connection] = await testDb
      .select()
      .from(userSpotifyConnections)
      .where(eq(userSpotifyConnections.userId, USER));
    expect(connection?.status).toBe('connected');
    expect(connection?.lastSyncedAt).toBeNull();
  });

  it('does not resurrect a follow the user removed here', async () => {
    await seedConnection(USER);
    await seedSpotifyFollow(USER, [
      { id: 'sp1', name: 'Sleep Token' },
      { id: 'sp2', name: 'Lightning Bug' },
    ]);
    // The user unfollows one of them in Concert Crawl while it stays followed
    // on their Spotify account.
    await testDb
      .delete(userArtistFollows)
      .where(
        and(
          eq(userArtistFollows.userId, USER),
          eq(userArtistFollows.canonicalName, 'sleep token'),
        ),
      );

    await runSpotifyWeekly(NOW);

    const remaining = await getSpotifyFollows(USER);
    expect(remaining.map((row) => row.canonicalName)).toEqual([
      'lightning bug',
    ]);
  });
});

describe('runSpotifyWeekly — digest phase (§8.1 phase 1)', () => {
  it('sends a matched-show digest, deduped per ISO week', async () => {
    await seedConnection(USER);
    clerkState.emails.set(USER, 'weekly@example.com');
    await seedSpotifyFollow(USER, [{ id: 'sp1', name: 'Sleep Token' }]);

    const venue = await seedVenue({ slug: `venue-${USER}` });
    // In window (2026-07-20 … 2026-07-26) and matching.
    await seedEvent(venue.id, {
      artist: 'Sleep Token',
      canonicalArtist: 'sleep token',
      date: '2026-07-22',
      ticketPriceMin: '42.00',
    });
    // Matching artist but OUTSIDE the 7-day window — must not count.
    await seedEvent(venue.id, {
      artist: 'Sleep Token',
      title: 'Sleep Token later',
      canonicalArtist: 'sleep token',
      date: '2026-07-28',
    });
    // In window but not followed — must not match.
    await seedEvent(venue.id, {
      artist: 'Unrelated Band',
      canonicalArtist: 'unrelated band',
      date: '2026-07-23',
    });

    await runSpotifyWeekly(NOW);

    const rows = await getDigestLogRows(USER);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.dedupeKey).toBe(`${USER}:${ISO_WEEK}`);
    expect(rows[0]?.status).toBe('sent');

    expect(resendState.sends).toHaveLength(1);
    const send = resendState.sends[0];
    expect(send?.to).toBe('weekly@example.com');
    expect(send?.subject).toBe('1 show this week by an artist you follow');
    expect(send?.html).toContain('Sleep Token');
    expect(send?.html).toContain('$42');
    // Signed one-click unsubscribe link in the footer (spec §8.2).
    expect(send?.html).toContain('/v1/email/unsubscribe?uid=');

    // Second run in the same ISO week: dedupe key already consumed, and the
    // retry's summary must not report the deduped no-op as a send.
    await runSpotifyWeekly(NOW);
    expect(await getDigestLogRows(USER)).toHaveLength(1);
    expect(resendState.sends).toHaveLength(1);
    const costs = await testDb
      .select()
      .from(costTracking)
      .where(eq(costTracking.service, 'spotify'));
    const summaries = costs
      .filter((row) => (row.metadata ?? '').includes('"job":"spotify-weekly"'))
      .sort((a, b) => a.recordedAt.getTime() - b.recordedAt.getTime());
    expect(summaries).toHaveLength(2);
    expect(summaries[0]?.metadata).toContain('"digestSent":1');
    expect(summaries[1]?.metadata).toContain('"digestSent":0');
  });

  it('leaves a show at an inactive venue out of the digest', async () => {
    await seedConnection(USER);
    clerkState.emails.set(USER, 'weekly@example.com');
    await seedSpotifyFollow(USER, [
      { id: 'sp1', name: 'Sleep Token' },
      { id: 'sp2', name: 'Closed Hall Act' },
    ]);
    const open = await seedVenue({ slug: `venue-open-${USER}` });
    const closed = await seedVenue({
      slug: `venue-closed-${USER}`,
      active: false,
    });
    await seedEvent(open.id, {
      artist: 'Sleep Token',
      canonicalArtist: 'sleep token',
      date: '2026-07-22',
    });
    await seedEvent(closed.id, {
      artist: 'Closed Hall Act',
      canonicalArtist: 'closed hall act',
      date: '2026-07-23',
    });

    await runSpotifyWeekly(NOW);

    expect(resendState.sends).toHaveLength(1);
    const send = resendState.sends[0];
    expect(send?.subject).toBe('1 show this week by an artist you follow');
    expect(send?.html).toContain('Sleep Token');
    expect(send?.html).not.toContain('Closed Hall Act');
  });

  it('carries the Emails v2 row data: photo, genre, tour, time and Watching', async () => {
    await seedConnection(USER);
    clerkState.emails.set(USER, 'weekly@example.com');
    await seedSpotifyFollow(USER, [
      { id: 'sp1', name: 'Sleep Token' },
      { id: 'sp2', name: 'Geese' },
    ]);
    const venue = await seedVenue({ slug: `venue-${USER}` });
    const watched = await seedEvent(venue.id, {
      artist: 'Sleep Token',
      canonicalArtist: 'sleep token',
      date: '2026-07-22',
      showTime: '19:30:00',
      tourName: 'Even In Arcadia Tour',
      imageUrl: 'https://images.example/sleep-token.jpg',
      genre: ['metal'],
    });
    await seedEvent(venue.id, {
      artist: 'Geese',
      canonicalArtist: 'geese',
      date: '2026-07-23',
      showTime: '20:00:00',
      // Not https, so the row falls back to the genre tile; the lead bucketed
      // genre (indie) colours it, skipping the unbucketed one before it.
      imageUrl: 'http://images.example/geese.jpg',
      genre: ['not-a-genre', 'indie'],
    });
    await testDb.insert(userEvents).values({
      userId: USER,
      eventId: watched.id,
      status: 'watching',
    });

    await runSpotifyWeekly(NOW);

    const html = resendState.sends[0]?.html ?? '';
    expect(html).toContain('src="https://images.example/sleep-token.jpg"');
    expect(html).toContain('cc-gi-metal');
    expect(html).toContain('Even In Arcadia Tour');
    expect(html).toContain('Wed, Jul 22 · 7:30 PM');
    expect(html).toContain('Jul 20–26');
    // Watching only on the show this user watches; the other row is a tile.
    expect(html.match(/>Watching</g)).toHaveLength(1);
    expect(html).toContain('role="img" aria-label="Geese"');
    expect(html).not.toContain('http://images.example/geese.jpg');
    expect(html).toContain('cc-gi-indie');
  });

  it('counts a failed send as digestFailures, not digestSent', async () => {
    await seedConnection(USER);
    clerkState.emails.set(USER, 'weekly@example.com');
    await seedSpotifyFollow(USER, [{ id: 'sp1', name: 'Sleep Token' }]);
    const venue = await seedVenue({ slug: `venue-${USER}` });
    await seedEvent(venue.id, {
      artist: 'Sleep Token',
      canonicalArtist: 'sleep token',
      date: '2026-07-22',
    });
    // sendTransactionalEmail resolves 'failed' when RESEND_API_KEY is unset.
    vi.stubEnv('RESEND_API_KEY', '');

    await runSpotifyWeekly(NOW);

    expect(resendState.sends).toHaveLength(0);
    const costs = await testDb
      .select()
      .from(costTracking)
      .where(eq(costTracking.service, 'spotify'));
    const summary = costs.find((row) =>
      (row.metadata ?? '').includes('"job":"spotify-weekly"'),
    );
    expect(summary?.metadata).toContain('"digestSent":0');
    expect(summary?.metadata).toContain('"digestFailures":1');
  });

  it('matches via canonical_supporting overlap too (§9.1)', async () => {
    await seedConnection(USER);
    clerkState.emails.set(USER, 'support-slot@example.com');
    await seedSpotifyFollow(USER, [{ id: 'sp2', name: 'Lightning Bug' }]);

    const venue = await seedVenue({ slug: `venue-${USER}` });
    await seedEvent(venue.id, {
      artist: 'Wednesday',
      canonicalArtist: 'wednesday',
      canonicalSupporting: ['lightning bug'],
      date: '2026-07-24',
    });

    await runSpotifyWeekly(NOW);

    const rows = await getDigestLogRows(USER);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.status).toBe('sent');
    expect(resendState.sends[0]?.html).toContain('Wednesday');
  });

  it('matches a derived headliner behind an event-shaped title (§9.1)', async () => {
    // The derivation ladder writes the bill it read out of the title into
    // canonical_headliners, but canonical_artist keeps tracking events.artist,
    // which stays the event's display string. Matching on the equality arm
    // alone would never reach this row.
    await seedConnection(USER);
    clerkState.emails.set(USER, 'derived-headliner@example.com');
    await seedSpotifyFollow(USER, [{ id: 'sp3', name: 'Kokoroko' }]);

    const venue = await seedVenue({ slug: `venue-${USER}` });
    await seedEvent(venue.id, {
      artist: 'Jazz Series presents',
      canonicalArtist: 'jazz series presents',
      canonicalHeadliners: ['kokoroko'],
      date: '2026-07-24',
    });

    await runSpotifyWeekly(NOW);

    const rows = await getDigestLogRows(USER);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.status).toBe('sent');
    // The subject, not the body, is what proves the match. A zero-match week
    // still sends — the light variant's taste picks would surface this very
    // event — so asserting on the body alone passes with the headliner arm
    // removed.
    expect(resendState.sends[0]?.subject).toBe(
      '1 show this week by an artist you follow',
    );
    expect(resendState.sends[0]?.html).toContain('Jazz Series presents');
  });

  it('skips a Spotify connection whose owner never opted in', async () => {
    // A connection with the legacy digest flag on, and no preferences row:
    // the state every connected user is in after migration 0124 until they
    // turn the digest on.
    await testDb.insert(userSpotifyConnections).values({
      userId: USER,
      spotifyUserId: `spotify-${USER}`,
      status: 'connected',
      digestEnabled: true,
    });
    clerkState.emails.set(USER, 'never-opted@example.com');
    await seedSpotifyFollow(USER, [{ id: 'sp1', name: 'Sleep Token' }]);
    const venue = await seedVenue({ slug: `venue-${USER}` });
    await seedEvent(venue.id, {
      artist: 'Sleep Token',
      canonicalArtist: 'sleep token',
      date: '2026-07-22',
    });

    await runSpotifyWeekly(NOW);

    expect(await getDigestLogRows(USER)).toHaveLength(0);
    expect(resendState.sends).toHaveLength(0);
  });

  it('skips users who turned the digest off in preferences', async () => {
    await seedConnection(USER);
    await seedDigestOptIn(USER, false);
    clerkState.emails.set(USER, 'off@example.com');
    await seedSpotifyFollow(USER, [{ id: 'sp1', name: 'Sleep Token' }]);
    const venue = await seedVenue({ slug: `venue-${USER}` });
    await seedEvent(venue.id, {
      artist: 'Sleep Token',
      canonicalArtist: 'sleep token',
      date: '2026-07-22',
    });

    await runSpotifyWeekly(NOW);

    expect(await getDigestLogRows(USER)).toHaveLength(0);
    expect(resendState.sends).toHaveLength(0);
  });

  it('sends the zero-week light variant with up to 2 taste picks', async () => {
    await seedConnection(USER);
    clerkState.emails.set(USER, 'quiet@example.com');
    await seedSpotifyFollow(USER, [{ id: 'sp9', name: 'Nobody Playing' }]);

    const venue = await seedVenue({ slug: `venue-${USER}` });
    await seedEvent(venue.id, {
      artist: 'Pick One',
      canonicalArtist: 'pick one',
      date: '2026-07-21',
    });
    await seedEvent(venue.id, {
      artist: 'Pick Two',
      canonicalArtist: 'pick two',
      date: '2026-07-22',
    });
    await seedEvent(venue.id, {
      artist: 'Pick Three',
      canonicalArtist: 'pick three',
      date: '2026-07-23',
    });

    await runSpotifyWeekly(NOW);

    expect(await getDigestLogRows(USER)).toHaveLength(1);
    expect(resendState.sends).toHaveLength(1);
    const send = resendState.sends[0];
    expect(send?.subject).toBe('Quiet week for your artists: two picks anyway');
    // Two picks max, ordered by date.
    expect(send?.html).toContain('Pick One');
    expect(send?.html).toContain('Pick Two');
    expect(send?.html).not.toContain('Pick Three');
  });

  it('skips the send entirely on a zero-match week with no taste picks', async () => {
    await seedConnection(USER);
    clerkState.emails.set(USER, 'empty@example.com');
    await seedSpotifyFollow(USER, [{ id: 'sp9', name: 'Nobody Playing' }]);
    // No events at all in the window.

    await runSpotifyWeekly(NOW);

    expect(await getDigestLogRows(USER)).toHaveLength(0);
    expect(resendState.sends).toHaveLength(0);
  });
});

// #1515: the digest was once Spotify-shaped (recipients joined through
// user_spotify_connections, matches filtered to the spotify_* sources), which
// dropped every native follower while still reporting success. These cover
// followers with no Spotify connection at all.
describe('runSpotifyWeekly — native followers (#1515)', () => {
  const seedFollow = async (
    userId: string,
    name: string,
    { optedIn = true }: { optedIn?: boolean } = {},
  ): Promise<void> => {
    await testDb.insert(userArtistFollows).values({
      userId,
      artistName: name,
      source: 'manual',
      canonicalName: canonicalizeArtist(name),
    });
    if (optedIn) await seedDigestOptIn(userId);
  };

  it('sends to a follower with no Spotify connection at all', async () => {
    clerkState.emails.set(USER, 'native@example.com');
    const venue = await seedVenue({ slug: `venue-${USER}` });
    await seedEvent(venue.id, {
      artist: 'Sleep Token',
      canonicalArtist: 'sleep token',
      date: '2026-07-22',
      ticketPriceMin: '42.00',
    });
    await seedFollow(USER, 'Sleep Token');

    await runSpotifyWeekly(NOW);

    // No user_spotify_connections row exists for this user at any point.
    expect(
      await testDb
        .select()
        .from(userSpotifyConnections)
        .where(eq(userSpotifyConnections.userId, USER)),
    ).toHaveLength(0);
    const rows = await getDigestLogRows(USER);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.status).toBe('sent');
    expect(resendState.sends[0]?.html).toContain('Sleep Token');
  });

  it('leaves out a follow on a name since ruled a series', async () => {
    clerkState.emails.set(USER, 'series@example.com');
    const venue = await seedVenue({ slug: `venue-${USER}` });
    await seedArtist({
      name: 'Swing Nights',
      matchStatus: 'series',
      hidden: true,
    });
    for (const [artist, canonicalArtist] of [
      ['Sleep Token', 'sleep token'],
      ['Swing Nights', 'swing nights'],
    ] as const) {
      await seedEvent(venue.id, {
        artist,
        canonicalArtist,
        date: '2026-07-22',
        ticketPriceMin: '42.00',
      });
      await seedFollow(USER, artist);
    }

    await runSpotifyWeekly(NOW);

    expect(resendState.sends[0]?.html).toContain('Sleep Token');
    expect(resendState.sends[0]?.html).not.toContain('Swing Nights');
  });

  // Opt-in (migration 0124): a missing preferences row is off, not on.
  it('skips a follower who never opened Settings (no preferences row)', async () => {
    clerkState.emails.set(USER, 'lazy-row@example.com');
    const venue = await seedVenue({ slug: `venue-${USER}` });
    await seedEvent(venue.id, {
      artist: 'Sleep Token',
      canonicalArtist: 'sleep token',
      date: '2026-07-22',
    });
    await seedFollow(USER, 'Sleep Token', { optedIn: false });

    await runSpotifyWeekly(NOW);

    expect(
      await testDb
        .select()
        .from(userNotificationPreferences)
        .where(eq(userNotificationPreferences.userId, USER)),
    ).toHaveLength(0);
    expect(await getDigestLogRows(USER)).toHaveLength(0);
    expect(resendState.sends).toHaveLength(0);
  });

  it('mails nobody who opted in but follows no artist', async () => {
    clerkState.emails.set(USER, 'no-follows@example.com');
    await seedDigestOptIn(USER);

    await runSpotifyWeekly(NOW);

    expect(await getDigestLogRows(USER)).toHaveLength(0);
    expect(resendState.sends).toHaveLength(0);
  });

  it('honours weekly_digest_enabled=false from the preferences table', async () => {
    clerkState.emails.set(USER, 'opted-out@example.com');
    // The legacy column stays true: a regression back to reading the
    // connection would send this email anyway.
    await seedConnection(USER, { digestEnabled: true });
    await seedDigestOptIn(USER, false);
    const venue = await seedVenue({ slug: `venue-${USER}` });
    await seedEvent(venue.id, {
      artist: 'Sleep Token',
      canonicalArtist: 'sleep token',
      date: '2026-07-22',
    });
    // optedIn: false, or the helper would flip the row back on.
    await seedFollow(USER, 'Sleep Token', { optedIn: false });

    await runSpotifyWeekly(NOW);

    expect(await getDigestLogRows(USER)).toHaveLength(0);
    expect(resendState.sends).toHaveLength(0);
  });

  // Following is free, so a follower with no subscription row is mailed.
  it('sends to a free user: there is no plan gate', async () => {
    clerkState.emails.set(USER, 'free-native@example.com');
    const venue = await seedVenue({ slug: `venue-${USER}` });
    await seedEvent(venue.id, {
      artist: 'Sleep Token',
      canonicalArtist: 'sleep token',
      date: '2026-07-22',
    });
    await seedFollow(USER, 'Sleep Token');

    await runSpotifyWeekly(NOW);

    const rows = await getDigestLogRows(USER);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.status).toBe('sent');
    expect(resendState.sends).toHaveLength(1);
    const costs = await testDb
      .select()
      .from(costTracking)
      .where(eq(costTracking.service, 'spotify'));
    const summary = costs.find((row) =>
      (row.metadata ?? '').includes('"job":"spotify-weekly"'),
    );
    expect(summary?.metadata).toContain('"digestSent":1');
  });

  it('still sends to a Spotify follower', async () => {
    await seedConnection(USER);
    clerkState.emails.set(USER, 'both@example.com');
    await seedSpotifyFollow(USER, [{ id: 'sp1', name: 'Sleep Token' }]);
    const venue = await seedVenue({ slug: `venue-${USER}` });
    await seedEvent(venue.id, {
      artist: 'Sleep Token',
      canonicalArtist: 'sleep token',
      date: '2026-07-22',
    });

    await runSpotifyWeekly(NOW);

    expect(await getDigestLogRows(USER)).toHaveLength(1);
    expect(resendState.sends).toHaveLength(1);
  });
});

describe('runSpotifyWeekly — dry run + observability (§8.1 phase 2)', () => {
  it('SPOTIFY_SYNC_DRY_RUN=1 sends no emails but still records the summary row', async () => {
    vi.stubEnv('SPOTIFY_SYNC_DRY_RUN', '1');
    await seedConnection(USER);
    clerkState.emails.set(USER, 'dry@example.com');
    await seedSpotifyFollow(USER, [{ id: 'sp1', name: 'Sleep Token' }]);
    const venue = await seedVenue({ slug: `venue-${USER}` });
    await seedEvent(venue.id, {
      artist: 'Sleep Token',
      canonicalArtist: 'sleep token',
      date: '2026-07-22',
    });

    await runSpotifyWeekly(NOW);

    expect(await getDigestLogRows(USER)).toHaveLength(0);
    expect(resendState.sends).toHaveLength(0);

    const costs = await testDb
      .select()
      .from(costTracking)
      .where(eq(costTracking.service, 'spotify'));
    const summaries = costs.filter((row) =>
      (row.metadata ?? '').includes('"job":"spotify-weekly"'),
    );
    expect(summaries).toHaveLength(1);
    expect(summaries[0]?.metadata).toContain('"dryRun":true');
  });

  it('writes exactly one zero-dollar summary row per run', async () => {
    await seedConnection(USER);
    await seedSpotifyFollow(USER, [{ id: 'sp1', name: 'Sleep Token' }]);

    await runSpotifyWeekly(NOW);

    const costs = await testDb
      .select()
      .from(costTracking)
      .where(eq(costTracking.service, 'spotify'));
    const summaries = costs.filter((row) =>
      (row.metadata ?? '').includes('"job":"spotify-weekly"'),
    );
    expect(summaries).toHaveLength(1);
    expect(Number(summaries[0]?.costUsd)).toBe(0);
    expect(summaries[0]?.metadata).toContain(`"isoWeek":"${ISO_WEEK}"`);
  });
});

describe('runSpotifyWeekly — holds', () => {
  const seedReadyFollower = async (userId: string): Promise<void> => {
    clerkState.emails.set(userId, `${userId}@example.com`);
    await seedDigestOptIn(userId);
    await seedSpotifyFollow(userId, [{ id: 'sp1', name: 'Sleep Token' }]);
  };

  const seedMatch = async (): Promise<void> => {
    const venue = await seedVenue({ slug: `venue-${USER}` });
    await seedEvent(venue.id, {
      artist: 'Sleep Token',
      canonicalArtist: 'sleep token',
      date: '2026-07-22',
    });
  };

  const setStage = async (stage: 'me' | 'beta'): Promise<void> => {
    // Me needs an owner; one who follows nobody, so only the names decide.
    await testDb
      .update(featureFlags)
      .set({ stage, stageOwnerUserId: stage === 'me' ? 'admin-owner' : null });
    clearFeatureFlagCache();
  };

  const summaryOfRun = async () => {
    const [row] = await testDb
      .select()
      .from(costTracking)
      .where(eq(costTracking.service, 'spotify'));
    return JSON.parse(row?.metadata ?? '{}');
  };

  const expectOptInKept = async (): Promise<void> => {
    const [prefs] = await testDb
      .select()
      .from(userNotificationPreferences)
      .where(eq(userNotificationPreferences.userId, USER));
    expect(prefs?.weeklyDigestEnabled).toBe(true);
  };

  it('sends nothing when the flag has no stored row, and keeps the opt-in', async () => {
    await testDb.delete(featureFlags);
    clearFeatureFlagCache();
    await seedReadyFollower(USER);
    await seedMatch();

    await runSpotifyWeekly(NOW);

    expect(resendState.sends).toHaveLength(0);
    expect(await getDigestLogRows(USER)).toHaveLength(0);
    expect(await summaryOfRun()).toMatchObject({
      digestHeld: 'flag-off',
      digestSent: 0,
    });
    await expectOptInKept();
  });

  it('sends nothing with the flag on but no mailing address', async () => {
    shellState.mailingAddress = null;
    await seedReadyFollower(USER);
    await seedMatch();

    await runSpotifyWeekly(NOW);

    expect(resendState.sends).toHaveLength(0);
    expect(await summaryOfRun()).toMatchObject({
      digestHeld: 'no-mailing-address',
      digestSent: 0,
    });
    await expectOptInKept();
  });

  it('prints the mailing address in the digest it sends', async () => {
    await seedReadyFollower(USER);
    await seedMatch();

    await runSpotifyWeekly(NOW);

    expect(resendState.sends).toHaveLength(1);
    expect(resendState.sends[0]?.html).toContain(
      'PO Box 123, Denver, CO 80202',
    );
    expect(await summaryOfRun()).toMatchObject({ digestHeld: null });
  });

  it('at Me, mails only the named people', async () => {
    const other = `${USER}-other`;
    await seedReadyFollower(USER);
    await seedReadyFollower(other);
    await seedMatch();
    await setStage('me');
    await testDb
      .insert(featureFlagUsers)
      .values({ flagKey: 'weekly-digest', userId: USER, addedBy: 'test' });
    clearFeatureFlagCache();

    await runSpotifyWeekly(NOW);

    expect(resendState.sends.map((send) => send.to)).toEqual([
      `${USER}@example.com`,
    ]);
  });

  it('at Beta, mails the Beta role and nobody else', async () => {
    const other = `${USER}-other`;
    await seedReadyFollower(USER);
    await seedReadyFollower(other);
    await seedMatch();
    clerkState.roles.set(USER, 'beta');
    await setStage('beta');

    await runSpotifyWeekly(NOW);

    expect(resendState.sends.map((send) => send.to)).toEqual([
      `${USER}@example.com`,
    ]);
  });
});
