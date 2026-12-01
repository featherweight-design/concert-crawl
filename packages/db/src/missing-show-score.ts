// packages/db/src/missing-show-score.ts
//
// How Missing a show? decides that a reported artist is a listed show (plan
// 2026-12-01-missing-show, decisions 3 and 4). One score and one threshold,
// read by the API's duplicate check on Send and by the crawl's end-of-run
// matcher that moves a report to Done by itself, so the two never disagree.

import { sql, type SQL } from 'drizzle-orm';
import { events } from './schema/index.js';

/**
 * How alike (pg_trgm `similarity`, 0 to 1) a reported artist and a listed
 * name must be to count as the same show. One constant, to tune on staging
 * data. 0.5 takes "Phoebe Bridgers" against "phoebe bridgers & friends" and
 * leaves two different bands that share a word apart.
 */
export const MISSING_SHOW_MATCH_THRESHOLD = 0.5;

/**
 * The best match on an `events` row for an already canonicalized reported
 * name: the canonical headliner, then every billed name (headliners and
 * support), each compared on its own.
 */
export const missingShowScore = (
  reported: string,
): SQL<number> => sql<number>`greatest(
    similarity(${events.canonicalArtist}, ${reported}),
    coalesce((
      select max(similarity(name, ${reported}))
      from unnest(
        coalesce(${events.canonicalHeadliners}, '{}'::text[])
        || coalesce(${events.canonicalSupporting}, '{}'::text[])
      ) as name
    ), 0)
  )`;
