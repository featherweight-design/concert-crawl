// apps/api/src/routes/users.ts
import { Hono } from 'hono';
import { getAuth } from '@hono/clerk-auth';
import { clerkAuth } from '../middleware/auth.js';
import {
  eq,
  count,
  ne,
  and,
  desc,
  exists,
  isNotNull,
  not,
  sql,
  type SQL,
} from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import { zValidator } from '@hono/zod-validator';
import { validationHook } from '../lib/validator.js';
import { isNameAllowed } from '../lib/moderate-name.js';
import {
  db,
  userProfiles,
  userCred,
  priceSubmissions,
  events,
  artists,
  subscriptions,
  venues,
} from '@concert-crawl/db';
import { createClerkClient } from '@clerk/backend';
import type {
  DisplayRole,
  RoleBadge,
  SubmissionCounts,
  UserProfileResponse,
  UserSubmissionItem,
  HandleAvailabilityResponse,
  Tier,
} from '@concert-crawl/types';
import {
  displayHeadliner,
  portraitCanonicalName,
} from '../lib/event-billing.js';
import { apiLogger } from '../lib/logger.js';
import { deleteUserData } from '../lib/user-data.js';
import { getStripeClient, isStripeConfigured } from '../lib/stripe.js';
import { isClerkNotFound } from '../lib/clerk-errors.js';
import { loadPlanContext } from '../lib/plan.js';
import {
  AVATAR_COLORS,
  fanStoredStatus,
  submissionClosedReason,
  submissionDisplayStatus,
  tallySubmissionCounts,
} from '@concert-crawl/types';
import { avatarColumns, avatarOf } from '../lib/avatar.js';
import { servableArtistPhotoUrl } from '../lib/artist-photo.js';

export const usersRouter = new Hono();

usersRouter.use('*', clerkAuth);

const secretKey = process.env['CLERK_SECRET_KEY'] ?? '';
const clerkClient = createClerkClient({ secretKey });

const RESERVED_HANDLES = new Set([
  'admin',
  'support',
  'help',
  'settings',
  'me',
  'api',
  'auth',
  'staff',
  'crew',
  'artist',
  'fan',
  'null',
  'anonymous',
  'everyone',
  'all',
  'new',
  'create',
  'edit',
  'delete',
  'error',
  'login',
  'logout',
  'signup',
  'signin',
  'index',
  'home',
  'about',
  'contact',
  'concertcrawl',
  'denver',
  'mod',
  'moderator',
  'system',
  'bot',
]);

const HANDLE_REGEX = /^[a-z0-9_]+$/;

/**
 * `fanStoredStatus`'s `unusedCheck`: the row is a Price check (a counter, with
 * `disputed_submission_id` set) and no row ever checked it in turn. Every
 * writer that archives a counter (the losing side of a resolution, the
 * orphans a resolution supersedes, a newer price check update) means the
 * fan's price wasn't used; a counter that won and was later checked and
 * replaced really was replaced, so it reads as archived. Derived from the
 * links, so rows archived before this existed read right too.
 */
// A function, not a constant: the query is built per request, so importing
// this router never touches the database layer.
const unusedCheckOf = (): SQL<boolean> => {
  const laterCheck = alias(priceSubmissions, 'later_check');
  return sql<boolean>`(${isNotNull(priceSubmissions.disputedSubmissionId)} and ${not(
    exists(
      db
        .select({ one: sql`1` })
        .from(laterCheck)
        .where(eq(laterCheck.disputedSubmissionId, priceSubmissions.id)),
    ),
  )})`;
};

// One read, one definition: every surface that shows a submitted-price count
// takes it from here (see SubmissionCounts), so none can disagree.
async function loadSubmissionCounts(userId: string): Promise<SubmissionCounts> {
  const unusedCheck = unusedCheckOf();
  const rows = await db
    .select({
      status: priceSubmissions.status,
      archivedReason: priceSubmissions.archivedReason,
      unusedCheck,
      value: count(),
    })
    .from(priceSubmissions)
    .where(eq(priceSubmissions.userId, userId))
    .groupBy(
      priceSubmissions.status,
      priceSubmissions.archivedReason,
      unusedCheck,
    );
  return tallySubmissionCounts(
    rows.map((row) => ({
      status: submissionDisplayStatus(
        fanStoredStatus(row.status, row.archivedReason, row.unusedCheck),
      ),
      count: row.value,
    })),
  );
}

