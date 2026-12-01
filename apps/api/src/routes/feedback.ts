// apps/api/src/routes/feedback.ts
import { Hono } from 'hono';
import { getAuth } from '@hono/clerk-auth';
import { clerkAuth } from '../middleware/auth.js';
import { z } from 'zod';
import { and, eq } from 'drizzle-orm';
import { db, feedback, venues } from '@concert-crawl/db';
import {
  FAN_FEEDBACK_CATEGORIES,
  MAX_FEEDBACK_MESSAGE_LENGTH,
  MAX_MISSING_SHOW_ARTIST_LENGTH,
  type MissingShowDuplicateResponse,
  feedbackScreenshotRejection,
  isFeedbackScreenshot,
} from '@concert-crawl/types';
import { bodyLimit } from 'hono/body-limit';
import { checkRateLimit } from '../lib/rate-limit.js';
import { apiLogger } from '../lib/logger.js';
import { httpUrl } from '../lib/url-schema.js';
import { todayInDenver } from '../lib/time.js';
import { venueIsActive } from '../lib/venue-visibility.js';
import { findListedShow } from '../lib/missing-show-match.js';

const errorIdSchema = z.string().regex(/^[\w-]{1,64}$/);

/**
 * A Missing a show? report's fields (plan 2026-12-01-missing-show). Strict, so
 * nothing the form did not draw rides into `metadata.show`. The link is stored
 * and shown to admins as a link; nothing on the server ever fetches it.
 */
const showSchema = z.strictObject({
  venueId: z.uuid(),
  artist: z.string().trim().min(1).max(MAX_MISSING_SHOW_ARTIST_LENGTH),
  // A real calendar day (z.iso.date refuses 2026-02-30), Mountain Time.
  eventDate: z.iso.date(),
  link: httpUrl(2048).optional(),
});

const feedbackSchema = z
  .object({
    category: z.enum(FAN_FEEDBACK_CATEGORIES),
    // Required for every kind but a missing show, whose note is optional.
    message: z.string().max(MAX_FEEDBACK_MESSAGE_LENGTH),
    pageUrl: z.string().max(2048),
    show: showSchema.optional(),
    // "No, it's a different show": store the report even though it resembles
    // a listed show, and record which one (`metadata.nearMatchOf`).
    forceNearMatch: z.literal(true).optional(),
    metadata: z
      .object({
        theme: z.string().optional(),
        build: z.string().optional(),
        device: z.string().optional(),
        // Checked in the handler (storedMetadata), which drops anything that is
        // not our own inline image format rather than failing the request.
        // .optional() is load-bearing: in Zod 4 a key whose schema is not
        // optional is required, even z.unknown(), so without it every report
        // with no screenshot key failed with a 422.
        screenshot: z.unknown().optional(),
        // A problem report filed from an error page. The ids tie it to what the
        // team already holds (the server digest, or the browser's Sentry event)
        // and are shape-checked so the column only ever carries an id. The
        // reporter's own words stay here, never in Sentry.
        source: z.literal('error').optional(),
        doing: z.string().trim().max(1000).optional(),
        digest: errorIdSchema.optional(),
        sentryEventId: errorIdSchema.optional(),
      })
      .optional(),
  })
  .superRefine((value, ctx) => {
    const isShow = value.category === 'missing_show';
    if (isShow && !value.show) {
      ctx.addIssue({
        code: 'custom',
        path: ['show'],
        message: 'A missing show needs its venue, artist and date',
      });
    }
    if (!isShow && value.show) {
      ctx.addIssue({
        code: 'custom',
        path: ['show'],
        message: 'Only a missing show carries show fields',
      });
    }
    if (!isShow && value.forceNearMatch) {
      ctx.addIssue({
        code: 'custom',
        path: ['forceNearMatch'],
        message: 'Only a missing show can be sent past a near match',
      });
    }
    if (!isShow && value.message.length === 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['message'],
        message: 'Message is required',
      });
    }
  });

type MissingShow = z.infer<typeof showSchema>;

/** 422 with one field's reason, in the same shape a schema failure takes. */
const showFieldError = (field: keyof MissingShow, reason: string) => ({
  success: false as const,
  error: 'Invalid input',
  details: { formErrors: [], fieldErrors: { [`show.${field}`]: [reason] } },
});

// The write cap on a screenshot (8M chars) plus room for the rest of a report.
export const MAX_FEEDBACK_BODY_BYTES = 9 * 1024 * 1024;

type FeedbackMetadata = NonNullable<z.infer<typeof feedbackSchema>['metadata']>;

