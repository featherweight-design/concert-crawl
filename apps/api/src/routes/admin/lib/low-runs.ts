// Which crawl runs are low: a successful run that found far fewer shows than
// the venue usually lists. The rule and its thresholds are in crawler-core
// (`evaluateLowRun`); this reads each run's baseline for it.

import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { crawlRuns, db } from '@concert-crawl/db';
import {
  LOW_BASELINE_RUN_COUNT,
  evaluateLowRun,
  type LowRunReading,
} from '@concert-crawl/crawler-core/triage-conditions';
import type { CrawlStatus } from '@concert-crawl/types';

const baselineRowsSchema = z.array(
  z.object({ id: z.string(), previous: z.array(z.number()).nullable() }),
);

const NOT_LOW: LowRunReading = { low: false, usual: null };

/**
 * Each given run against its venue's usual, by run id. A run's baseline is the
 * successful runs before it, never a test re-crawl, so an old run is judged
 * against what was usual then.
 */
export const readingsAgainstUsual = async (
  read: readonly { id: string; eventsFound: number }[],
): Promise<Map<string, LowRunReading>> => {
  if (read.length === 0) return new Map();
  const ids = sql.join(
    read.map((run) => sql`${run.id}::uuid`),
    sql`, `,
  );
  const rows = baselineRowsSchema.parse(
    Array.from(
      await db.execute(sql`
        SELECT cr.id,
               (SELECT array_agg(before.events_found ORDER BY before.created_at DESC)
                FROM (
                  SELECT prior.events_found, prior.created_at
                  FROM ${crawlRuns} prior
                  WHERE prior.venue_id = cr.venue_id
                    AND prior.status = 'success'
                    AND prior.trial = false
                    AND prior.created_at < cr.created_at
                  ORDER BY prior.created_at DESC
                  LIMIT ${LOW_BASELINE_RUN_COUNT}
                ) before) AS previous
        FROM ${crawlRuns} cr
        WHERE cr.id IN (${ids})
      `),
    ),
  );
  const previousOf = new Map(rows.map((row) => [row.id, row.previous ?? []]));
  return new Map(
    read.map((run) => [
      run.id,
      evaluateLowRun(run.eventsFound, previousOf.get(run.id) ?? []),
    ]),
  );
};

/**
 * Each run's reading, by run id. Only a successful run is marked low, so the
 * rest are absent and `readingOf` answers for them.
 */
export const lowReadingsOf = (
  runs: readonly { id: string; status: CrawlStatus; eventsFound: number }[],
): Promise<Map<string, LowRunReading>> =>
  readingsAgainstUsual(runs.filter((run) => run.status === 'success'));

export const readingOf = (
  readings: ReadonlyMap<string, LowRunReading>,
  runId: string,
): LowRunReading => readings.get(runId) ?? NOT_LOW;
