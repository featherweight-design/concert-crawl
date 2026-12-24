import { describe, it, expect, beforeEach, vi } from 'vitest';

interface AuthState {
  current: {
    userId: string;
    sessionClaims: { metadata?: { role?: string } };
  } | null;
}

interface ClerkState {
  role: string;
  plan: string | undefined;
  createdAt: number;
  // The HTTP status `deleteUser` should reject with, or null to succeed.
  deleteUserFailsWith: number | null;
}

const { stripeState } = vi.hoisted(() => ({
  stripeState: {
    cancelled: [] as string[],
    cancelFails: false,
    cancelAuthFails: false,
    configured: true,
    // What `subscriptions.retrieve` reports after a refused cancel.
    statusInStripe: 'active',
  },
}));

// Account deletion cancels billing through the shared client.
vi.mock('../lib/stripe.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/stripe.js')>()),
  isStripeConfigured: () => stripeState.configured,
  getStripeClient: () => ({
    subscriptions: {
      cancel: (subscriptionId: string) => {
        if (stripeState.cancelAuthFails) {
          return Promise.reject(
            Object.assign(new Error('Invalid API Key provided'), {
              type: 'StripeAuthenticationError',
            }),
          );
        }
        if (stripeState.cancelFails) {
          return Promise.reject(new Error('stripe unavailable'));
        }
        stripeState.cancelled.push(subscriptionId);
        return Promise.resolve({});
      },
      retrieve: () => Promise.resolve({ status: stripeState.statusInStripe }),
    },
  }),
}));

const { authState, clerkState } = vi.hoisted(() => {
  const authState: AuthState = { current: null };
  const clerkState: ClerkState = {
    role: 'user',
    plan: undefined,
    createdAt: new Date('2026-04-01').getTime(),
    deleteUserFailsWith: null,
  };
  return { authState, clerkState };
});

vi.mock('@hono/clerk-auth', () => ({
  clerkMiddleware: () => async (_ctx: unknown, next: () => Promise<void>) =>
    next(),
  getAuth: () => authState.current,
}));

// Mock Clerk client — getUser and deleteUser
vi.mock('@clerk/backend', () => ({
  createClerkClient: () => ({
    users: {
      getUser: vi.fn().mockImplementation(() =>
        Promise.resolve({
          emailAddresses: [{ emailAddress: 'test@example.com' }],
          publicMetadata: { role: clerkState.role, plan: clerkState.plan },
          createdAt: clerkState.createdAt,
        }),
      ),
      deleteUser: vi.fn().mockImplementation(() => {
        if (clerkState.deleteUserFailsWith === null) return Promise.resolve({});
        return Promise.reject(
          Object.assign(new Error('clerk delete failed'), {
            status: clerkState.deleteUserFailsWith,
          }),
        );
      }),
    },
  }),
}));

import { eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  giftedComps,
  subscriptions,
  userBilling,
  userProfiles,
} from '@concert-crawl/db';
import {
  REPLACED_BY_ADMIN_REASON,
  encodeRejection,
  tallySubmissionCounts,
} from '@concert-crawl/types';
import type {
  SubmissionCounts,
  SubmissionDisplayStatus,
} from '@concert-crawl/types';
import { createApp } from '../app.js';
import {
  clearTables,
  seedVenue,
  seedArtist,
  seedEvent,
  seedPriceSubmission,
  seedUserProfile,
} from '../test/helpers/seed.js';
import { testDb } from '../test/helpers/db.js';

const app = createApp();

async function clearBillingTables(): Promise<void> {
  await testDb.execute(sql`TRUNCATE subscriptions, gifted_comps, user_billing`);
}

async function seedSubscription(
  userId: string,
  overrides: Partial<typeof subscriptions.$inferInsert> = {},
): Promise<void> {
  await testDb.insert(subscriptions).values({
    userId,
    stripeCustomerId: `cus_${userId}`,
    stripeSubscriptionId: `sub_${userId}`,
    tier: 'premium',
    status: 'active',
    currentPeriodEnd: new Date(Date.now() + 30 * 86400000),
    ...overrides,
  });
}

const planStateBodySchema = z.object({
  success: z.boolean(),
  data: z.object({
    planState: z.object({
      plan: z.string(),
      onTrial: z.boolean(),
      trialEndsAt: z.string().nullable(),
      status: z.string().nullable(),
      cancelAtPeriodEnd: z.boolean(),
      currentPeriodEnd: z.string().nullable(),
      roleComped: z.boolean(),
    }),
    roleBadge: z.string().nullable(),
  }),
});

