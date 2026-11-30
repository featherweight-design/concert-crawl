// apps/api/src/lib/venue-visibility.ts
//
// Which venues' shows a signed-in person's own lists may still draw. The event
// page 404s a show at a venue that is not active, so an upcoming row there is a
// link to nothing. A past night is the person's own record, which deactivation
// alone keeps (#1299); only the admin removal action (`removed_at`, a venue
// that asked us to take its data down) takes it away, as it does on artist
// pages and search (`past-shows.ts`).

import { type SQL, and, eq, gte, isNull, lt, sql } from 'drizzle-orm';
import { events, venues } from '@concert-crawl/db';

/** An upcoming show's venue must be active, the rule the event page applies. */
export const venueIsActive = (): SQL => eq(venues.active, true);

/**
 * One predicate for a list that holds both tenses (Concerts, a crew's shows):
 * an upcoming show needs an active venue, a past one only a venue that was not
 * removed. `today` is the caller's own boundary, so the split agrees with the
 * list's own upcoming and past halves.
 */
export const venueShowsVisible = (today: SQL | string): SQL =>
  sql`(${and(gte(events.date, today), venueIsActive())} OR ${and(
    lt(events.date, today),
    isNull(venues.removedAt),
  )})`;
