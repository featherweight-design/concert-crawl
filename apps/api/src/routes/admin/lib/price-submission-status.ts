import { and, eq, sql } from 'drizzle-orm';
import { db, events, priceSubmissions } from '@concert-crawl/db';
import { awardPriceCred } from '../../../lib/award-price-cred.js';
import { isBoxOfficeSlotTaken } from '../../../lib/pg-errors.js';
import { boxOfficeUnderCheck } from '../../../lib/price-check.js';
import {
  detectPriceDrop,
  fanoutPriceDrop,
  lockEventForPriceWrite,
  readEventPriceRows,
  readSubmissionRowIds,
  readTouchedPriceRows,
  type PriceDrop,
} from '../../../lib/price-drop.js';

export type SubmissionStatus = 'corroborated' | 'disputed' | 'stale';

export type SetSubmissionStatusResult =
  | {
      ok: true;
      updated: typeof priceSubmissions.$inferSelect;
      // #1107: on a promote-to-corroborated that lowers the displayed price
      // (lib/price-drop.ts), carry the pre/post prices out of the
      // transaction so the fan-out runs AFTER commit — the fan-out writes
      // its own bell rows outside the tx boundary and shouldn't block the
      // corroboration.
      pricedrop?: {
        eventId: string;
        oldPriceMin: string;
        newPriceMin: string;
      };
    }
  | { ok: false }
  | { ok: 'contest_lockout' }
  | { ok: 'not_waiting' }
  // Another box-office price is live (or under an open Price check) in this
  // show's tier, and a tier holds one at a time.
  | { ok: 'box_office_taken' };

/** What the admin sees for `box_office_taken`, on every approve path. */
export const BOX_OFFICE_TAKEN_ERROR =
  'This tier already has a box-office price. Edit that one, or turn this one down.';

/** Rolls an approval back when the tier's box-office price is under check. */
class BoxOfficeUnderCheckError extends Error {}

/**
 * Approve (corroborated), dispute or stale one price submission: cred award,
 * event price projection and the watch.pricedrop fan-out after commit.
 * Callers: the PATCH (general moderation), POST .../approve and the Needs you
 * batch, the last two with `onlyIfWaiting`, which reports a row that isn't
 * pending as `not_waiting`. Contest rows are locked out and reported as
 * `contest_lockout`; the caller logs that.
 */