async function fetchMe(): Promise<z.infer<typeof planStateBodySchema>> {
  const res = await app.request('/v1/users/me', {
    headers: { Authorization: 'Bearer test' },
  });
  expect(res.status).toBe(200);
  return planStateBodySchema.parse(await res.json());
}

function setAuth(userId = 'user_test123'): void {
  authState.current = {
    userId,
    sessionClaims: { metadata: { role: 'user' } },
  };
}

function clearAuth(): void {
  authState.current = null;
}

describe('GET /v1/users/me', () => {
  beforeEach(async () => {
    clearAuth();
    clerkState.role = 'user';
    clerkState.plan = undefined;
    await clearTables();
    await clearBillingTables();
  });

  it('returns 401 without auth', async () => {
    const res = await app.request('/v1/users/me');
    expect(res.status).toBe(401);
  });

  it('returns profile with defaults when no profile row exists', async () => {
    setAuth();
    const res = await app.request('/v1/users/me', {
      headers: { Authorization: 'Bearer test' },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      success: boolean;
      data: { handle: null; theme: string };
    };
    expect(body.success).toBe(true);
    expect(body.data.handle).toBeNull();
    expect(body.data.theme).toBe('electric');
  });

  it('derives free with no billing rows (no more implicit founder)', async () => {
    setAuth();
    const body = await fetchMe();
    expect(body.data.planState).toEqual({
      plan: 'free',
      onTrial: false,
      trialEndsAt: null,
      status: null,
      cancelAtPeriodEnd: false,
      currentPeriodEnd: null,
      roleComped: false,
    });
  });

  it('derives gifted from a live gifted_comps row, before any subscription', async () => {
    setAuth();
    clerkState.plan = 'premium_gifted';
    await testDb.insert(giftedComps).values({
      userId: 'user_test123',
      grantedBy: 'user_admin',
    });
    await seedSubscription('user_test123', { tier: 'supporter' });
    const body = await fetchMe();
    expect(body.data.planState.plan).toBe('gifted');
  });

  it('treats a revoked gift as absent', async () => {
    setAuth();
    await testDb.insert(giftedComps).values({
      userId: 'user_test123',
      grantedBy: 'user_admin',
      revokedAt: new Date(),
    });
    const body = await fetchMe();
    expect(body.data.planState.plan).toBe('free');
  });

  it('derives premium from an active premium subscription', async () => {
    setAuth();
    await seedSubscription('user_test123');
    const body = await fetchMe();
    expect(body.data.planState.plan).toBe('premium');
    expect(body.data.planState.status).toBe('active');
    expect(body.data.planState.onTrial).toBe(false);
  });

  it('keeps the founder plan while past_due (dunning window)', async () => {
    setAuth();
    await seedSubscription('user_test123', {
      tier: 'founder',
      status: 'past_due',
    });
    const body = await fetchMe();
    expect(body.data.planState.plan).toBe('founder');
    expect(body.data.planState.status).toBe('past_due');
  });

  it('falls through to free on a cancelled subscription', async () => {
    setAuth();
    await seedSubscription('user_test123', { status: 'cancelled' });
    const body = await fetchMe();
    expect(body.data.planState.plan).toBe('free');
    expect(body.data.planState.status).toBe('cancelled');
  });

  it('derives premium with onTrial from a live user_billing trial', async () => {
    setAuth();
    await testDb.insert(userBilling).values({
      userId: 'user_test123',
      trialEndsAt: new Date(Date.now() + 7 * 86400000),
    });
    const body = await fetchMe();
    expect(body.data.planState.plan).toBe('premium');
    expect(body.data.planState.onTrial).toBe(true);
    expect(body.data.planState.trialEndsAt).not.toBeNull();
  });

  it('derives free from an expired trial', async () => {
    setAuth();
    await testDb.insert(userBilling).values({
      userId: 'user_test123',
      trialEndsAt: new Date(Date.now() - 86400000),
    });
    const body = await fetchMe();
    expect(body.data.planState.plan).toBe('free');
    expect(body.data.planState.onTrial).toBe(false);
  });

  it('reports cancel-grace via cancelAtPeriodEnd with active status', async () => {
    setAuth();
    await seedSubscription('user_test123', { cancelAtPeriodEnd: true });
    const body = await fetchMe();
    expect(body.data.planState.plan).toBe('premium');
    expect(body.data.planState.cancelAtPeriodEnd).toBe(true);
    expect(body.data.planState.status).toBe('active');
  });

  it('returns saved handle when profile exists', async () => {
    setAuth();
    await seedUserProfile('user_test123', { handle: 'testuser' });
    const res = await app.request('/v1/users/me', {
      headers: { Authorization: 'Bearer test' },
    });
    const body = (await res.json()) as {
      success: boolean;
      data: { handle: string };
    };
    expect(body.data.handle).toBe('testuser');
  });

  it('beta role sets roleComped (not the founder plan) and beta roleBadge', async () => {
    clerkState.role = 'beta';
    setAuth();
    const body = await fetchMe();
    expect(body.data.planState.roleComped).toBe(true);
    expect(body.data.planState.plan).toBe('free');
    expect(body.data.roleBadge).toBe('beta');
  });

  it('promoter role sets roleComped and promoter roleBadge', async () => {
    clerkState.role = 'promoter';
    setAuth();
    const body = await fetchMe();
    expect(body.data.planState.roleComped).toBe(true);
    expect(body.data.planState.plan).toBe('free');
    expect(body.data.roleBadge).toBe('promoter');
  });

  it('admin role sets roleComped and admin roleBadge', async () => {
    clerkState.role = 'admin';
    setAuth();
    const body = await fetchMe();
    expect(body.data.planState.roleComped).toBe(true);
    expect(body.data.planState.plan).toBe('free');
    expect(body.data.roleBadge).toBe('admin');
  });

  it('sub_admin role sets roleComped and admin roleBadge', async () => {
    clerkState.role = 'sub_admin';
    setAuth();
    const body = await fetchMe();
    expect(body.data.planState.roleComped).toBe(true);
    expect(body.data.planState.plan).toBe('free');
    expect(body.data.roleBadge).toBe('admin');
  });

  it('role-holder with a live subscription keeps roleComped and the paid tier', async () => {
    clerkState.role = 'beta';
    setAuth();
    await seedSubscription('user_test123', { tier: 'founder' });
    const body = await fetchMe();
    expect(body.data.planState.roleComped).toBe(true);
    expect(body.data.planState.plan).toBe('founder');
  });

  it('user role produces null roleBadge', async () => {
    clerkState.role = 'user';
    setAuth();
    const res = await app.request('/v1/users/me', {
      headers: { Authorization: 'Bearer test' },
    });
    const body = (await res.json()) as {
      success: boolean;
      data: { roleBadge: string | null };
    };
    expect(body.success).toBe(true);
    expect(body.data.roleBadge).toBeNull();
  });
});

describe('GET /v1/users/me — no card-less trial', () => {
  // Going free: an account that signs up after the founder window opened used
  // to get a 14-day trial seeded on first touch. Nothing seeds one now.
  const DAY_MS = 86400000;

  beforeEach(async () => {
    clearAuth();
    clerkState.role = 'user';
    clerkState.plan = undefined;
    clerkState.createdAt = Date.now() - 2 * DAY_MS;
    await clearTables();
    await clearBillingTables();
  });

  it('never starts a trial clock, even for an account newer than the window', async () => {
    setAuth();
    const body = await fetchMe();
    expect(body.data.planState.onTrial).toBe(false);
    expect(body.data.planState.trialEndsAt).toBeNull();
    const [row] = await testDb
      .select({ trialEndsAt: userBilling.trialEndsAt })
      .from(userBilling)
      .where(eq(userBilling.userId, 'user_test123'))
      .limit(1);
    expect(row?.trialEndsAt ?? null).toBeNull();
  });
});

describe('PATCH /v1/users/me', () => {
  beforeEach(async () => {
    clearAuth();
    await clearTables();
  });

  it('returns 401 without auth', async () => {
    const res = await app.request('/v1/users/me', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ handle: 'myhandle' }),
    });
    expect(res.status).toBe(401);
  });

  it('creates a profile with handle', async () => {
    setAuth();
    const res = await app.request('/v1/users/me', {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer test',
      },
      body: JSON.stringify({ handle: 'myhandle' }),
    });
    expect(res.status).toBe(200);
  });

  it('rejects reserved handles with 422', async () => {
    setAuth();
    const res = await app.request('/v1/users/me', {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer test',
      },
      body: JSON.stringify({ handle: 'admin' }),
    });
    expect(res.status).toBe(422);
  });

  it('rejects a handle with a slur or hard swearing with 422', async () => {
    setAuth();
    const res = await app.request('/v1/users/me', {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer test',
      },
      body: JSON.stringify({ handle: 'xx_fuck_xx' }),
    });
    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({ code: 'not_allowed' });
  });

  it('rejects taken handles with 409', async () => {
    await seedUserProfile('user_other', { handle: 'taken' });
    setAuth('user_test123');
    const res = await app.request('/v1/users/me', {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer test',
      },
      body: JSON.stringify({ handle: 'taken' }),
    });
    expect(res.status).toBe(409);
  });

  // B+ B15: the avatar pair. A null second colour means a solid avatar.
  it('stores, returns and clears the avatar second colour', async () => {
    setAuth();
    const patch = (body: Record<string, unknown>) =>
      app.request('/v1/users/me', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer test',
        },
        body: JSON.stringify(body),
      });
    const readMe = async () => {
      const res = await app.request('/v1/users/me', {
        headers: { Authorization: 'Bearer test' },
      });
      return z
        .object({
          data: z.object({
            avatarColor: z.string().nullable(),
            avatarSecondColor: z.string().nullable(),
          }),
        })
        .parse(await res.json()).data;
    };

    expect(
      (await patch({ avatarColor: 'signal', avatarSecondColor: 'success' }))
        .status,
    ).toBe(200);
    expect(await readMe()).toEqual({
      avatarColor: 'signal',
      avatarSecondColor: 'success',
    });

    // Changing the first colour alone leaves the pair's second as it was.
    expect((await patch({ avatarColor: 'accent' })).status).toBe(200);
    expect((await readMe()).avatarSecondColor).toBe('success');

    expect((await patch({ avatarSecondColor: null })).status).toBe(200);
    expect(await readMe()).toEqual({
      avatarColor: 'accent',
      avatarSecondColor: null,
    });

    expect((await patch({ avatarSecondColor: 'chartreuse' })).status).toBe(400);
  });

  it('keeps the avatar pair coherent', async () => {
    setAuth();
    const patch = (body: Record<string, unknown>) =>
      app.request('/v1/users/me', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer test',
        },
        body: JSON.stringify(body),
      });
    const stored = async () => {
      const [row] = await testDb
        .select({
          avatarColor: userProfiles.avatarColor,
          avatarSecondColor: userProfiles.avatarSecondColor,
        })
        .from(userProfiles)
        .where(eq(userProfiles.userId, 'user_test123'));
      return row;
    };

    // A second colour with no first is refused.
    expect((await patch({ avatarSecondColor: 'success' })).status).toBe(400);

    // The same colour twice is a solid avatar.
    expect(
      (await patch({ avatarColor: 'signal', avatarSecondColor: 'signal' }))
        .status,
    ).toBe(200);
    expect(await stored()).toEqual({
      avatarColor: 'signal',
      avatarSecondColor: null,
    });

    // Changing the first to match a stored second collapses to solid too.
    await patch({ avatarSecondColor: 'success' });
    expect((await patch({ avatarColor: 'success' })).status).toBe(200);
    expect(await stored()).toEqual({
      avatarColor: 'success',
      avatarSecondColor: null,
    });

    // Clearing the first colour clears the pair.
    await patch({ avatarColor: 'signal', avatarSecondColor: 'success' });
    expect((await patch({ avatarColor: null })).status).toBe(200);
    expect(await stored()).toEqual({
      avatarColor: null,
      avatarSecondColor: null,
    });
  });
});

