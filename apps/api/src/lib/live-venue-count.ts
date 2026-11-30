import { count, eq } from 'drizzle-orm';
import { db, venues } from '@concert-crawl/db';

// How many venues the site lists: `active` is the switch every public venue
// read uses (venues-public.ts, the sitemap), so the invite's "N Denver
// venues" never counts a hidden, removed or draft venue.
export async function countLiveVenues(): Promise<number> {
  const [row] = await db
    .select({ total: count() })
    .from(venues)
    .where(eq(venues.active, true));
  return row?.total ?? 0;
}