function formatJoined(date: Date): string {
  return date.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
}

// GET /v1/users/me
usersRouter.get('/me', async (ctx) => {
  const auth = getAuth(ctx);
  if (!auth?.userId)
    return ctx.json({ success: false, error: 'Unauthorized' }, 401);

  const clerkUser = await clerkClient.users.getUser(auth.userId);

  const [profile] = await db
    .select()
    .from(userProfiles)
    .where(eq(userProfiles.userId, auth.userId))
    .limit(1);

  const accountCreatedAt =
    clerkUser.createdAt === undefined || clerkUser.createdAt === null
      ? null
      : new Date(clerkUser.createdAt);
  const planContext = await loadPlanContext(
    auth.userId,
    clerkUser.publicMetadata,
  );
  const { planState } = planContext;

  const submissionCounts = await loadSubmissionCounts(auth.userId);

  const [credRow] = await db
    .select({ priceCredScore: userCred.priceCredScore })
    .from(userCred)
    .where(eq(userCred.userId, auth.userId))
    .limit(1);

  const email = clerkUser.emailAddresses[0]?.emailAddress ?? '';
  const rawRole = (clerkUser.publicMetadata as { role?: unknown }).role;
  const authRole = typeof rawRole === 'string' ? rawRole : undefined;

  const displayRole: DisplayRole =
    authRole === 'admin' || authRole === 'sub_admin' ? 'staff' : 'fan';

  const roleBadge: RoleBadge | null =
    authRole === 'admin' || authRole === 'sub_admin'
      ? 'admin'
      : authRole === 'promoter'
        ? 'promoter'
        : authRole === 'beta'
          ? 'beta'
          : null;

  const response: UserProfileResponse = {
    id: auth.userId,
    email,
    handle: profile?.handle ?? null,
    city: profile?.city ?? null,
    ...avatarOf(profile),
    photoUrl: clerkUser.hasImage ? clerkUser.imageUrl : null,
    theme: profile?.theme ?? 'electric',
    planState,
    displayRole,
    roleBadge,
    joined: formatJoined(accountCreatedAt ?? new Date()),
    submissionCount: submissionCounts.total,
    submissionCounts,
    cred: credRow?.priceCredScore ?? 0,
  };

  return ctx.json({ success: true, data: response });
});

// PATCH /v1/users/me
const patchSchema = z.object({
  handle: z.string().min(3).max(20).regex(HANDLE_REGEX).nullable().optional(),
  city: z.string().max(100).nullable().optional(),
  avatarColor: z.enum(AVATAR_COLORS).nullable().optional(),
  // Null keeps the avatar solid.
  avatarSecondColor: z.enum(AVATAR_COLORS).nullable().optional(),
  theme: z
    .enum([
      'electric',
      'jade',
      'light',
      'pulse',
      'forge',
      'bluenote',
      'drip',
      'cedar',
      'gloss',
    ])
    .optional(),
});