describe('GET /v1/users/me/submissions', () => {
  it('returns user submissions with display status', async () => {
    setAuth();
    await clearTables();
    const venue = await seedVenue();
    const event = await seedEvent(venue.id);
    await seedPriceSubmission(event.id, 'user_test123', {
      status: 'corroborated',
      priceMin: '40',
    });

    const res = await app.request('/v1/users/me/submissions', {
      headers: { Authorization: 'Bearer test' },
    });
    const body = (await res.json()) as {
      success: boolean;
      data: Array<{ status: string; priceMin: number }>;
    };
    expect(body.success).toBe(true);
    expect(body.data[0]?.status).toBe('confirmed');
    expect(body.data[0]?.priceMin).toBe(4000);
  });

  it('returns the venue slug for the venue tile', async () => {
    setAuth();
    await clearTables();
    const venue = await seedVenue();
    const event = await seedEvent(venue.id);
    await seedPriceSubmission(event.id, 'user_test123', { priceMin: '25' });

    const res = await app.request('/v1/users/me/submissions', {
      headers: { Authorization: 'Bearer test' },
    });
    const body = (await res.json()) as {
      data: Array<{ venueSlug: string | null }>;
    };
    expect(body.data[0]?.venueSlug).toBe(venue.slug);
  });

  it("returns the row's art: artwork, headliner portrait, lead genre", async () => {
    setAuth();
    await clearTables();
    const venue = await seedVenue();
    await seedArtist({
      name: 'Son Little',
      photoUrl: 'https://img.example/son-little.jpg',
    });
    // A tour-shaped billing: the portrait comes from the one headliner, not
    // the billed name.
    const event = await seedEvent(venue.id, {
      artist: 'Son Little: CityFolk Tour',
      headliners: ['Son Little'],
      canonicalHeadliners: ['son little'],
      imageUrl: 'https://img.example/poster.jpg',
      genre: ['soul', 'indie'],
    });
    const bare = await seedEvent(venue.id, { artist: 'No Art Band' });
    await seedPriceSubmission(event.id, 'user_test123', { priceMin: '30' });
    await seedPriceSubmission(bare.id, 'user_test123', { priceMin: '20' });

    const res = await app.request('/v1/users/me/submissions', {
      headers: { Authorization: 'Bearer test' },
    });
    const body = (await res.json()) as {
      data: Array<{
        eventId: string;
        imageUrl: string | null;
        artistPhotoUrl: string | null;
        genre: string | null;
      }>;
    };
    // One row per submission: the artists join must not fan out.
    expect(body.data).toHaveLength(2);
    const art = body.data.find((row) => row.eventId === event.id);
    expect(art).toMatchObject({
      imageUrl: 'https://img.example/poster.jpg',
      artistPhotoUrl: 'https://img.example/son-little.jpg',
      genre: 'soul',
    });
    const none = body.data.find((row) => row.eventId === bare.id);
    expect(none).toMatchObject({
      imageUrl: null,
      artistPhotoUrl: null,
      genre: null,
    });
  });

  it('returns tier, corroborationCount, and submittedAt fields', async () => {
    setAuth();
    await clearTables();
    const venue = await seedVenue();
    const event = await seedEvent(venue.id);
    await seedPriceSubmission(event.id, 'user_test123', { priceMin: '25' });

    const res = await app.request('/v1/users/me/submissions', {
      headers: { Authorization: 'Bearer test' },
    });
    const body = (await res.json()) as {
      success: boolean;
      data: Array<{
        tier: string;
        corroborationCount: number;
        submittedAt: string;
      }>;
    };
    expect(body.success).toBe(true);
    expect(body.data[0]?.tier).toBe('GA');
    // Submitter counts as observation #1 (1/2 corroboration model) — seed
    // helper inserts with corroborationCount=1.
    expect(body.data[0]?.corroborationCount).toBe(1);
    expect(typeof body.data[0]?.submittedAt).toBe('string');
    expect(new Date(body.data[0]?.submittedAt ?? '').getTime()).not.toBeNaN();
  });

  it('returns submissions newest-first', async () => {
    setAuth();
    await clearTables();
    const venue = await seedVenue();
    const event = await seedEvent(venue.id);
    await seedPriceSubmission(event.id, 'user_test123', { priceMin: '10' });
    await seedPriceSubmission(event.id, 'user_test123', { priceMin: '20' });

    const res = await app.request('/v1/users/me/submissions', {
      headers: { Authorization: 'Bearer test' },
    });
    const body = (await res.json()) as {
      success: boolean;
      data: Array<{ submittedAt: string }>;
    };
    expect(body.success).toBe(true);
    expect(body.data.length).toBe(2);
    const first = new Date(body.data[0]?.submittedAt ?? '').getTime();
    const second = new Date(body.data[1]?.submittedAt ?? '').getTime();
    expect(first).toBeGreaterThanOrEqual(second);
  });
});