/**
 * The metadata to store. The fan form sends the picked file as an inline data
 * image; anything else (an http(s) URL, javascript:, svg, an oversized image)
 * is dropped rather than failing the request, so the fan's report still lands
 * without it: the admin's browser must never be sent to a host the reporter
 * chose. A drop is logged with its reason only, never the value.
 */
const storedMetadata = (metadata: FeedbackMetadata | undefined) => {
  if (!metadata) return null;
  const { screenshot, ...rest } = metadata;
  if (screenshot == null) return rest;
  if (isFeedbackScreenshot(screenshot)) return { ...rest, screenshot };
  apiLogger.warn(
    { reason: feedbackScreenshotRejection(screenshot) },
    'feedback screenshot dropped',
  );
  return rest;
};

export const feedbackRouter = new Hono();

feedbackRouter.use('*', clerkAuth);

feedbackRouter.post(
  '/',
  bodyLimit({
    maxSize: MAX_FEEDBACK_BODY_BYTES,
    onError: (ctx) =>
      ctx.json({ success: false, error: 'Feedback is too large' }, 413),
  }),
  async (ctx) => {
    const authInfo = getAuth(ctx);
    if (!authInfo?.userId) {
      return ctx.json({ success: false, error: 'Unauthorized' }, 401);
    }

    const body: unknown = await ctx.req.json().catch(() => null);
    const parsed = feedbackSchema.safeParse(body);
    if (!parsed.success) {
      return ctx.json(
        {
          success: false,
          error: 'Invalid input',
          details: z.flattenError(parsed.error),
        },
        422,
      );
    }

    const { show } = parsed.data;
    if (show) {
      // Upcoming only (Hugh's default 3). Both sides are Mountain Time
      // `YYYY-MM-DD`, so string order is calendar order.
      if (show.eventDate < todayInDenver()) {
        return ctx.json(
          showFieldError('eventDate', 'That date has passed'),
          422,
        );
      }
      // Only a venue the consumer venue list offers (default 4). A stale draft
      // can carry one that has since left that list.
      const [venue] = await db
        .select({ id: venues.id })
        .from(venues)
        .where(and(eq(venues.id, show.venueId), venueIsActive()))
        .limit(1);
      if (!venue) {
        return ctx.json(showFieldError('venueId', 'Not a venue we check'), 422);
      }
    }

    // Rate-limit only valid submissions so a malformed body doesn't burn
    // the user's hourly token. Cap at 10/hour per user — beta testers
    // routinely batch-file 2-5 bugs/ideas after a single session, and the
    // earlier 1/hour cap blocked everything after the first submission
    // (issue #828). 10/hour still throttles obvious abuse while leaving
    // real beta-feedback flows headroom.
    const { allowed, retryAfterMs } = await checkRateLimit(
      `feedback:${authInfo.userId}`,
      10,
      60 * 60 * 1000,
      // Fail open: authenticated, low-value to abuse, and a bug report filed
      // during a DB blip is exactly the one we want to receive.
      { onStoreError: 'allow', userId: authInfo.userId },
    );
    if (!allowed) {
      const retryAfterSec = Math.ceil(retryAfterMs / 1000);
      ctx.header('Retry-After', String(retryAfterSec));
      return ctx.json(
        { success: false, error: 'Rate limit exceeded. Try again later.' },
        429,
      );
    }

    const { category, message, pageUrl, metadata, forceNearMatch } =
      parsed.data;

    // A show we already list answers with that show and stores nothing, so the
    // fan can open it. The rate limit above has already counted this send, and
    // counts the resend past it too.
    let nearMatchOf: string | null = null;
    if (show) {
      const listedId = await findListedShow(show);
      if (listedId && !forceNearMatch) {
        const duplicate: MissingShowDuplicateResponse = {
          success: true,
          duplicate: true,
          eventId: listedId,
        };
        return ctx.json(duplicate, 200);
      }
      nearMatchOf = listedId;
    }

    const stored = storedMetadata(metadata);
    try {
      await db.insert(feedback).values({
        userId: authInfo.userId,
        pageUrl,
        category,
        // A missing show's note is optional, so blank space is no note.
        message: show ? message.trim() : message,
        metadata: show
          ? { ...stored, show, ...(nearMatchOf ? { nearMatchOf } : {}) }
          : stored,
      });
    } catch (err) {
      apiLogger.error(
        { err, userId: authInfo.userId },
        'feedback insert failed',
      );
      return ctx.json(
        { success: false, error: 'Failed to submit feedback' },
        500,
      );
    }

    apiLogger.info(
      { userId: authInfo.userId, category, pageUrl },
      'feedback submitted',
    );

    return ctx.json({ success: true }, 201);
  },
);
