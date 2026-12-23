import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import { z } from 'zod';
import { and, eq, sql } from 'drizzle-orm';
import {
  auditLog,
  db,
  events,
  priceSubmissions,
  submissionConfirms,
  venues,
} from '@concert-crawl/db';
import { SP_POLICY } from '@concert-crawl/types';
import { clerkAuth, requireAuth, getAuthUser } from '../middleware/auth.js';
import { idSchema } from '../lib/id-schema.js';
import { isImminentEvent } from '../lib/time.js';
import {
  confirmPromotionColumns,
  readApprovePricesMyself,
} from '../lib/price-hold.js';
import {
  boxOfficeUnderCheck,
  lockParent,
  settleCheckOnCounterPromotion,
} from '../lib/price-check.js';
import {
  detectPriceDrop,
  fanoutPriceDrop,
  lockEventForPriceWrite,
  readEventPriceRows,
  readSubmissionRowIds,
  readTouchedPriceRows,
  type PriceDrop,
} from '../lib/price-drop.js';

// audit_log.actor_id for a community price the confirmations promoted on their own.
const PRICE_PROMOTION_ACTOR = 'system:prices';

const confirmBodySchema = z.object({
  method: z.enum(['same-vendor', 'other-vendor', 'box-office']),
  // The price on the fan's screen, so a page left open can't confirm a price
  // edited since. Optional: pages loaded before this shipped don't send it.
  seen: z
    .object({
      priceMin: z.number(),
      priceMax: z.number().nullable(),
      tier: z.string(),
    })
    .optional(),
});

type SeenPrice = NonNullable<z.infer<typeof confirmBodySchema>['seen']>;

// Numeric columns come back as strings ('40.00'), so compare as numbers.
const isSeenPrice = (
  seen: SeenPrice,
  row: { priceMin: string; priceMax: string | null; tier: string },
): boolean =>
  seen.tier === row.tier &&
  seen.priceMin === Number(row.priceMin) &&
  seen.priceMax === (row.priceMax === null ? null : Number(row.priceMax));

export const priceSubmissionConfirmsRouter = new Hono();