// Regression: the menu said 7 live, the delete sheet 7, the Settings card and
// the Submitted prices page 5. One definition now: /me carries the breakdown,
// and the list returns every row (stale and archived as `closed`).
describe('submitted-price counts agree across /me and /me/submissions', () => {
  it('counts every row once, with live meaning corroborated only', async () => {
    setAuth();
    await clearTables();
    const venue = await seedVenue();
    const event = await seedEvent(venue.id);
    for (const status of [
      'corroborated',
      'pending',
      'pending',
      'disputed',
      'stale',
      'archived',
      'pending',
    ] as const) {
      await seedPriceSubmission(event.id, 'user_test123', { status });
    }

    const meRes = await app.request('/v1/users/me', {
      headers: { Authorization: 'Bearer test' },
    });
    const me = (await meRes.json()) as {
      data: {
        submissionCount: number;
        submissionCounts: SubmissionCounts;
      };
    };
    const listRes = await app.request('/v1/users/me/submissions', {
      headers: { Authorization: 'Bearer test' },
    });
    const list = (await listRes.json()) as {
      data: Array<{
        status: SubmissionDisplayStatus;
        closedReason?: string;
      }>;
    };
    const deprecatedRes = await app.request('/v1/users/me/submissions/count', {
      headers: { Authorization: 'Bearer test' },
    });
    const deprecated = (await deprecatedRes.json()) as {
      data: { count: number };
    };

    expect(me.data.submissionCounts).toEqual({
      total: 7,
      live: 1,
      pending: 3,
      priceChecks: 1,
      closed: 2,
    });
    expect(me.data.submissionCount).toBe(7);
    // The page lists the same seven rows: tallying the list gives the same
    // breakdown (so a stale row is `closed`, an archived row is `closed`).
    expect(tallySubmissionCounts(list.data)).toEqual(me.data.submissionCounts);
    // The deprecated count route agrees too, rather than being a second answer.
    expect(deprecated.data.count).toBe(7);
    // A closed row says why (stale or archived); no other row carries a reason.
    expect(
      list.data
        .filter((row) => row.closedReason !== undefined)
        .map((row) => row.closedReason)
        .sort(),
    ).toEqual(['archived', 'stale']);
    expect(
      list.data.every(
        (row) => (row.status === 'closed') === (row.closedReason !== undefined),
      ),
    ).toBe(true);
  });

  it('tells a fan the truth about each kind of archived price', async () => {
    setAuth();
    await clearTables();
    const venue = await seedVenue();
    const event = await seedEvent(venue.id);
    const seed = (archivedReason: string | null, priceMin: string) =>
      seedPriceSubmission(event.id, 'user_test123', {
        status: 'archived',
        archivedReason,
        priceMin,
      });
    await seed(encodeRejection('wrong-show', 'admin-only note'), '10');
    await seed(REPLACED_BY_ADMIN_REASON, '20');
    await seed(null, '30');
    // A Price check the fan filed against another fan's price.
    const parent = await seedPriceSubmission(event.id, 'user_other', {
      status: 'corroborated',
    });
    // It lost (the listed price stood): never used.
    await seedPriceSubmission(event.id, 'user_test123', {
      status: 'archived',
      archivedReason: 'Listed price stood',
      disputedSubmissionId: parent.id,
      priceMin: '40',
    });
    // It won, was itself checked later, and that check replaced it.
    const won = await seedPriceSubmission(event.id, 'user_test123', {
      status: 'archived',
      archivedReason: 'Superseded by contest resolution',
      disputedSubmissionId: parent.id,
      priceMin: '50',
    });
    await seedPriceSubmission(event.id, 'user_other', {
      status: 'corroborated',
      disputedSubmissionId: won.id,
    });
    // An orphan update the resolution settled: nothing checked it in turn.
    await seedPriceSubmission(event.id, 'user_test123', {
      status: 'archived',
      archivedReason: `Superseded by contest resolution ${parent.id}`,
      disputedSubmissionId: parent.id,
      priceMin: '60',
    });

    const res = await app.request('/v1/users/me/submissions', {
      headers: { Authorization: 'Bearer test' },
    });
    const body = (await res.json()) as {
      data: Array<{
        priceMin: string;
        status: SubmissionDisplayStatus;
        closedReason?: string;
      }>;
    };
    // The list sends prices in cents.
    const byPrice = new Map(
      body.data.map((row) => [Number(row.priceMin) / 100, row] as const),
    );
    // Rejected: closed, with its own reason, and nothing of the admin's note.
    expect(byPrice.get(10)).toMatchObject({
      status: 'closed',
      closedReason: 'not_used',
    });
    expect(JSON.stringify(body)).not.toContain('admin-only note');
    // Replaced by an admin's Edit price: still reads as confirmed.
    expect(byPrice.get(20)?.status).toBe('confirmed');
    expect(byPrice.get(20)?.closedReason).toBeUndefined();
    // Any other archive: a newer price replaced it.
    expect(byPrice.get(30)).toMatchObject({
      status: 'closed',
      closedReason: 'archived',
    });
    // A lost Price check: not used, never "replaced".
    expect(byPrice.get(40)).toMatchObject({
      status: 'closed',
      closedReason: 'not_used',
    });
    // A check that won and was later checked in turn really was replaced.
    expect(byPrice.get(50)).toMatchObject({
      status: 'closed',
      closedReason: 'archived',
    });
    // An orphan update the resolution settled: not used.
    expect(byPrice.get(60)).toMatchObject({
      status: 'closed',
      closedReason: 'not_used',
    });
    expect(body.data).toHaveLength(6);

    // The counts on /me read the same rows the same way.
    const meRes = await app.request('/v1/users/me', {
      headers: { Authorization: 'Bearer test' },
    });
    const me = (await meRes.json()) as {
      data: { submissionCounts: SubmissionCounts };
    };
    expect(me.data.submissionCounts).toEqual({
      total: 6,
      live: 1,
      pending: 0,
      priceChecks: 0,
      closed: 5,
    });
  });
});

