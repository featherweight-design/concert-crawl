// packages/crawler-core/src/lib/missing-show-resolve.ts
//
// Done by itself (plan 2026-12-01-missing-show, decision 4). At the end of a
// venue's crawl, each open Missing a show? report at that venue is compared to
// the events this crawl just inserted. A match moves the report to Done with
// no admin (`resolvedBy` NULL) and stores the event and the crawl time in
// `metadata.listedByCrawl`, which the admin panel reads as "The Dec 1 crawl
// listed it". The fan is not told.
//
// It reads and writes only our own rows. It never fetches the fan's link and
// never queues a crawl (`missing-show-resolve.test.ts` holds that to the
// imports), so a report can never point the crawler at a host the fan chose.

import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  db,
  events,
  feedback,
  MISSING_SHOW_MATCH_THRESHOLD,
  missingShowScore,
} from '@concert-crawl/db';
import { listedOrDelisted } from '@concert-crawl/db/upcoming-events';
import { reportFailure } from '@concert-crawl/logger';
import { canonicalizeArtist } from '@concert-crawl/types';
import { recordSystemAction } from './system-audit.js';

/** Statuses still under To read; Done is `issue_opened`, `resolved` or `archived`. */
const OPEN_STATUSES = ['unread', 'read', 'flagged'] as const;

/** `metadata.show` as POST /v1/feedback stores it; a row that fails is skipped. */
const storedShowSchema = z.object({
  venueId: z.string(),
  artist: z.string(),
  eventDate: z.string(),
});

const reportSchema = z.object({ show: storedShowSchema });

export interface MissingShowResolveResult {
  /** Open reports at the venue for a date the crawl inserted a show on. */
  open: number;
  resolved: number;
}

/** The inserted, listed event at that date that best matches the reported artist. */
const matchInserted = async (
  venueId: string,
  insertedEventIds: string[],
  artist: string,
  eventDate: string,
): Promise<string | null> => {
  const reported = canonicalizeArtist(artist);
  if (reported.length === 0) return null;
  const score = missingShowScore(reported);
  const [match] = await db
    .select({ id: events.id })
    .from(events)
    .where(
      and(
        inArray(events.id, insertedEventIds),
        eq(events.venueId, venueId),
        eq(events.date, eventDate),
        eq(events.hiddenFromConsumer, false),
        listedOrDelisted(),
        sql`${score} >= ${MISSING_SHOW_MATCH_THRESHOLD}`,
      ),
    )
    .orderBy(desc(score))
    .limit(1);
  return match?.id ?? null;
};

/**
 * Moves one open report to Done when an inserted event answers it, with its
 * system audit row. True when this call moved it.
 */
const resolveOne = async (
  report: { id: string; status: string },
  show: z.infer<typeof storedShowSchema>,
  insertedEventIds: string[],
  crawledAt: Date,
): Promise<boolean> => {
  const eventId = await matchInserted(
    show.venueId,
    insertedEventIds,
    show.artist,
    show.eventDate,
  );
  if (eventId === null) return false;

  const listedByCrawl = {
    eventId,
    crawledAt: crawledAt.toISOString(),
  };
  // Guarded on the status: an admin who moved it meanwhile wins.
  const [row] = await db
    .update(feedback)
    .set({
      status: 'resolved',
      resolvedAt: crawledAt,
      resolvedBy: null,
      metadata: sql`coalesce(${feedback.metadata}, '{}'::jsonb) || ${JSON.stringify({ listedByCrawl })}::jsonb`,
    })
    .where(
      and(
        eq(feedback.id, report.id),
        inArray(feedback.status, [...OPEN_STATUSES]),
      ),
    )
    .returning({ id: feedback.id });
  if (!row) return false;
  await recordSystemAction({
    action: 'feedback.update',
    targetId: report.id,
    metadata: {
      status: { from: report.status, to: 'resolved' },
      resolved: 'resolved',
      listedByCrawl,
    },
  });
  return true;
};

/**
 * Moves each open report at `venueId` that a just-inserted event answers to
 * Done by itself. Best effort: a failure is reported and never fails the crawl
 * that called it.
 */
export async function resolveMissingShows({
  venueId,
  insertedEventIds,
  crawledAt,
}: {
  venueId: string;
  insertedEventIds: string[];
  crawledAt: Date;
}): Promise<MissingShowResolveResult> {
  const result: MissingShowResolveResult = { open: 0, resolved: 0 };
  try {
    // Only a report for a date this crawl inserted a show on can match, so
    // the dates bound the read: a stale report for another night is never
    // loaded or scored.
    const dates =
      insertedEventIds.length > 0
        ? (
            await db
              .selectDistinct({ date: events.date })
              .from(events)
              .where(inArray(events.id, insertedEventIds))
          ).map((row) => row.date)
        : [];
    if (dates.length > 0) {
      // `metadata ? 'show'` lets the planner use the partial index from 0137.
      const reports = await db
        .select({
          id: feedback.id,
          status: feedback.status,
          metadata: feedback.metadata,
        })
        .from(feedback)
        .where(
          and(
            eq(feedback.category, 'missing_show'),
            inArray(feedback.status, [...OPEN_STATUSES]),
            sql`${feedback.metadata} ? 'show'`,
            sql`${feedback.metadata} -> 'show' ->> 'venueId' = ${venueId}`,
            inArray(sql`${feedback.metadata} -> 'show' ->> 'eventDate'`, dates),
          ),
        );
      result.open = reports.length;

      for (const report of reports) {
        const show = reportSchema.safeParse(report.metadata).data?.show;
        if (!show) continue;
        // One report's failure is reported and never stops the rest.
        try {
          if (await resolveOne(report, show, insertedEventIds, crawledAt))
            result.resolved += 1;
        } catch (err) {
          reportFailure({
            event: 'crawl.missing_show_resolve_failed',
            severity: 'warn',
            venueId,
            feedbackId: report.id,
            error: String(err),
          });
        }
      }
    }
  } catch (err) {
    reportFailure({
      event: 'crawl.missing_show_resolve_failed',
      severity: 'warn',
      venueId,
      error: String(err),
    });
  }
  console.log(
    JSON.stringify({
      event: 'crawl.missing_show_match',
      venueId,
      inserted: insertedEventIds.length,
      ...result,
    }),
  );
  return result;
}