// POST /v1/events/:id/price-submissions/:submissionId/confirm
priceSubmissionConfirmsRouter.post(
  '/:id/price-submissions/:submissionId/confirm',
  clerkAuth,
  requireAuth,
  zValidator('json', confirmBodySchema, (result, ctx) => {
    if (!result.success) {
      return ctx.json(
        {
          success: false,
          error: 'Invalid input',
          details: z.flattenError(result.error),
        },
        422,
      );
    }
  }),
  async (ctx) => {
    const parsedEventId = idSchema.safeParse(ctx.req.param('id'));
    const parsedSubmissionId = idSchema.safeParse(
      ctx.req.param('submissionId'),
    );
    if (!parsedEventId.success || !parsedSubmissionId.success) {
      return ctx.json({ success: false, error: 'Invalid ID' }, 400);
    }
    const eventId = parsedEventId.data;
    const submissionId = parsedSubmissionId.data;
    const { userId } = getAuthUser(ctx);
    const { method, seen } = ctx.req.valid('json');

    // Up-front event visibility check. Hidden events are treated as not
    // found everywhere else in the consumer API (see price-submissions.ts);
    // we apply the same gate here so a confirm on a hidden event can't
    // promote the row or update event prices.
    const [eventRow] = await db
      .select({ date: events.date })
      .from(events)
      // An inactive venue's shows are off the site (and a removed venue's
      // prices are gone), so they take no new prices either.
      .innerJoin(
        venues,
        and(eq(venues.id, events.venueId), eq(venues.active, true)),
      )
      .where(and(eq(events.id, eventId), eq(events.hiddenFromConsumer, false)))
      .limit(1);

    if (!eventRow) {
      return ctx.json({ success: false, error: 'Event not found' }, 404);
    }

    // Fetch the submission, verify it belongs to this event
    const [submission] = await db
      .select({
        id: priceSubmissions.id,
        eventId: priceSubmissions.eventId,
        userId: priceSubmissions.userId,
        status: priceSubmissions.status,
        priceMin: priceSubmissions.priceMin,
        priceMax: priceSubmissions.priceMax,
        disputedSubmissionId: priceSubmissions.disputedSubmissionId,
        tier: priceSubmissions.tier,
        sourceCategory: priceSubmissions.sourceCategory,
      })
      .from(priceSubmissions)
      .where(eq(priceSubmissions.id, submissionId))
      .limit(1);

    if (!submission || submission.eventId !== eventId) {
      return ctx.json({ success: false, error: 'Submission not found' }, 404);
    }

    if (submission.status !== 'pending') {
      return ctx.json(
        { success: false, error: 'Submission is not pending' },
        400,
      );
    }

    if (submission.userId === userId) {
      return ctx.json(
        { success: false, error: 'Cannot confirm your own submission' },
        403,
      );
    }

    const confirmsRequired = isImminentEvent(
      eventRow.date,
      SP_POLICY.imminentThresholdDays,
    )
      ? SP_POLICY.confirmsRequiredImminent
      : SP_POLICY.confirmsRequired;

    // Wrap the insert + atomic update + promote in a transaction so that:
    //   1. If the partial unique index on (event_id, tier, source_category)
    //      rejects the would-be promotion (e.g. an existing corroborated
    //      box-office row for the same event+tier), the submission_confirms
    //      row also rolls back instead of dangling.
    //   2. Concurrent confirms from different users can't both observe a
    //      stale count and write the same corroborationCount value —
    //      corroboration_count already includes the submitter as observation
    //      #1 (1/2 model + DB default 1), so the column-increment matches
    //      `total observations + 1 >= confirmsRequired`.
    let updated:
      | {
          corroborationCount: number;
          status:
            'pending' | 'corroborated' | 'disputed' | 'stale' | 'archived';
          updatedAt: Date;
        }
      | undefined;
    let pricedrop: PriceDrop | undefined;
    let alreadyConfirmed = false;
    let notPending = false;
    let priceChanged = false;
    let uniqueViolation = false;
    try {
      const txResult = await db.transaction(async (tx) => {
        // Lock order (lib/price-check.ts rule 4): a counter's parent first,
        // then the row itself, re-checked under the lock. The 'pending'
        // check above ran outside the transaction; without this, a late
        // confirm on an update that a resolve or a sibling's promotion had
        // just archived promoted it straight back to 'corroborated'. Taking
        // the parent first also serializes two sibling promotions instead
        // of deadlocking them, and matches admin resolve/defer.
        if (submission.disputedSubmissionId !== null) {
          await lockParent(tx, submission.disputedSubmissionId);
        }
        const [locked] = await tx
          .select({
            status: priceSubmissions.status,
            priceMin: priceSubmissions.priceMin,
            priceMax: priceSubmissions.priceMax,
            tier: priceSubmissions.tier,
          })
          .from(priceSubmissions)
          .where(eq(priceSubmissions.id, submissionId))
          .for('update');
        if (locked?.status !== 'pending') {
          notPending = true;
          return undefined;
        }
        // Its owner edited it since the read above, or since the fan's page
        // loaded. The fan did not confirm the new price, and the old one must
        // not reach the event.
        if (
          (seen !== undefined && !isSeenPrice(seen, locked)) ||
          locked.priceMin !== submission.priceMin ||
          locked.priceMax !== submission.priceMax ||
          locked.tier !== submission.tier
        ) {
          priceChanged = true;
          return undefined;
        }

        const [insertedConfirm] = await tx
          .insert(submissionConfirms)
          .values({ submissionId, userId, method })
          .onConflictDoNothing()
          .returning();

        if (!insertedConfirm) {
          alreadyConfirmed = true;
          return undefined;
        }

        // The status before this confirm, locked so two concurrent confirms
        // cannot both see "pending" and both audit the same promotion.
        const [priorRow] = await tx
          .select({
            status: priceSubmissions.status,
            corroborationCount: priceSubmissions.corroborationCount,
          })
          .from(priceSubmissions)
          .where(eq(priceSubmissions.id, submissionId))
          .for('update');

        // The admin's "I approve prices myself" setting (no row, no hold).
        // When it is on, a confirm that would promote stamps the row as held
        // instead and leaves it pending; the Needs you price batch (or the
        // approve button) promotes it through setSubmissionStatus.
        // An update on a price under check is never held (lib/price-hold.ts).
        const hold =
          submission.disputedSubmissionId === null &&
          (await readApprovePricesMyself(tx));

        // This row and its parent before the confirm, for the drop decision.
        // Both are locked above. Only a confirm that promotes can lower a
        // price, and under the lock it is known before the UPDATE (the same
        // test as confirmPromotionColumns), so the rest skip the read.
        const touchedIds =
          submission.disputedSubmissionId === null
            ? [submissionId]
            : [submissionId, submission.disputedSubmissionId];
        const promotes =
          !hold &&
          priorRow?.status === 'pending' &&
          priorRow.corroborationCount + 1 >= confirmsRequired;
        const priceRowsBefore = promotes
          ? await readTouchedPriceRows(tx, eventId, touchedIds)
          : [];

        const [updatedRow] = await tx
          .update(priceSubmissions)
          .set({
            corroborationCount: sql`${priceSubmissions.corroborationCount} + 1`,
            ...confirmPromotionColumns(hold, confirmsRequired),
            updatedAt: sql`now()`,
          })
          .where(
            and(
              eq(priceSubmissions.id, submissionId),
              eq(priceSubmissions.status, 'pending'),
            ),
          )
          .returning({
            corroborationCount: priceSubmissions.corroborationCount,
            status: priceSubmissions.status,
            // #1311: the committed now() of this promotion, the price-drop
            // fan-out's transition marker.
            updatedAt: priceSubmissions.updatedAt,
          });

        // A second box-office price can't publish while the first is under a
        // Price check. Rolls this confirm back whole, as the unique index does
        // when the first is live. Asked after the write: if that check was
        // being opened, the write waited for it on the index.
        if (
          updatedRow?.status === 'corroborated' &&
          submission.disputedSubmissionId === null &&
          submission.sourceCategory === 'boxoffice' &&
          (await boxOfficeUnderCheck(tx, eventId, submission.tier))
        ) {
          uniqueViolation = true;
          tx.rollback();
        }

        // Promotion propagates the corroborated community price to the
        // event, inside the same transaction so a 23505 rollback can't leave
        // the event row pointing at a price that never got corroborated.
        // #1107: lock the event under FOR NO KEY UPDATE first, so price
        // writers on one event serialize and each decides the drop on the
        // other's committed rows. NO KEY UPDATE (not FOR UPDATE) doesn't
        // block the KEY SHARE lock a concurrent dispute's foreign-key check
        // takes on the event, which would otherwise deadlock against this
        // tx's submission lock. Lock order matches every price writer:
        // submission rows first (the UPDATE above), event row second.
        let drop: PriceDrop | undefined;
        if (updatedRow?.status === 'corroborated') {
          // A pending update that reaches the threshold wins its price
          // check: archive the parent (already locked above) and every other
          // pending update on it. Submission rows only, so it stays ahead of
          // the event lock below.
          await settleCheckOnCounterPromotion(tx, submission);

          const lockedEvent = await lockEventForPriceWrite(tx, eventId);

          await tx
            .update(events)
            .set({
              ticketPriceMin: submission.priceMin,
              ticketPriceMax: submission.priceMax,
              priceSource: 'community',
              updatedAt: sql`now()`,
            })
            .where(eq(events.id, eventId));

          // A drop is the displayed price falling, never one submission's
          // tiers against each other (see lib/price-drop.ts). A promoted
          // update replaces its parent, so both rows changed. Without the
          // snapshot (`promotes` disagreeing with the UPDATE), "before" can't
          // be rebuilt, so a missed drop is preferred to a false one.
          drop = promotes
            ? detectPriceDrop({
                eventId,
                snapshot: priceRowsBefore,
                after: await readEventPriceRows(tx, eventId),
                touchedIds,
                submissionIds: await readSubmissionRowIds(tx, submissionId),
                scalarBefore: lockedEvent?.ticketPriceMin ?? null,
              })
            : undefined;

          // The promotion is the system's act, so it is audited as one. Only
          // the confirm that flips the row from pending is the promotion.
          if (priorRow?.status === 'pending') {
            await tx.insert(auditLog).values({
              actorId: PRICE_PROMOTION_ACTOR,
              action: 'price.promoted',
              targetId: submissionId,
              metadata: {
                eventId,
                priceMin: submission.priceMin,
                priceMax: submission.priceMax,
                confirms: confirmsRequired,
              },
            });
          }
        }

        return { updatedRow, drop };
      });
      updated = txResult?.updatedRow;
      pricedrop = txResult?.drop;
    } catch (error) {
      // Match by Postgres error code (more reliable than string-matching the
      // wrapped message — `.cause` isn't always populated, but `.code` is).
      // 23505 is the unique-violation SQLSTATE; the only unique constraint
      // this transaction can trip is the partial boxoffice index, so an
      // additional constraint-name check would be redundant. See
      // apps/api/src/routes/admin/events.ts for the same pattern.
      const errorCode =
        error instanceof Error && 'code' in error
          ? (error as { code?: string }).code
          : error instanceof Error &&
              error.cause instanceof Error &&
              'code' in error.cause
            ? (error.cause as { code?: string }).code
            : undefined;
      if (errorCode === '23505' || uniqueViolation) {
        uniqueViolation = true;
      } else {
        throw error;
      }
    }

    if (notPending) {
      return ctx.json(
        { success: false, error: 'Submission is not pending' },
        400,
      );
    }

    if (priceChanged) {
      return ctx.json(
        {
          success: false,
          error: 'This price was just edited. Reload to see the new one.',
          code: 'price_edited',
        },
        409,
      );
    }

    if (alreadyConfirmed) {
      return ctx.json(
        {
          success: false,
          error: 'Already confirmed this submission',
          code: 'already_confirmed',
        },
        409,
      );
    }

    if (uniqueViolation) {
      return ctx.json(
        {
          success: false,
          error:
            'A corroborated box-office price already exists for this tier — submit a counter-price instead of confirming this one.',
        },
        409,
      );
    }

    if (!updated) {
      return ctx.json({ success: false, error: 'Submission not found' }, 404);
    }

    // #1107: fan out watch.pricedrop to status='watching' users only after
    // the promotion commits. Best-effort; never fails the confirm.
    if (pricedrop) {
      // #1311: the promoted submission plus its committed updated_at. Racing
      // confirms are serialized by the event lock and only the promoting one
      // sees a drop; this marker makes a replay of that fan-out a no-op.
      await fanoutPriceDrop(
        pricedrop,
        `submission:${submissionId}:${updated.updatedAt.toISOString()}`,
      );
    }

    // `confirmsCount` in the response is the count of non-submitter confirms
    // (excludes the submitter). corroborationCount = submitter + confirms, so
    // confirms = corroborationCount - 1.
    const confirmsCount = updated.corroborationCount - 1;
    const submissionStatus = updated.status;

    return ctx.json({
      success: true,
      data: {
        confirmed: true,
        submissionStatus,
        confirmsCount,
      },
    });
  },
);