usersRouter.patch(
  '/me',
  zValidator('json', patchSchema, validationHook),
  async (ctx) => {
    const auth = getAuth(ctx);
    if (!auth?.userId)
      return ctx.json({ success: false, error: 'Unauthorized' }, 401);

    const body = ctx.req.valid('json');

    if (body.handle !== undefined && body.handle !== null) {
      if (RESERVED_HANDLES.has(body.handle)) {
        return ctx.json(
          { success: false, error: 'Handle is reserved', code: 'reserved' },
          422,
        );
      }
      if (!isNameAllowed(body.handle)) {
        return ctx.json(
          {
            success: false,
            error: 'Pick a different handle.',
            code: 'not_allowed',
          },
          422,
        );
      }
      const [existingHandle] = await db
        .select({ id: userProfiles.id })
        .from(userProfiles)
        .where(
          and(
            eq(userProfiles.handle, body.handle),
            ne(userProfiles.userId, auth.userId),
          ),
        )
        .limit(1);
      if (existingHandle) {
        return ctx.json(
          { success: false, error: 'Handle is taken', code: 'taken' },
          409,
        );
      }
    }

    const updateValues: Partial<typeof userProfiles.$inferInsert> = {
      updatedAt: new Date(),
    };
    if (body.handle !== undefined) updateValues.handle = body.handle;
    if (body.city !== undefined) updateValues.city = body.city;
    if (body.avatarColor !== undefined)
      updateValues.avatarColor = body.avatarColor;
    if (body.theme !== undefined) updateValues.theme = body.theme;

    // Read and write in one transaction, the row locked, so two PATCHes in
    // flight (two tabs) can't each resolve the pair against the same stale
    // read and store a second colour with no first.
    const refused = await db.transaction(async (tx) => {
      const [existingProfile] = await tx
        .select({ id: userProfiles.id, ...avatarColumns() })
        .from(userProfiles)
        .where(eq(userProfiles.userId, auth.userId))
        .for('update')
        .limit(1);

      // The avatar pair, resolved against what is stored: a second colour
      // needs a first, clearing the first clears the pair, and a second that
      // matches the first is just a solid avatar, so it is stored as null.
      const firstColor =
        body.avatarColor !== undefined
          ? body.avatarColor
          : (existingProfile?.avatarColor ?? null);
      let secondColor =
        body.avatarSecondColor !== undefined
          ? body.avatarSecondColor
          : (existingProfile?.avatarSecondColor ?? null);
      if (firstColor === null && secondColor !== null) {
        if (body.avatarSecondColor !== undefined) return true;
        secondColor = null;
      }
      if (secondColor === firstColor) secondColor = null;
      if (secondColor !== (existingProfile?.avatarSecondColor ?? null))
        updateValues.avatarSecondColor = secondColor;

      if (existingProfile) {
        await tx
          .update(userProfiles)
          .set(updateValues)
          .where(eq(userProfiles.userId, auth.userId));
      } else {
        await tx.insert(userProfiles).values({
          userId: auth.userId,
          handle: body.handle ?? null,
          city: body.city ?? null,
          avatarColor: body.avatarColor ?? null,
          avatarSecondColor: secondColor,
          theme: body.theme ?? 'electric',
        });
      }
      return false;
    });

    if (refused) {
      return ctx.json(
        {
          success: false,
          error: 'A second avatar colour needs a first',
          code: 'second_without_first',
        },
        400,
      );
    }

    return ctx.json({ success: true });
  },
);

// GET /v1/users/me/submissions/count — DEPRECATED, kept for one deploy
// (expand/contract: a cached client may still call it). It used to leave stale
// rows out, a second definition of the count; it now returns the same total as
// everywhere else. Counts come from GET /v1/users/me (`submissionCounts`).
usersRouter.get('/me/submissions/count', async (ctx) => {
  const auth = getAuth(ctx);
  if (!auth?.userId)
    return ctx.json({ success: false, error: 'Unauthorized' }, 401);

  const counts = await loadSubmissionCounts(auth.userId);
  return ctx.json({ success: true, data: { count: counts.total } });
});

