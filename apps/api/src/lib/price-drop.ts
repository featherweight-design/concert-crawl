// #1107: shared helpers for the three writers that can lower an event's
// price (admin corroboration, community confirm promotion, and price-check
// resolution). Each writer snapshots the price rows it is about to change,
// makes its writes, locks the event row, reads the event's current price rows
// back, decides with `detectTierPriceDrop`, and calls `fanoutPriceDrop` only
// AFTER the commit.
//
// A drop compares like with like (Hugh, 2026-11-30): the tier that changed
// must already have had a price, and that tier's headline must fall. A tier
// approved for the first time is new information, never a drop, even when it
// is cheaper than every tier before it: approving a three-tier submission's
// tiers high first, then low, once notified watchers of a drop that never
// happened. `events.ticketPriceMin` is never read here; it holds whichever
// price was written last, not any tier's price.
//
// LOCK ORDER. Every price writer takes its row locks in one global order, or
// two overlapping writers can each hold what the other wants and Postgres
// aborts one as a deadlock:
//   1. price_submissions rows (FOR UPDATE reads, status updates, and the
//      box-office corroborated unique-index entry those updates claim)
//   2. user_cred (awardPriceCred's upsert)
//   3. events (FOR NO KEY UPDATE pre-read, then the price update)
// FOR NO KEY UPDATE rather than FOR UPDATE on events: it still serializes
// price writers but does not block the KEY SHARE lock a concurrent
// foreign-key check (e.g. a dispute inserting a counter) takes on the event.
// Writers: admin/prices.ts (1, 2, 3), price-submission-confirms.ts (1, 3; no
// cred award), admin/contests.ts resolve challenger_wins (1, 2, 3) and
// parent_wins (1 only, no event lock).

import {
  db,
  events,
  notifications,
  userEvents,
  venues,
} from '@concert-crawl/db';
import { fanoutWatchNotification } from '@concert-crawl/push';
import type { Tier } from '@concert-crawl/types';
import type { DbExecutor } from './db-executor.js';
import { selectCurrentPriceRows } from './price-aggregation/load-price-by-tier.js';
import {
  blocksFromCurrentRows,
  lowestHeadline,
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
 * The event's current price rows, read through the writer's transaction so
 * its own uncommitted writes show. Call it once before the writes (for the
 * snapshot of the rows the writer touches) and once after the event lock.
 */
export const readEventPriceRows = (
  executor: DbExecutor,
  eventId: string,
): Promise<CurrentPriceRow[]> => selectCurrentPriceRows(executor, [eventId]);

export interface TierPriceDropInput {
  eventId: string;
  /** The tier the write changed. */
  tier: Tier;
  /** Current rows read before the writes; only `touchedIds` are used. */
  snapshot: readonly CurrentPriceRow[];
  /** Current rows read after the writes, under the event lock. */
  after: readonly CurrentPriceRow[];
  /** Every submission row this writer changed. */
  touchedIds: readonly string[];
}

/**
 * A real price drop: the changed tier already had a headline and it fell,
 * and the event's cheapest headline fell with it. The old and new prices
 * carried out are the cheapest headline before and after, the price every
 * list surface shows.
 *
 * "Before" is the after-read with this writer's own rows put back as they
 * were: rows another writer committed in between are in both reads, so only
 * this writer's change is measured. Equal prices are a corroboration, not a
 * drop.
 */
export const detectTierPriceDrop = ({
  eventId,
  tier,
  snapshot,
  after,
  touchedIds,
}: TierPriceDropInput): PriceDrop | undefined => {
  const touched = new Set(touchedIds);
  const before = [
    ...after.filter((row) => !touched.has(row.id)),
    ...snapshot.filter((row) => touched.has(row.id)),
  ];
  const blocksBefore = blocksFromCurrentRows(before).get(eventId) ?? [];
  const blocksAfter = blocksFromCurrentRows(after).get(eventId) ?? [];

  const tierBefore = blocksBefore.find((block) => block.tier === tier)?.headline
    ?.priceMin;
  const tierAfter = blocksAfter.find((block) => block.tier === tier)?.headline
    ?.priceMin;
  if (tierBefore === undefined || tierAfter === undefined) return undefined;
  if (!isStrictlyLowerNumeric(tierAfter, tierBefore)) return undefined;

  const lowestBefore = lowestHeadline(blocksBefore)?.priceMin;
  const lowestAfter = lowestHeadline(blocksAfter)?.priceMin;
  if (lowestBefore === undefined || lowestAfter === undefined) return undefined;
  if (!isStrictlyLowerNumeric(lowestAfter, lowestBefore)) return undefined;

  return { eventId, oldPriceMin: lowestBefore, newPriceMin: lowestAfter };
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
