// apps/api/src/routes/me-onboarded.ts
// POST /v1/me/onboarded: the signed-in person finished or skipped the tour.
//
// It stamps Clerk publicMetadata.onboardedAt, which the session token carries
// as `metadata.onboardedAt`, so the web proxy can stop sending a new account
// to /onboarding without a request of its own. A repeat call returns the stamp
// already there. Two first calls racing (two tabs) may both write; the later
// time wins, which is harmless since only the stamp's presence is read.
import { Hono } from 'hono';
import { getAuth } from '@hono/clerk-auth';
import { clerkAuth } from '../middleware/auth.js';
import { createClerkClient } from '@clerk/backend';
import { zValidator } from '@hono/zod-validator';
import { z } from 'zod';
import { validationHook } from '../lib/validator.js';
import { apiLogger } from '../lib/logger.js';
import { checkRateLimit } from '../lib/rate-limit.js';

// No fields: the server decides the time. `.strict()` rejects anything sent.
const onboardedBodySchema = z.object({}).strict();

// A real person calls this once, or a few times from several tabs; each call
// costs a Clerk read and maybe a write, and Clerk's Backend API is rate limited
// per instance, so a loop here must not spend it.
const RATE_LIMIT = { limit: 10, windowMs: 10 * 60 * 1000 } as const;

const storedStampSchema = z.iso.datetime();

// The session token carries the stamp once it has refreshed after the write.
const claimedStampSchema = z.object({
  metadata: z.object({ onboardedAt: storedStampSchema }),
});

export const meOnboardedRouter = new Hono();

meOnboardedRouter.use('*', clerkAuth);

meOnboardedRouter.post(
  '/onboarded',
  zValidator('json', onboardedBodySchema, validationHook),
  async (ctx) => {
    const auth = getAuth(ctx);
    const userId = auth?.userId ?? null;
    if (!userId) {
      return ctx.json({ success: false, error: 'Unauthorized' }, 401);
    }
    // A token that already carries the stamp answers with no Clerk call at
    // all. Otherwise it is a read, then a write only when nothing is stored:
    // the read is what keeps the first stamp, so the two do not collapse into
    // one unconditional write (lane 9d finding 6).
    const claimed = claimedStampSchema.safeParse(auth?.sessionClaims);
    if (claimed.success) {
      return ctx.json({
        success: true,
        data: { onboardedAt: claimed.data.metadata.onboardedAt },
      });
    }
    const secretKey = process.env['CLERK_SECRET_KEY'];
    if (!secretKey) {
      apiLogger.error({ userId }, 'me-onboarded: CLERK_SECRET_KEY not set');
      return ctx.json({ success: false, error: 'Not configured' }, 503);
    }
    const { allowed, retryAfterMs } = await checkRateLimit(
      `me-onboarded:${userId}`,
      RATE_LIMIT.limit,
      RATE_LIMIT.windowMs,
      // Leaving the tour must not hang on a store blip, and the cookie already
      // lets this browser through.
      { onStoreError: 'allow', userId },
    );
    if (!allowed) {
      ctx.header(
        'Retry-After',
        String(Math.max(1, Math.ceil(retryAfterMs / 1000))),
      );
      return ctx.json(
        { success: false, error: 'Rate limit exceeded. Try again later.' },
        429,
      );
    }
    try {
      const clerkClient = createClerkClient({ secretKey });
      const user = await clerkClient.users.getUser(userId);
      const existing = storedStampSchema.safeParse(
        user.publicMetadata['onboardedAt'],
      );
      if (existing.success) {
        return ctx.json({
          success: true,
          data: { onboardedAt: existing.data },
        });
      }
      const onboardedAt = new Date().toISOString();
      // updateUserMetadata merges, so role and plan are kept.
      await clerkClient.users.updateUserMetadata(userId, {
        publicMetadata: { onboardedAt },
      });
      apiLogger.info({ userId, onboardedAt }, 'me-onboarded: tour completed');
      return ctx.json({ success: true, data: { onboardedAt } });
    } catch (err) {
      apiLogger.error({ err, userId }, 'me-onboarded: Clerk write failed');
      return ctx.json({ success: false, error: 'Could not save' }, 502);
    }
  },
);
