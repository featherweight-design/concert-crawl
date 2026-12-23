import { sql } from 'drizzle-orm';
import { hidingMatchStatusesSql } from './hiding-match-statuses.js';

/**
 * True when the `user_artist_follows` row in scope still counts: no human has
 * ruled its name a recurring Series or Not an artist. Such a name can't be
 * followed any more, so a follow made before the ruling must stop marking
 * rows, filtering the calendar, watching new nights and sending alerts.
 *
 * The follow is kept, not deleted, so "It's an artist" brings it back. A name
 * with no `artists` row, or one hidden for another reason, still counts.
 *
 * Raw table names, as in `heldByMbidFollow`: every caller reads the unaliased
 * `user_artist_follows` table.
 */
export const followCounts = sql`NOT EXISTS (
  SELECT 1 FROM artists ruled
  WHERE ruled.canonical_name = user_artist_follows.canonical_name
    AND ruled.match_status IN (${hidingMatchStatusesSql})
)`;