// GET /v1/users/me/submissions — every row, stale, archived and not used
// included (they read as `closed`, under All only).
usersRouter.get('/me/submissions', async (ctx) => {
  const auth = getAuth(ctx);
  if (!auth?.userId)
    return ctx.json({ success: false, error: 'Unauthorized' }, 401);

  type SubmissionRow = {
    id: string;
    eventId: string;
    artist: string | null;
    venue: string | null;
    venueSlug: string | null;
    date: string | null;
    priceMin: string;
    priceMax: string | null;
    tier: Tier;
    corroborationCount: number;
    submittedAt: Date;
    status: string | null;
    archivedReason: string | null;
    unusedCheck: boolean;
    imageUrl: string | null;
    artistPhotoUrl: string | null;
    genre: string[] | null;
  };

  const rows: SubmissionRow[] = await db
    .select({
      id: priceSubmissions.id,
      eventId: priceSubmissions.eventId,
      artist: displayHeadliner(),
      venue: venues.name,
      venueSlug: venues.slug,
      date: events.date,
      priceMin: priceSubmissions.priceMin,
      priceMax: priceSubmissions.priceMax,
      tier: priceSubmissions.tier,
      corroborationCount: priceSubmissions.corroborationCount,
      submittedAt: priceSubmissions.createdAt,
      status: priceSubmissions.status,
      archivedReason: priceSubmissions.archivedReason,
      unusedCheck: unusedCheckOf(),
      // The row's art: the event's artwork, then the headliner's portrait,
      // ringed in the lead genre (the boards' 44px thumbnail, B+ rule 2).
      imageUrl: events.imageUrl,
      artistPhotoUrl: servableArtistPhotoUrl(),
      genre: events.genre,
    })
    .from(priceSubmissions)
    .leftJoin(events, eq(priceSubmissions.eventId, events.id))
    .leftJoin(venues, eq(events.venueId, venues.id))
    // Headliner portrait, on the same terms as /v1/watching: `artists` is a
    // projection keyed on canonicalName with no foreign key, and the unique
    // index on that column keeps this join cardinality-preserving.
    .leftJoin(artists, eq(portraitCanonicalName(), artists.canonicalName))
    .where(eq(priceSubmissions.userId, auth.userId))
    .orderBy(desc(priceSubmissions.createdAt));

  const data: UserSubmissionItem[] = rows.map((row) => {
    // An archived row reads by what happened to it (fanStoredStatus): one an
    // admin replaced reads as before, a rejected one or an unused Price check
    // as not used.
    const stored = fanStoredStatus(
      row.status ?? 'pending',
      row.archivedReason,
      row.unusedCheck,
    );
    // A closed row says why: stale (no second fan in time), archived (a newer
    // price replaced it) or not_used (we didn't use it). The same helper
    // decides `closed` and its reason.
    const closedReason = submissionClosedReason(stored);
    return {
      id: row.id,
      eventId: row.eventId,
      artist: row.artist ?? 'Unknown',
      venue: row.venue ?? 'Unknown',
      venueSlug: row.venueSlug,
      date: row.date ?? '',
      priceMin: Math.round(parseFloat(row.priceMin) * 100),
      priceMax: row.priceMax
        ? Math.round(parseFloat(row.priceMax) * 100)
        : null,
      tier: row.tier,
      corroborationCount: row.corroborationCount,
      submittedAt: row.submittedAt.toISOString(),
      status: submissionDisplayStatus(stored),
      ...(closedReason === undefined ? {} : { closedReason }),
      imageUrl: row.imageUrl ?? null,
      artistPhotoUrl: row.artistPhotoUrl ?? null,
      genre: row.genre?.[0] ?? null,
    };
  });

  return ctx.json({ success: true, data });
});

// GET /v1/users/handle-availability
usersRouter.get('/handle-availability', async (ctx) => {
  const auth = getAuth(ctx);
  if (!auth?.userId)
    return ctx.json({ success: false, error: 'Unauthorized' }, 401);

  const handle = ctx.req.query('handle');
  if (!handle || handle.length < 3 || !HANDLE_REGEX.test(handle)) {
    return ctx.json({
      success: true,
      data: { available: false } satisfies HandleAvailabilityResponse,
    });
  }

  if (RESERVED_HANDLES.has(handle)) {
    return ctx.json({
      success: true,
      data: {
        available: false,
        reason: 'reserved',
      } satisfies HandleAvailabilityResponse,
    });
  }

  if (!isNameAllowed(handle)) {
    return ctx.json({
      success: true,
      data: {
        available: false,
        reason: 'not_allowed',
      } satisfies HandleAvailabilityResponse,
    });
  }

  const [existing] = await db
    .select({ id: userProfiles.id })
    .from(userProfiles)
    .where(eq(userProfiles.handle, handle))
    .limit(1);

  return ctx.json({
    success: true,
    data: { available: !existing } satisfies HandleAvailabilityResponse,
  });
});

// Every status Stripe can still charge on. `cancelled` and
// `incomplete_expired` are terminal; anything else may renew or retry.
const CHARGEABLE_SUBSCRIPTION_STATUSES: readonly string[] = [
  'active',
  'trialing',
  'past_due',
  'incomplete',
];

/**
 * Cancels the user's subscription in Stripe immediately, if one can still
 * charge. True when nothing is left that could bill them.
 */
