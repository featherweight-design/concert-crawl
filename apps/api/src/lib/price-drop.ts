// #1107: shared helpers for the three writers that can lower an event's
// price (admin corroboration, community confirm promotion, and price-check
// resolution). Each writer snapshots the price rows it is about to change,
// makes its writes, locks the event row (`lockEventForPriceWrite`), reads the
// event's current price rows back, decides with `detectPriceDrop`, and calls
// `fanoutPriceDrop` only AFTER the commit. The rows a writer touches are locked
// before its snapshot, so no other writer can change them in between.
//
// THE RULE (Hugh, 2026-11-30). A drop is the event's displayed price falling:
// the cheapest tier's headline, or the crawled price when no tier is live
// (`resolveDisplayPrice`, the price every list shows). The tiers of one
// submission never compare with each other: the new price must also be below
// the displayed price as it stood before that submission's first tier landed.
// Approving one submission's VIP, Reserved and GA, high first, once read as
// a drop; it is one submission adding tiers, and it never fires in either
// order. A first community price below a crawled price is a drop, since fans
// see a lower price.
//
// KNOWN GAP (orchestrator ruling, 2026-11-30). Approving a tier writes its
// price into events.ticket_price_min, and the crawled price is kept nowhere
// else. So once one tier of a submission is live, a later tier of the same
// submission that undercuts the crawled price has no baseline and does not
// fire: approving GA first notifies, VIP first then GA does not. Missing that
// one is preferred to a false drop; closing it needs a stored crawled price.
//
// One submission is one INSERT, so its tier rows share one
// statement_timestamp() created_at, the same key the per-act rate limit counts
// (routes/price-submissions.ts). `readSubmissionRowIds` matches on it in SQL,
// at full precision.
//
// LOCK ORDER. Every price writer takes its row locks in one global order, or
// two overlapping writers can each hold what the other wants and Postgres
// aborts one as a deadlock:
//   1. price_submissions rows (FOR UPDATE reads, status updates, and the
//      box-office corroborated unique-index entry those updates claim)
//   2. user_cred (awardPriceCred's upsert)
//   3. events (FOR NO KEY UPDATE lock via lockEventForPriceWrite, which also
//      returns the scalar before the projection, then the price update)
// FOR NO KEY UPDATE rather than FOR UPDATE on events: it still serializes
// price writers but does not block the KEY SHARE lock a concurrent
// foreign-key check (e.g. a dispute inserting a counter) takes on the event.
// Writers: admin/prices.ts (1, 2, 3), price-submission-confirms.ts (1, 3; no
// cred award), admin/contests.ts resolve challenger_wins (1, 2, 3) and
// parent_wins (1 only, no event lock).

