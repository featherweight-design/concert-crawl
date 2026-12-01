import { sql } from 'drizzle-orm';
import {
  boolean,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

/**
 * A Spotify search hit, snapshotted at match time into
 * `artists.spotifyCandidates`.
 *
 * `genres` is `null` when the snapshot has not been genre-hydrated: `/search`
 * returns simplified artist objects that always carry an empty genre list, and
 * the real list needs a second call the match job deliberately does not make.
 * `null` therefore means "unknown" and `[]` means "Spotify lists none" — the
 * picker needs to tell those apart to know whether hydrating is worth a call.
 */
export type SpotifyCandidateSnapshot = {
  id: string;
  name: string;
  imageUrl: string | null;
  genres: string[] | null;
  spotifyUrl: string | null;
};

/**
 * Fruitless searches a row gets before the match job stops asking.
 *
 * Three because the retry cadence is the expensive part, not the count: each
 * attempt is weeks apart, so three spans months of Spotify catalogue churn.
 * Past that the answer is stable, and the daily quota is better spent on rows
 * nobody has looked at yet.
 *
 * Lives beside the column rather than in `apps/api` because the MusicBrainz
 * tiebreaker in `packages/db/src/scripts` also spends this budget, and two
 * copies of the number is the same parity trap that produced the Ø/ø incident.
 */
export const MATCH_ATTEMPT_LIMIT = 3;

/**
 * The human verdicts that say "there is no act here": Not an artist, and
 * Series (a recurring night). Each hides the row from every public artist
 * surface, the match job never picks it up again, and the reaper and the MBID
 * backfill leave it alone. Only "It's an artist" lifts one.
 */
export const HIDING_MATCH_STATUSES = ['not_an_artist', 'series'] as const;

/**
 * `HIDING_MATCH_STATUSES` as a SQL value list, for raw `IN (...)` checks in
 * the db scripts, so they read the one list rather than repeat it.
 */
export const hidingMatchStatusesSql = sql.join(
  HIDING_MATCH_STATUSES.map((status) => sql`${status}`),
  sql`, `,
);

/**
 * Where an artist sits in the Spotify identity-match lifecycle (#1115).
 *
 * `ambiguous` is a human queue, not an error: more than one Spotify artist
 * matched the canonical name exactly, and guessing would put the wrong
 * press photo on a public page.
 *
 * The first four all answer the same question — how confident is the Spotify
 * match? `not_an_artist` answers a different one: there is nothing here to
 * match. It is set by a human and never by the match job, and it is sticky,
 * because a row that keeps returning to the queue is the whole problem it
 * solves. `series` is the same kind of human verdict for a recurring night
 * (a bingo, a weekly swing dance): sticky, hidden from every public artist
 * surface, and lifted only by "It's an artist".
 */
export const artistMatchStatusEnum = pgEnum('artist_match_status', [
  'unmatched', // never attempted
  'matched', // confidence cleared the bar, spotifyArtistId is trustworthy
  'ambiguous', // candidates found, none cleared the bar — needs a human
  'no_match', // searched, nothing plausible
  'not_an_artist', // a human confirmed there is no act here to match
  'series', // a human ruled it a recurring night (bingo, swing night), not an act
]);

/**
 * Projection table giving every artist a stable, URL-safe identity (#1115).
 *
 * This is a PROJECTION, not a source of truth: `events.canonical_artist` and
 * `events.canonical_supporting` remain the join surface, and rows here are
 * derived from them by `backfillArtists` and by the crawler write-through.
 * Nothing references it by foreign key, so a missing row degrades to "no
 * artist page" rather than to a broken event.
 *
 * `slug` is derived by `artistSlug()` (packages/types/src/artist-slug.ts) with
 * collisions resolved at write time — deliberately NOT a Postgres generated
 * column. SQL↔JS canonicalization parity has already produced a production
 * bug here (the Ø/ø incident); one JS implementation is the fix.
 */
export const artists = pgTable(
  'artists',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** Display name — the most-seen raw spelling across events. */
    name: text('name').notNull(),
    /** Join key against events.canonical_artist / events.canonical_supporting. Unique. */
    canonicalName: text('canonical_name').notNull(),
    /** URL identity. Unique. Derived by artistSlug(), collisions resolved at write. */
    slug: text('slug').notNull(),
    spotifyArtistId: text('spotify_artist_id'),
    matchStatus: artistMatchStatusEnum('match_status')
      .notNull()
      .default('unmatched'),
    /** 0..1. Null until a match is attempted. */
    matchConfidence: numeric('match_confidence', { precision: 4, scale: 3 }),
    /** Cached Spotify image URL. May be a signed URL that expires — the UI must onError-swap. */
    photoUrl: text('photo_url'),
    photoFetchedAt: timestamp('photo_fetched_at', { withTimezone: true }),
    /**
     * Admin kill switch for a row that doesn't name a performer (#1342) — a
     * festival ticket package, a benefit bill. Every public surface excludes
     * hidden rows; nothing in the match pipeline reads it, so the row keeps
     * being worked and an unhide needs no repair.
     *
     * Not a delete: the projection is insert-only and would recreate the row
     * from its events on the next crawl.
     */
    hidden: boolean('hidden').notNull().default(false),
    matchCheckedAt: timestamp('match_checked_at', { withTimezone: true }),
    /**
     * Consecutive fruitless match attempts. Reset to 0 whenever a search
     * resolves or a human settles the row by hand.
     *
     * Deliberately a counter beside `matchStatus` rather than an `exhausted`
     * member of it. Exhaustion answers "have we stopped asking", which is a
     * different question from the verdict — and an enum value would overwrite
     * that verdict, losing whether the row still has candidates a human could
     * pick from. Same reasoning as `hidden` above.
     *
     * Nothing derives visibility from this: an exhausted row keeps its public
     * artist page and simply stops consuming the match job's daily quota.
     */
    matchAttempts: integer('match_attempts').notNull().default(0),
    /**
     * Set while the current match came from the best-effort rule
     * (`pickBestEffortCandidate`) rather than the matcher's exact answer or a
     * human pick, so admin can find and correct it (the admin tab is the
     * plan's PR 3). Any admin write to the
     * match clears it: a human answer replaces the rule's.
     */
    autoMatchedAt: timestamp('auto_matched_at', { withTimezone: true }),
    /**
     * Set when an admin sets `name` by hand. A locked name is the admin's
     * answer, so the automatic name repair (`repair-artist-names`, Spotify
     * respell included) never rewrites it. Null hands the name back to the
     * repair.
     */
    nameLockedAt: timestamp('name_locked_at', { withTimezone: true }),
    /**
     * What Spotify returned the last time this row was searched.
     *
     * Written on every verdict, not just the unresolved ones: the picker is
     * also how an admin corrects a wrong `matched` row, and a scoped write
     * would leave a stale list behind whenever a row changes status. One
     * invariant holds instead — this is what the last search returned. The
     * search is already paid for by the match job, so snapshotting it is free;
     * without it the picker re-runs that same search against the quota
     * MATCH_BATCH_SIZE exists to ration.
     *
     * Deliberately a cache, not a source of truth. It goes stale the moment an
     * artist edits their Spotify profile, so the picker offers an explicit
     * refresh. The one thing resolved from it is the best-effort pick
     * (`autoMatchedAt`), which admin can find and undo.
     */
    spotifyCandidates:
      jsonb('spotify_candidates').$type<SpotifyCandidateSnapshot[]>(),
    spotifyCandidatesFetchedAt: timestamp('spotify_candidates_fetched_at', {
      withTimezone: true,
    }),
    /**
     * The MusicBrainz identity (`mb_artists.mbid`) this row is, when known
     * (artist-search plan, decision 4). Null until the MBID backfill or a
     * follow by MBID sets it. A plain value rather than a foreign key, because
     * the weekly MusicBrainz reload replaces `mb_artists` wholesale.
     */
    mbid: uuid('mbid'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    canonicalNameIdx: uniqueIndex('artists_canonical_name_idx').on(
      table.canonicalName,
    ),
    slugIdx: uniqueIndex('artists_slug_idx').on(table.slug),
    // The admin match-review queue scans by status.
    matchStatusIdx: index('artists_match_status_idx').on(table.matchStatus),
    // Partial: every row from before 0128 is null, and two rows may not claim
    // one MusicBrainz act.
    mbidIdx: uniqueIndex('artists_mbid_idx')
      .on(table.mbid)
      .where(sql`mbid IS NOT NULL`),
  }),
);