const cancelLiveSubscription = async (userId: string): Promise<boolean> => {
  const rows = await db
    .select({
      stripeSubscriptionId: subscriptions.stripeSubscriptionId,
      status: subscriptions.status,
    })
    .from(subscriptions)
    .where(eq(subscriptions.userId, userId));

  const chargeable = rows.filter((row) =>
    CHARGEABLE_SUBSCRIPTION_STATUSES.includes(row.status),
  );
  if (chargeable.length === 0) return true;

  // Going free: once the Stripe key is gone there is nothing to cancel
  // through, and refusing the deletion would trap the account for ever. Log
  // the rows so any subscription still live in Stripe can be cancelled there
  // by hand.
  if (!isStripeConfigured()) {
    apiLogger.error(
      {
        userId,
        subscriptionIds: chargeable.map((row) => row.stripeSubscriptionId),
      },
      'Stripe not configured at account deletion — skipped the cancel',
    );
    return true;
  }

  for (const row of chargeable) {
    try {
      await getStripeClient().subscriptions.cancel(row.stripeSubscriptionId);
    } catch (err) {
      // A key that is set but no longer accepted (rolled or revoked while the
      // env var lingers) is the same as no key: nothing can be cancelled
      // through it, so log and carry on rather than trap the account.
      if (isStripeAuthFailure(err)) {
        apiLogger.error(
          { err, userId, subscriptionId: row.stripeSubscriptionId },
          'Stripe refused the key at account deletion — skipped the cancel',
        );
        continue;
      }
      // Nothing updates our subscriptions mirror since the webhook was
      // deleted, so a cancel that already went through (an earlier attempt,
      // or by hand in Stripe) only shows up by asking Stripe.
      if (await isEndedInStripe(row.stripeSubscriptionId)) continue;
      apiLogger.error(
        { err, userId, subscriptionId: row.stripeSubscriptionId },
        'Stripe cancel failed at account deletion',
      );
      return false;
    }
  }
  return true;
};

const StripeErrorType = z.object({ type: z.string() });

// The Stripe SDK tags errors with a `type`; these two mean the key itself was
// refused rather than anything about the subscription.
const isStripeAuthFailure = (err: unknown): boolean => {
  const parsed = StripeErrorType.safeParse(err);
  return (
    parsed.success &&
    (parsed.data.type === 'StripeAuthenticationError' ||
      parsed.data.type === 'StripePermissionError')
  );
};

const StripeSubscriptionStatus = z.object({ status: z.string() });

const isEndedInStripe = async (subscriptionId: string): Promise<boolean> => {
  try {
    const parsed = StripeSubscriptionStatus.safeParse(
      await getStripeClient().subscriptions.retrieve(subscriptionId),
    );
    if (!parsed.success) return false;
    return (
      parsed.data.status === 'canceled' ||
      parsed.data.status === 'incomplete_expired'
    );
  } catch (err) {
    apiLogger.error(
      { err, subscriptionId },
      'Stripe status lookup failed at account deletion',
    );
    return false;
  }
};

// DELETE /v1/users/me — delete account
usersRouter.delete('/me', async (ctx) => {
  const auth = getAuth(ctx);
  if (!auth?.userId)
    return ctx.json({ success: false, error: 'Unauthorized' }, 401);

  // Billing before anything else. Stripe renews on its own schedule, so a
  // subscription left running would keep charging a card whose owner has no
  // account to cancel from. If the cancel fails, nothing is deleted and the
  // user can retry; deleting first would strand a live charge with no way
  // back to it.
  const billingClosed = await cancelLiveSubscription(auth.userId);
  if (!billingClosed) {
    return ctx.json(
      {
        success: false,
        error:
          'We could not cancel your subscription, so your account was not deleted',
      },
      502,
    );
  }

  // Application data first, in one transaction, across every table the
  // user-data registry classifies. If this throws, the Clerk account still
  // exists and the user can retry: the previous version deleted the Clerk user
  // even when the cleanup had only partly run, which stranded rows behind an
  // identity nobody could sign in as.
  await deleteUserData(auth.userId);

  try {
    await clerkClient.users.deleteUser(auth.userId);
  } catch (err) {
    // A 404 means the identity is already gone, which is the outcome we were
    // asking for. Anything else leaves a sign-in the user still has.
    if (isClerkNotFound(err)) {
      apiLogger.warn(
        { userId: auth.userId },
        'Clerk user was already gone at account deletion',
      );
    } else {
      apiLogger.error(
        { err, userId: auth.userId },
        'Clerk user delete failed after application data was removed',
      );
      // Saying the account is deleted while they can still sign in is a lie
      // they cannot check. Retrying is safe: `deleteUserData` matches on the
      // user id, so a second run finds nothing left to remove.
      return ctx.json(
        { success: false, error: 'Account deletion did not complete' },
        500,
      );
    }
  }

  return ctx.json({ success: true });
});