const commitSubmissionStatus = async (
  id: string,
  status: SubmissionStatus,
  { onlyIfWaiting = false }: { onlyIfWaiting?: boolean } = {},
): Promise<SetSubmissionStatusResult> => {
  const result: SetSubmissionStatusResult = await db.transaction(async (tx) => {
    const [existing] = await tx
      .select({
        userId: priceSubmissions.userId,
        status: priceSubmissions.status,
        eventId: priceSubmissions.eventId,
        priceMin: priceSubmissions.priceMin,
        priceMax: priceSubmissions.priceMax,
        disputedSubmissionId: priceSubmissions.disputedSubmissionId,
        tier: priceSubmissions.tier,
        sourceCategory: priceSubmissions.sourceCategory,
      })
      .from(priceSubmissions)
      .where(eq(priceSubmissions.id, id))
      .limit(1)
      .for('update');

    if (!existing) return { ok: false };

    // A one-tap Approve (addendum 6 #43) and the Needs you batch act only on
    // a waiting price: approved, rejected or checked since the screen loaded
    // reads as not waiting, before any contest check, so a stale screen never
    // overturns a decision or raises the contest alert. The PATCH stays the
    // general moderation tool (re-approve, mark stale) and doesn't ask.
    if (onlyIfWaiting && existing.status !== 'pending') {
      return { ok: 'not_waiting' as const };
    }

    // Defensive lockout: contests must resolve through the dedicated
    // /v1/admin/contests/prices/:contestId endpoint so the parent + counter
    // are adjudicated atomically with audit + cred + event projection. This
    // pre-contest-UI endpoint can silently overturn a corroborated price if
    // an admin approves a counter row from the flat queue — block it at the
    // gate, before any update is applied. Spec §4.7 + §11.3.
    //
    // The condition is intentionally narrow: it fires only when a contest
    // ACTUALLY exists (counter row OR pending counter against this row).
    // We do NOT block PATCH on `status === 'disputed'` alone — a row may
    // be 'disputed' without a contest (e.g. admin moderation denial via
    // PATCH where disputed_submission_id IS NULL), and locking those out
    // would surface a misleading "part of a contest" 409. The pending-
    // counter check below catches the actual active-contest parent case.
    if (existing.disputedSubmissionId !== null) {
      return { ok: 'contest_lockout' as const };
    }

    // R2-2 — active-contest parent lockout. Both counter-creation routes
    // flip the parent to status='disputed' in the same transaction that
    // inserts the counter (Tasks 5 + 5b), but the parent could still be
    // in status='corroborated' with a pending counter against it under
    // three scenarios:
    //   (a) migration-window orphan rows that pre-date the flip logic,
    //   (b) the narrow window inside the resolve transaction between
    //       counter INSERT and parent UPDATE,
    //   (c) any future codepath that creates a counter without flipping
    //       the parent (would be a bug, but the lockout costs us nothing).
    // In any of these cases, mutating the parent here would race the
    // resolve flow's `parent.status IN ('corroborated', 'disputed')`
    // sanity gate. This is also the canonical "parent in an active
    // contest" lockout — counter rows hit the disputedSubmissionId check
    // above; parents land here.
    // EXISTS-style probe: we only need to know whether ANY pending counter
    // exists, not how many. SELECT ... LIMIT 1 gives the planner the same
    // early-exit semantics as EXISTS without requiring a count aggregate.
    const pendingCounter = await tx
      .select({ id: priceSubmissions.id })
      .from(priceSubmissions)
      .where(
        and(
          eq(priceSubmissions.disputedSubmissionId, id),
          eq(priceSubmissions.status, 'pending'),
        ),
      )
      .limit(1);
    if (pendingCounter.length > 0) {
      return { ok: 'contest_lockout' as const };
    }

    // This row's current price before the write, for the drop decision. Only
    // an approval can lower a price, so nothing else reads it.
    const approving =
      status === 'corroborated' && existing.status !== 'corroborated';
    const priceRowsBefore = approving
      ? await readTouchedPriceRows(tx, existing.eventId, [id])
      : [];

    const [updated] = await tx
      .update(priceSubmissions)
      .set({
        status,
        // An approved (or disputed, or staled) price is no longer waiting on
        // the admin: clear the hold stamp.
        heldForAdminAt: null,
        updatedAt: sql`now()`,
      })
      .where(eq(priceSubmissions.id, id))
      .returning();

    if (!updated) return { ok: false };

    // Asked after the write: if a check was being opened on the tier's price,
    // the write waited for it on the unique index, so it is visible by now.
    if (
      approving &&
      existing.sourceCategory === 'boxoffice' &&
      (await boxOfficeUnderCheck(tx, existing.eventId, existing.tier))
    ) {
      throw new BoxOfficeUnderCheckError();
    }

    let pricedropForFanout: PriceDrop | undefined;
    if (approving) {
      // Award cred to the submitter
      if (existing.userId !== null) {
        await awardPriceCred(tx, existing.userId);
      }

      // #1107: two admins approving prices for one event serialize here, so
      // one drop notifies once. Lock order: submission row first (FOR UPDATE
      // above), then cred, then the event, as in every price writer.
      const eventRow = await lockEventForPriceWrite(tx, existing.eventId);

      // Propagate the approved community price to the event
      await tx
        .update(events)
        .set({
          ticketPriceMin: existing.priceMin,
          ticketPriceMax: existing.priceMax ?? null,
          priceSource: 'community',
        })
        .where(eq(events.id, existing.eventId));

      // A drop is the displayed price falling, never one submission's
      // tiers against each other (see lib/price-drop.ts).
      pricedropForFanout = detectPriceDrop({
        eventId: existing.eventId,
        snapshot: priceRowsBefore,
        after: await readEventPriceRows(tx, existing.eventId),
        touchedIds: [id],
        submissionIds: await readSubmissionRowIds(tx, id),
        scalarBefore: eventRow?.ticketPriceMin ?? null,
      });
    }

    return pricedropForFanout
      ? { ok: true as const, updated, pricedrop: pricedropForFanout }
      : { ok: true as const, updated };
  });

  if (result.ok === true && result.pricedrop) {
    // #1311: the corroborated submission plus its committed updated_at
    // (set to now() in the corroborating transaction). One corroboration
    // is one transition; a submission un-corroborated and corroborated
    // again later commits a new timestamp.
    await fanoutPriceDrop(
      result.pricedrop,
      `submission:${result.updated.id}:${result.updated.updatedAt.toISOString()}`,
    );
  }
  return result;
};

/** `commitSubmissionStatus`, with a second box-office price in one tier
 * reported instead of thrown. */
export const setSubmissionStatus = async (
  ...args: Parameters<typeof commitSubmissionStatus>
): Promise<SetSubmissionStatusResult> => {
  try {
    return await commitSubmissionStatus(...args);
  } catch (err) {
    if (isBoxOfficeSlotTaken(err) || err instanceof BoxOfficeUnderCheckError) {
      return { ok: 'box_office_taken' };
    }
    throw err;
  }
};
