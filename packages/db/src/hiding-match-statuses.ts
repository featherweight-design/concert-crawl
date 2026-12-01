import { sql } from 'drizzle-orm';
import { HIDING_MATCH_STATUSES } from '@concert-crawl/types';

// Defined in `@concert-crawl/types` so the web admin reads the same list.
export { HIDING_MATCH_STATUSES };

/**
 * `HIDING_MATCH_STATUSES` as a SQL value list, for raw `IN (...)` checks in
 * the db scripts, so they read the one list rather than repeat it.
 */
export const hidingMatchStatusesSql = sql.join(
  HIDING_MATCH_STATUSES.map((status) => sql`${status}`),
  sql`, `,
);
