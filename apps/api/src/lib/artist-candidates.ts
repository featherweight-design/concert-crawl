// apps/api/src/lib/artist-candidates.ts
//
// Spotify's developer terms allow only temporary storage of its content. The
// match job snapshots each search onto `artists.spotifyCandidates`, and a
// settled row is never searched again, so without a ceiling that snapshot
// would be read forever. This is the same rule as lib/artist-photo.ts: every
// API reader selects this in place of the raw column, and a snapshot older
// than CANDIDATES_MAX_AGE_DAYS reads as absent. The admin picker then searches
// Spotify again, and genres read as unknown.

import { sql, type SQL } from 'drizzle-orm';
import { artists, type SpotifyCandidateSnapshot } from '@concert-crawl/db';
import { PHOTO_MAX_AGE_DAYS } from './artist-photo.js';

/** A saved Spotify search older than this is treated as absent. */
export const CANDIDATES_MAX_AGE_DAYS = PHOTO_MAX_AGE_DAYS;

// Built on call, not at module load, for the reason given in artist-photo.ts.
// A NULL `spotify_candidates_fetched_at` has no known age, so it is absent too:
// unlike a photo, nothing re-stamps such a row.
export const servableSpotifyCandidates = (): SQL<
  SpotifyCandidateSnapshot[] | null
> =>
  sql<
    SpotifyCandidateSnapshot[] | null
  >`CASE WHEN ${artists.spotifyCandidatesFetchedAt} > now() - ${CANDIDATES_MAX_AGE_DAYS} * interval '1 day' THEN ${artists.spotifyCandidates} END`;
