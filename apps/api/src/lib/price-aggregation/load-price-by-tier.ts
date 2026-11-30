import { db, priceSubmissions } from '@concert-crawl/db';
import { and, inArray } from 'drizzle-orm';
import type { TierPriceBlock } from '@concert-crawl/types';
import { blocksFromCurrentRows } from './build-price-by-tier.js';
import type { DbExecutor } from '../db-executor.js';
import { currentPriceCondition, underCheckSql } from '../price-check.js';

/**
 * Every current price row for these events: corroborated, or under an open
 * price check. `executor` lets a price writer read its own uncommitted writes
 * inside its transaction (see lib/price-drop.ts).
 */
export function selectCurrentPriceRows(
  executor: DbExecutor,
  eventIds: string[],
  /** Narrow to these submission rows (a writer's own touched rows). */
  onlyIds?: readonly string[],
) {
  return executor
    .select({
      id: priceSubmissions.id,
      eventId: priceSubmissions.eventId,
      tier: priceSubmissions.tier,
      priceMin: priceSubmissions.priceMin,
      priceMax: priceSubmissions.priceMax,
      vendor: priceSubmissions.vendor,
      sourceCategory: priceSubmissions.sourceCategory,
      howFound: priceSubmissions.howFound,
      userId: priceSubmissions.userId,
      createdAt: priceSubmissions.createdAt,
      updatedAt: priceSubmissions.updatedAt,
      lastSeenAt: priceSubmissions.lastSeenAt,
      corroborationCount: priceSubmissions.corroborationCount,
      contested: underCheckSql(),
    })
    .from(priceSubmissions)
    .where(
      and(
        inArray(priceSubmissions.eventId, eventIds),
        onlyIds === undefined
          ? undefined
          : inArray(priceSubmissions.id, [...onlyIds]),
        currentPriceCondition(),
      ),
    );
}

/**
 * The single query behind every list surface that shows a price.
 *
 * Every caller that needs "the price for these events" goes through here so
 * the selection rule lives in exactly one place. See #1365 for what happened
 * when it didn't.
 *
 * A price under an open price check is still the current price (B+ B9): its
 * row is `disputed` while fans' updates wait, and it keeps leading its tier
 * on Browse, the artist page and digests until the check is decided, unless
 * a live price in the same tier outranks it. Same rule as the event page.
 */
export async function loadPriceByTierByEventId(
  eventIds: string[],
  options: {
    /**
     * Read every row as this event's: the price the kept row shows after a
     * merge moves the other row's submissions onto it (the merge preview).
     */
    mergeInto?: string;
  } = {},
): Promise<Map<string, TierPriceBlock[]>> {
  if (eventIds.length === 0) return new Map();

  const rows = await selectCurrentPriceRows(db, eventIds);

  const { mergeInto } = options;
  const owned =
    mergeInto === undefined
      ? rows
      : rows.map((row) => ({ ...row, eventId: mergeInto }));
  return blocksFromCurrentRows(owned);
}