describe('GET /v1/users/handle-availability', () => {
  beforeEach(async () => {
    setAuth();
    await clearTables();
  });

  it('returns available: true for free handle', async () => {
    const res = await app.request(
      '/v1/users/handle-availability?handle=freehandle',
      {
        headers: { Authorization: 'Bearer test' },
      },
    );
    const body = (await res.json()) as {
      success: boolean;
      data: { available: boolean };
    };
    expect(body.data.available).toBe(true);
  });

  it('returns available: false for reserved word', async () => {
    const res = await app.request(
      '/v1/users/handle-availability?handle=admin',
      {
        headers: { Authorization: 'Bearer test' },
      },
    );
    const body = (await res.json()) as {
      success: boolean;
      data: { available: boolean; reason: string };
    };
    expect(body.data.available).toBe(false);
    expect(body.data.reason).toBe('reserved');
  });

  it('returns not_allowed for a handle we would refuse', async () => {
    const res = await app.request(
      '/v1/users/handle-availability?handle=xx_fuck_xx',
      { headers: { Authorization: 'Bearer test' } },
    );
    expect(await res.json()).toMatchObject({
      data: { available: false, reason: 'not_allowed' },
    });
  });

  it('returns available: false for taken handle', async () => {
    await seedUserProfile('user_other2', { handle: 'takenone' });
    const res = await app.request(
      '/v1/users/handle-availability?handle=takenone',
      {
        headers: { Authorization: 'Bearer test' },
      },
    );
    const body = (await res.json()) as {
      success: boolean;
      data: { available: boolean };
    };
    expect(body.data.available).toBe(false);
  });
});

