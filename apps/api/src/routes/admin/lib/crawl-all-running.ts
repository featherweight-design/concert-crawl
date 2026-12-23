// The Crawl all under way, for Crawl runs' banner and its Stop button
// (`07/crawl-all-running`). POST /v1/admin/crawl writes a Crawl all's triggers
// in one statement, so they share one created_at and one triggered_by; two or
// more such rows are a Crawl all, as lib/crawl-batches.ts reads them.

import { and, eq, gte, inArray, lt, or, sql } from 'drizzle-orm';
import { crawlTriggers, db, venues } from '@concert-crawl/db';
import type { RunningCrawlAll } from '@concert-crawl/types';
import { STALE_PROCESSING_MS } from './crawl-trigger-progress.js';
import { actorTag } from './crawl-batches.js';

interface TriggerRow {
  id: string;
  status: (typeof crawlTriggers.$inferSelect)['status'];
  triggeredBy: string | null;
  createdAt: Date;
  updatedAt: Date;
  venueName: string | null;
}

/** Still waiting or being crawled; a claim gone stale is dead, not running. */
const isLive = (row: TriggerRow, now: Date): boolean =>
  row.status === 'pending' ||
  (row.status === 'processing' &&
    now.getTime() - row.updatedAt.getTime() < STALE_PROCESSING_MS);

const keyOf = (row: TriggerRow): string =>
  `run:${Math.floor(row.createdAt.getTime() / 1000)}:${actorTag(row.triggeredBy)}`;

/** One entry per Crawl all in the rows, oldest first. */
const crawlAllsIn = (rows: readonly TriggerRow[]): TriggerRow[][] => {
  const groups = new Map<string, TriggerRow[]>();
  for (const row of rows) {
    const key = `${row.createdAt.getTime()}:${row.triggeredBy ?? ''}`;
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }
  return [...groups.values()]
    .filter((group) => group.length > 1)
    .sort(
      (left, right) =>
        (left[0]?.createdAt.getTime() ?? 0) -
        (right[0]?.createdAt.getTime() ?? 0),
    );
};

const columnsOf = () => ({
  id: crawlTriggers.id,
  status: crawlTriggers.status,
  triggeredBy: crawlTriggers.triggeredBy,
  createdAt: crawlTriggers.createdAt,
  updatedAt: crawlTriggers.updatedAt,
  venueName: venues.name,
});

/**
 * The oldest Crawl all with venues still to go, or null. The crawler drains
 * oldest first, so that is the one it is on.
 */
export const readRunningCrawlAll = async (
  now: Date,
): Promise<RunningCrawlAll | null> => {
  const live = db
    .select({ createdAt: crawlTriggers.createdAt })
    .from(crawlTriggers)
    .where(
      or(
        eq(crawlTriggers.status, 'pending'),
        and(
          eq(crawlTriggers.status, 'processing'),
          gte(
            crawlTriggers.updatedAt,
            new Date(now.getTime() - STALE_PROCESSING_MS),
          ),
        ),
      ),
    );
  const rows = await db
    .select(columnsOf())
    .from(crawlTriggers)
    .leftJoin(venues, eq(venues.id, crawlTriggers.venueId))
    .where(inArray(crawlTriggers.createdAt, live));
  const group = crawlAllsIn(rows).find((candidate) =>
    candidate.some((row) => isLive(row, now)),
  );
  const first = group?.[0];
  if (group === undefined || first === undefined) return null;

  const waiting = group.filter((row) => row.status === 'pending').length;
  // One as a rule; two when two crawler runs overlap.
  const current = group.filter(
    (row) => row.status === 'processing' && isLive(row, now),
  );
  const skipped = group.filter((row) => row.status === 'skipped').length;
  const left = waiting + current.length;
  return {
    key: keyOf(first),
    total: group.length,
    done: group.length - left - skipped,
    waiting,
    skipped,
    venueName: current[0]?.venueName ?? null,
  };
};

export type StopCrawlAllResult =
  | { ok: true; skipped: number }
  | { ok: false; reason: 'not_found' | 'nothing_waiting' };

/**
 * Stop a Crawl all after the venue it is on: every trigger of it still waiting
 * becomes `skipped`, which the crawler never claims. The status is checked
 * again by the write itself, so a venue claimed in between is crawled and not
 * counted as skipped.
 */
export const stopCrawlAll = async (
  epoch: number,
  tag: string,
): Promise<StopCrawlAllResult> => {
  const from = new Date(epoch * 1000);
  const rows = await db
    .select(columnsOf())
    .from(crawlTriggers)
    .leftJoin(venues, eq(venues.id, crawlTriggers.venueId))
    .where(
      and(
        gte(crawlTriggers.createdAt, from),
        lt(crawlTriggers.createdAt, new Date(from.getTime() + 1000)),
      ),
    );
  const group = crawlAllsIn(rows).find(
    ([first]) => first !== undefined && actorTag(first.triggeredBy) === tag,
  );
  if (group === undefined) return { ok: false, reason: 'not_found' };
  const stopped = await db
    .update(crawlTriggers)
    .set({ status: 'skipped', updatedAt: sql`now()` })
    .where(
      and(
        inArray(
          crawlTriggers.id,
          group.map((row) => row.id),
        ),
        eq(crawlTriggers.status, 'pending'),
      ),
    )
    .returning({ id: crawlTriggers.id });
  return stopped.length === 0
    ? { ok: false, reason: 'nothing_waiting' }
    : { ok: true, skipped: stopped.length };
};