import { and, eq, isNull, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import {
  db,
  events,
  notifications,
  priceSubmissions,
  userEvents,
  venues,
} from '@concert-crawl/db';
import { fanoutWatchNotification } from '@concert-crawl/push';
import type { DbExecutor } from './db-executor.js';
import { selectCurrentPriceRows } from './price-aggregation/load-price-by-tier.js';
import {
  blocksFromCurrentRows,
  resolveDisplayPrice,
  type CurrentPriceRow,
} from './price-aggregation/build-price-by-tier.js';

export interface PriceDrop {
  eventId: string;
  oldPriceMin: string;
  newPriceMin: string;
}

// Compare two numeric-string prices (from Drizzle's `numeric(10,2)` columns,
// which come back as string) for a strict drop. When either side isn't
// parseable as a number, returns false — a "drop" claim we can't verify is
// better skipped than false-positived into a bogus notification.
export const isStrictlyLowerNumeric = (
  candidate: string,
  baseline: string,
): boolean => {
  const candidateNum = Number.parseFloat(candidate);
  const baselineNum = Number.parseFloat(baseline);
  if (Number.isNaN(candidateNum) || Number.isNaN(baselineNum)) return false;
  return candidateNum < baselineNum;
};

/**
 * The snapshot: the current price rows among those this writer is about to
 * change, read before its writes. Primary-key lookups, so a writer that ends
 * up not lowering anything pays little for it. Lock the rows first.
 */
export const readTouchedPriceRows = (
  executor: DbExecutor,
  eventId: string,
  touchedIds: readonly string[],
): Promise<CurrentPriceRow[]> =>
  selectCurrentPriceRows(executor, [eventId], touchedIds);

/**
 * The event's current price rows, read through the writer's transaction so
 * its own uncommitted writes show. Read after `lockEventForPriceWrite`.
 */
export const readEventPriceRows = (
  executor: DbExecutor,
  eventId: string,
): Promise<CurrentPriceRow[]> => selectCurrentPriceRows(executor, [eventId]);

/**
 * Every row of the submission `id` belongs to: its own id plus the other tiers
 * filed in the same INSERT by the same user. A price-check update and an
 * admin-entered price stand alone.
 */
export const readSubmissionRowIds = async (
  executor: DbExecutor,
  id: string,
): Promise<string[]> => {
  const self = alias(priceSubmissions, 'self');
  const rows = await executor
    .select({ id: priceSubmissions.id })
    .from(priceSubmissions)
    .innerJoin(
      self,
      and(
        eq(self.eventId, priceSubmissions.eventId),
        // An admin-entered price has no user; its tiers still group.
        sql`${self.userId} is not distinct from ${priceSubmissions.userId}`,
        eq(self.createdAt, priceSubmissions.createdAt),
      ),
    )
    .where(
      and(
        eq(self.id, id),
        isNull(self.disputedSubmissionId),
        isNull(priceSubmissions.disputedSubmissionId),
      ),
    );
  return [...new Set([id, ...rows.map((row) => row.id)])];
};

/**
 * Serializes price writers on one event, so each decides its drop on the
 * other's committed rows and one drop notifies once. FOR NO KEY UPDATE, not
 * FOR UPDATE: a concurrent foreign-key check's KEY SHARE lock (a dispute
 * inserting a counter) is left unblocked. Take it last (see LOCK ORDER).
 * Returns the event's price source and its price scalar before this write's
 * projection, or undefined for a missing event.
 */
export const lockEventForPriceWrite = async (
  executor: DbExecutor,
  eventId: string,
) => {
  const [row] = await executor
    .select({
      priceSource: events.priceSource,
      ticketPriceMin: events.ticketPriceMin,
    })
    .from(events)
    .where(eq(events.id, eventId))
    .for('no key update')
    .limit(1);
  return row;
};

export interface PriceDropInput {
  eventId: string;
  /** `readTouchedPriceRows` before the writes. */
  snapshot: readonly CurrentPriceRow[];
  /** Current rows read after the writes, under the event lock. */
  after: readonly CurrentPriceRow[];
  /** Every submission row this writer changed. */
  touchedIds: readonly string[];
  /** `readSubmissionRowIds` for the row this write makes live. */
  submissionIds: readonly string[];
  /**
   * `events.ticketPriceMin` before this write, from `lockEventForPriceWrite`.
   * Lists show it when no tier is live, so it stands for the crawled price.
   */
  scalarBefore: string | null;
}

/**
 * A real price drop (see THE RULE above): the displayed price after this write
 * is below both the displayed price just before it and the displayed price
 * before this submission's first tier landed. The old price carried out is
 * the one fans saw just before.
 *
 * "Before" is the after-read with this writer's own rows put back as they
 * were: rows another writer committed in between are in both reads, so only
 * this writer's change is measured. Equal prices are a corroboration, not a
 * drop. Once one of the submission's tiers is live, the scalar holds that
 * tier's price, not the crawled one, so it is no baseline; with no other
 * price on the event, nothing fires.
 */
export const detectPriceDrop = ({
  eventId,
  snapshot,
  after,
  touchedIds,
  submissionIds,
  scalarBefore,
}: PriceDropInput): PriceDrop | undefined => {
  const touched = new Set(touchedIds);
  const before = [
    ...after.filter((row) => !touched.has(row.id)),
    ...snapshot.filter((row) => touched.has(row.id)),
  ];
  const ownSubmission = new Set(submissionIds);
  const submissionAlreadyLive = before.some((row) => ownSubmission.has(row.id));
  const blocksOf = (rows: readonly CurrentPriceRow[]) =>
    blocksFromCurrentRows(rows).get(eventId) ?? [];

  const shownBefore = resolveDisplayPrice(blocksOf(before), scalarBefore);
  const shownBeforeSubmission = resolveDisplayPrice(
    blocksOf(before.filter((row) => !ownSubmission.has(row.id))),
    submissionAlreadyLive ? null : scalarBefore,
  );
  const shownAfter = resolveDisplayPrice(blocksOf(after), null);
  if (
    shownBefore === null ||
    shownBeforeSubmission === null ||
    shownAfter === null
  ) {
    return undefined;
  }
  if (!isStrictlyLowerNumeric(shownAfter, shownBefore)) return undefined;
  if (!isStrictlyLowerNumeric(shownAfter, shownBeforeSubmission)) {
    return undefined;
  }
  return { eventId, oldPriceMin: shownBefore, newPriceMin: shownAfter };
};

// Fan out watch.pricedrop to status='watching' users. Call AFTER the price
// write commits. Best-effort: fanoutWatchNotification never throws, and the
// price update is the primary state change, so a fan-out failure can't (and
// shouldn't) roll it back or fail the request.
//
// `transition` (#1311) names the one committed write that lowered the price,
// so a replayed fan-out of the same drop writes nothing while a later genuine
// drop notifies again. Pass the id of the row whose write IS the drop plus
// that write's committed `updatedAt`, read back from the transaction:
// `submission:${id}:${updatedAt.toISOString()}`. Never `Date.now()`.
export const fanoutPriceDrop = async (
  drop: PriceDrop,
  transition: string,
): Promise<void> => {
  await fanoutWatchNotification(
    { db, notifications, userEvents, events, venues },
    {
      eventId: drop.eventId,
      category: 'watch.pricedrop',
      transition,
      pricedrop: {
        newPriceMin: drop.newPriceMin,
        oldPriceMin: drop.oldPriceMin,
      },
    },
  );
};