describe('DELETE /v1/users/me', () => {
  it('anonymizes submissions and deletes profile', async () => {
    setAuth();
    await clearTables();
    await seedUserProfile('user_test123');
    const venue = await seedVenue();
    const event = await seedEvent(venue.id);
    await seedPriceSubmission(event.id, 'user_test123');

    const res = await app.request('/v1/users/me', {
      method: 'DELETE',
      headers: { Authorization: 'Bearer test' },
    });
    expect(res.status).toBe(200);
  });

  // A 200 here would tell the user their account is gone while they can still
  // sign in, and the client would sign them out with no way back to retry.
  it('reports failure when the Clerk account outlives the data', async () => {
    setAuth();
    await clearTables();
    await seedUserProfile('user_test123');
    clerkState.deleteUserFailsWith = 503;

    try {
      const res = await app.request('/v1/users/me', {
        method: 'DELETE',
        headers: { Authorization: 'Bearer test' },
      });
      expect(res.status).toBe(500);
      const body = z.object({ success: z.boolean() }).parse(await res.json());
      expect(body.success).toBe(false);
    } finally {
      clerkState.deleteUserFailsWith = null;
    }
  });

  // Stripe renews on its own: an account deleted with a live subscription
  // would keep charging a card nobody can cancel from.
  it('cancels a live subscription in Stripe before deleting', async () => {
    setAuth();
    await clearTables();
    await seedUserProfile('user_test123');
    await seedSubscription('user_test123');
    stripeState.cancelled = [];

    const res = await app.request('/v1/users/me', {
      method: 'DELETE',
      headers: { Authorization: 'Bearer test' },
    });
    expect(res.status).toBe(200);
    expect(stripeState.cancelled).toEqual(['sub_user_test123']);
  });

  // Going free removes STRIPE_SECRET_KEY. A live-looking subscription row
  // must not trap the account: skip the cancel, log it, delete anyway.
  it('deletes without calling Stripe when Stripe is not configured', async () => {
    setAuth();
    await clearTables();
    await seedUserProfile('user_test123');
    await seedSubscription('user_test123');
    stripeState.cancelled = [];
    stripeState.configured = false;
    try {
      const res = await app.request('/v1/users/me', {
        method: 'DELETE',
        headers: { Authorization: 'Bearer test' },
      });
      expect(res.status).toBe(200);
      expect(stripeState.cancelled).toEqual([]);
    } finally {
      stripeState.configured = true;
    }
  });

  // A key still set but rolled in Stripe must not trap the account either.
  it('deletes when Stripe refuses the key, without a 502', async () => {
    setAuth();
    await clearTables();
    await seedUserProfile('user_test123');
    await seedSubscription('user_test123');
    stripeState.cancelAuthFails = true;
    try {
      const res = await app.request('/v1/users/me', {
        method: 'DELETE',
        headers: { Authorization: 'Bearer test' },
      });
      expect(res.status).toBe(200);
    } finally {
      stripeState.cancelAuthFails = false;
    }
  });

  it('does not call Stripe for a subscription that already ended', async () => {
    setAuth();
    await clearTables();
    await seedUserProfile('user_test123');
    await seedSubscription('user_test123', { status: 'cancelled' });
    stripeState.cancelled = [];

    const res = await app.request('/v1/users/me', {
      method: 'DELETE',
      headers: { Authorization: 'Bearer test' },
    });
    expect(res.status).toBe(200);
    expect(stripeState.cancelled).toEqual([]);
  });

  it('deletes nothing when Stripe will not cancel', async () => {
    setAuth();
    await clearTables();
    await seedUserProfile('user_test123');
    await seedSubscription('user_test123');
    stripeState.cancelFails = true;

    try {
      const res = await app.request('/v1/users/me', {
        method: 'DELETE',
        headers: { Authorization: 'Bearer test' },
      });
      expect(res.status).toBe(502);
      const profiles = await testDb
        .select()
        .from(userProfiles)
        .where(eq(userProfiles.userId, 'user_test123'));
      expect(profiles).toHaveLength(1);
    } finally {
      stripeState.cancelFails = false;
    }
  });

  // A first attempt can cancel in Stripe and then fail at Clerk. Our mirror
  // still says active until the webhook lands, so the retry's cancel is
  // refused; Stripe's own state has to decide, or the user is stuck.
  it('deletes on retry when Stripe already ended the subscription', async () => {
    setAuth();
    await clearTables();
    await seedUserProfile('user_test123');
    await seedSubscription('user_test123');
    stripeState.cancelFails = true;
    stripeState.statusInStripe = 'canceled';

    try {
      const res = await app.request('/v1/users/me', {
        method: 'DELETE',
        headers: { Authorization: 'Bearer test' },
      });
      expect(res.status).toBe(200);
      const profiles = await testDb
        .select()
        .from(userProfiles)
        .where(eq(userProfiles.userId, 'user_test123'));
      expect(profiles).toHaveLength(0);
    } finally {
      stripeState.cancelFails = false;
      stripeState.statusInStripe = 'active';
    }
  });

  // Clerk 404s when the identity is already gone, which is the outcome the
  // request asked for. Reporting that as a failure would send the user back to
  // retry a deletion that has nothing left to do.
  it('succeeds when Clerk says the account is already gone', async () => {
    setAuth();
    await clearTables();
    await seedUserProfile('user_test123');
    clerkState.deleteUserFailsWith = 404;

    try {
      const res = await app.request('/v1/users/me', {
        method: 'DELETE',
        headers: { Authorization: 'Bearer test' },
      });
      expect(res.status).toBe(200);
    } finally {
      clerkState.deleteUserFailsWith = null;
    }
  });
});
