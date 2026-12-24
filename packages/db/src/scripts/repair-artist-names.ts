/**
 * Rewrites `artists.name` where the event billing already contradicts it.
 *
 * The projection is insert-only: `backfillArtists` writes with
 * `onConflictDoNothing`, so the display name a row was born with is the display
 * name it keeps. That was fine while the only writer was the backfill, but the
 * derivation ladder has since learned to split a title into `canonical_artist`
 * plus `canonical_headliners`, and rows created before it landed carry a `name`
 * taken from the whole title — `Dogstar: ALL IN NOW TOUR`, `Baby Keem - The
 * Ca$ino Tour`. Their `canonical_name` is already correct (`dogstar`,
 * `baby keem`); only the string a human reads is stale.
 *
 * So this is not a new naming rule. It is the backfill's own pairing — a raw
 * headliner that folds to the canonical name, or `headliners[1]` on a single-act
 * bill — applied to the rows the conflict-do-nothing insert could never revise.
 * The pairing covers co-headline bills too: `Clipse & J.I.D` was the primary
 * act's name on a bill billing `Clipse` and `J.I.D` separately.
 *
 * `canonical_name` is deliberately NOT touched. It is uniquely indexed and is
 * the join key against `events`, and `slug` is derived from it, so rewriting it
 * would risk a collision and break a live `/artists/:slug` URL. Every candidate
 * here already has the canonical name it should have; the repair is cosmetic by
 * construction, which is also why it cannot change any match outcome — the
 * Spotify search reads `canonical_name`.
 *
 * Spelling comes from Spotify where it can. A row matched to a Spotify
 * artist takes that artist's own spelling (`MVTANT`, `bbno$`, `J.I.D`),
 * because the act styled it and a venue's shift key did not. The billing
 * still decides WHICH name the row should have (that is what proves a
 * shorten), and Spotify decides how it is spelled: its casing, accents and
 * spacing. A row with no Spotify name, or a billing that names the act
 * differently from Spotify, falls back to the billing-case rules below. A
 * matched row whose saved search has been cleared is shortened, never re-cased.
 *
 * A name an admin set by hand (`name_locked_at`, set by the admin rename
 * route) is never rewritten, Spotify's spelling included: the admin has
 * already answered the question this repair asks.
 *
 * A separate concern this does NOT address: a row whose *canonical* name is
 * itself a tour title (`dogstar: all in now tour`) exists as its own artist
 * beside the real one. Those are unreferenced and belong to the reaper, not
 * here — see `prune-artists`.
 */

import { sql } from 'drizzle-orm';
import type { Database } from '../client.js';
import { foldedArtistName } from './artist-name-fold.js';

export interface RepairArtistNamesOptions {
  /**
   * Re-case a matched act from its billing even though its saved Spotify
   * spelling was cleared. An act styled in lowercase (`bbno$`) takes the venue's
   * casing, so this is a person's call, off by default.
   */
  trustBilledCase?: boolean;
  /** Leave every shorten out: `Milk & Bone` billed beside `Milk` is not `Milk`. */
  recaseOnly?: boolean;
}

export interface RepairArtistNamesResult {
  /** Rows whose billing contradicts their stored name, as of the read. */
  candidates: number;
  /**
   * Rows actually rewritten. Zero on a dry run. The write re-derives the
   * predicate rather than replaying the ids it read, so a concurrent crawl can
   * leave this below `candidates`.
   */
  repaired: number;
  /** Up to `sampleSize` candidates (25 by default), for reading before an apply run. */
  sample: {
    slug: string;
    from: string;
    to: string;
    kind: RepairKind;
    /** Whether `to` is Spotify's spelling rather than the venue's billing. */
    source: NameSource;
  }[];
  /** Candidates by repair kind, so an apply decision can weigh the two classes separately. */
  byKind: Record<string, number>;
}

/**
 * `recase` is a pure casing disagreement; `shorten` strips a trailing tour or
 * support billing. Reported separately because they carry different risk: a
 * shorten is corroborated by the venue naming the act on its own, while a
 * recase is only ever as good as the venue's shift key.
 */
type RepairKind = 'recase' | 'shorten';

type NameSource = 'spotify' | 'billing';

interface RepairRow extends Record<string, unknown> {
  id: string;
  slug: string;
  current_name: string;
  repaired_name: string;
  kind: RepairKind;
  source: NameSource;
}

const SAMPLE_SIZE = 25;

/**
 * The event's own spelling of this artist, paired by value rather than by
 * position: `canonical_headliners` is deduped and sorted, so it is NOT aligned
 * with the raw `headliners` array.
 *
 * Two pairings, the backfill's own. On a single-act bill there is no ordering
 * to get wrong, so its one distinct raw value is the spelling (distinct, because
 * `headliners` is not deduped: `['Kokoroko', 'Kokoroko']` is still one act). On any bill, a raw headliner that folds to exactly the
 * canonical name by case, accents and whitespace alone is that act's spelling, which is
 * what reaches each act on a co-headline bill. The fold has no separator split,
 * so it never pairs a name with a different act's billing. A support act is
 * reached the same way, from `supporting_artists`: until it headlined, its
 * lowercase canonical fallback was the only name it ever had.
 */
const BILLINGS = sql`
  SELECT min(btrim(raw.value)) AS billed_name
  FROM unnest(events.headliners) AS raw(value)
  WHERE events.canonical_headliners = ARRAY[artists.canonical_name]
    AND btrim(raw.value) <> ''
  HAVING count(DISTINCT btrim(raw.value)) = 1
  UNION
  SELECT btrim(raw.value)
  FROM unnest(events.headliners || events.supporting_artists) AS raw(value)
  WHERE ${foldedArtistName('raw.value')} = artists.canonical_name
`;

/**
 * `true` when the stored name is the billed name with a suffix on the end.
 *
 * `left(...) = ...` rather than `LIKE billed || '%'` because the billing is raw
 * venue data: `Just_Graham` carries a LIKE wildcard and would match names it
 * has no business matching. A plain prefix comparison has no pattern language
 * to escape. Same reasoning as `strpos` in `prune-artists`.
 */
const NAME_EXTENDS_BILLING = sql`
  left(lower(artists.name), length(lower(billing.billed_name)))
    = lower(billing.billed_name)
`;

/**
 * A row still named by its canonical fallback (`beyonce`) takes the billing
 * that folds to exactly that canonical (`Beyoncé`): the fold proves it is the
 * same name with its accents and casing restored, never a longer one.
 */
const RESTORES_FALLBACK_NAME = sql`
  artists.name = artists.canonical_name
  AND ${foldedArtistName('billing.billed_name')} = artists.canonical_name
`;

/** A pure casing change, or a fallback name getting its accents back. */
const IS_RECASE = sql`
  (lower(billing.billed_name) = lower(artists.name) OR ${RESTORES_FALLBACK_NAME})
`;

/**
 * The casing changes the billing fallback refuses. Only a lowercase name is
 * ever re-cased from a billing: it is the canonical fallback and holds no
 * casing worth keeping, so `j.i.d` still becomes `J.I.D`. Any other name was
 * cased by someone. A name that mixes cases (`Book of Love`, `Rezz`) is no
 * worse evidence than a venue's `Book Of Love`, and an all-caps name
 * (`SIIXNIGHTS`, `HAM`) is as likely the act's styling as a venue shouting,
 * so with no Spotify spelling to settle it the caps stay. (This reverses the
 * earlier rule that let `CHIEF KEEF` take a mixed-case billing.)
 *
 * A pure recase only. A shorten still takes a single-case billing: stripping
 * `Dogstar: ALL IN NOW TOUR` to `DOGSTAR` loses casing but removes the tour
 * title, which is the worse error.
 */
const REFUSED_RECASE = sql`
  billing.billed_name <> artists.name
  AND lower(billing.billed_name) = lower(artists.name)
  AND artists.name <> lower(artists.name)
`;

/**
 * The safety property: the repair only ever shortens or re-cases, never
 * lengthens.
 *
 * A longer name is how the bad rows were made in the first place, so adopting
 * one would be the bug rather than the fix. Anything that is neither a pure
 * casing change nor a suffix strip — a genuinely different spelling, an
 * abbreviation — is left for a human. A co-headliner folded into the name
 * (`Clipse & J.I.D`) is a suffix strip, so it is repaired. The
 * cost of skipping one is a name that stays slightly wrong; the cost of taking
 * one is a name that gets actively worse.
 */
const CORROBORATED = sql`
  (${IS_RECASE} OR ${NAME_EXTENDS_BILLING})
  AND NOT (${REFUSED_RECASE})
`;

/**
 * Spotify's own spelling of a matched artist: the snapshot candidate whose id
 * is the row's `spotify_artist_id`. The match job writes that snapshot on every
 * search, so a recently matched row carries it. No row for an artist that
 * is not `matched` (an ambiguous or no-match row's candidates are not this
 * act), nor for a matched row whose snapshot is gone: the match job clears
 * snapshots past 30 days, and the oldest matches never had one. Those rows are
 * held by SPELLING_UNKNOWN below.
 *
 * One row per artist, folded once here rather than once per event and billing
 * in the main query.
 */
const SPOTIFY_NAMES = sql`
  SELECT artists.id AS artist_id, spotify.spotify_name,
    ${foldedArtistName('spotify.spotify_name')} AS spotify_folded
  FROM artists
  CROSS JOIN LATERAL (
    SELECT btrim(candidate.value->>'name') AS spotify_name
    FROM jsonb_array_elements(
      CASE WHEN jsonb_typeof(artists.spotify_candidates) = 'array'
        THEN artists.spotify_candidates
        ELSE '[]'::jsonb
      END
    ) WITH ORDINALITY AS candidate(value, position)
    WHERE candidate.value->>'id' = artists.spotify_artist_id
      AND btrim(coalesce(candidate.value->>'name', '')) <> ''
    -- Snapshot order, so a repeated id always resolves the same way.
    ORDER BY candidate.position
    LIMIT 1
  ) AS spotify
  WHERE artists.match_status = 'matched'
`;

/**
 * The billing names the act Spotify names, up to case, accents and spacing,
 * so the row takes Spotify's spelling of it. A billing that names the act
 * differently (`Beatles` beside Spotify's `The Beatles`) is not Spotify's
 * evidence, and falls back to the billing rules.
 */
const USES_SPOTIFY = sql`
  spotify.spotify_folded = ${foldedArtistName('billing.billed_name')}
`;

/** Spotify's spelling is the stored name respelled, rather than a shorter one. */
const SPOTIFY_RESPELLS_NAME = sql`
  spotify.spotify_folded = ${foldedArtistName('artists.name')}
`;

/**
 * A matched row with no snapshot: Spotify has a spelling for this act, but we
 * no longer hold it. Its lowercase name may be that spelling (`bbno$`) rather
 * than the canonical fallback, so a billing may shorten it but not re-case it.
 */
const SPELLING_UNKNOWN = sql`
  artists.match_status = 'matched' AND artists.spotify_candidates IS NULL
`;

/**
 * Which billings a row may take.
 *
 * On the Spotify path, the stored name must be Spotify's name respelled, or
 * extend the billing (a shorten). None of the billing-case refusals apply:
 * Spotify is the act's own styling, so `MVTANT` stays shouting, `bbno$` stays
 * lowercase, a mixed-case `Book Of Love` becomes Spotify's `Book of Love`, and
 * `Sigur Ros` gets Spotify's accent.
 *
 * Otherwise the billing rules decide, refusals included, and a row whose
 * Spotify spelling has been cleared is re-cased only when `trustBilledCase`
 * says so, and then never from a shouted billing, which carries no casing.
 */
const eligible = (trustBilledCase: boolean) => sql`
  -- A name an admin set by hand is their answer, Spotify's spelling included.
  artists.name_locked_at IS NULL
  AND CASE
    WHEN ${USES_SPOTIFY} THEN
      ${SPOTIFY_RESPELLS_NAME} OR ${NAME_EXTENDS_BILLING}
    ELSE ${CORROBORATED} AND NOT (${SPELLING_UNKNOWN} AND ${IS_RECASE}
      ${trustBilledCase ? sql`AND billing.billed_name = upper(billing.billed_name)` : sql``})
  END
`;

/**
 * One billing per artist: a cased spelling before a single-case one (as the
 * backfill pairs), then most frequently seen, then byte order so two runs and
 * two databases agree.
 *
 * Nothing guarantees a single answer — an act can be billed two ways across two
 * events — and picking arbitrarily would make the script's output depend on
 * scan order. The current name is one of the votes, and a row whose winner is
 * already its name is left alone: otherwise two corroborated spellings would
 * swap places on every run.
 */
const candidatesQuery = ({
  trustBilledCase = false,
  recaseOnly = false,
}: RepairArtistNamesOptions) => sql`
  WITH spotify_names AS (${SPOTIFY_NAMES}),
  billings AS (
    SELECT
      artists.id,
      artists.slug,
      artists.name AS current_name,
      CASE WHEN ${USES_SPOTIFY} THEN spotify.spotify_name
        ELSE billing.billed_name
      END AS repaired_name,
      -- On the Spotify path the label describes what is written: Spotify's
      -- spelling of the same name is a recase, a shorter name a shorten.
      CASE
        WHEN ${USES_SPOTIFY} THEN
          CASE WHEN ${SPOTIFY_RESPELLS_NAME} THEN 'recase' ELSE 'shorten' END
        WHEN ${IS_RECASE} THEN 'recase'
        ELSE 'shorten'
      END AS kind,
      CASE WHEN ${USES_SPOTIFY} THEN 'spotify' ELSE 'billing' END AS source,
      COUNT(*) AS seen_count
    FROM artists
    JOIN events
      -- Containment rather than = ANY(...): only @> can use the GIN index
      -- events_canonical_headliners_idx (migration 0074).
      -- The same holds for events_canonical_supporting_idx on the second arm.
      ON (events.canonical_headliners @> ARRAY[artists.canonical_name]
        OR events.canonical_supporting @> ARRAY[artists.canonical_name])
      AND events.hidden_from_consumer = false
    CROSS JOIN LATERAL (${BILLINGS}) AS billing
    LEFT JOIN spotify_names AS spotify ON spotify.artist_id = artists.id
    WHERE billing.billed_name IS NOT NULL
      AND billing.billed_name <> ''
      AND ${eligible(trustBilledCase)}
    GROUP BY artists.id, artists.slug, artists.name, repaired_name, kind, source
  ),
  ranked AS (
    SELECT
      id, slug, current_name, repaired_name, kind, source,
      ROW_NUMBER() OVER (
        PARTITION BY id
        -- Spotify's spelling first, whenever a billing corroborates it. Then a
        -- cased spelling outranks a shouted or whispered one, so a lowercase
        -- name the venue mostly shouts is still fixed by a cased billing.
        ORDER BY (source = 'spotify') DESC,
                 (repaired_name = upper(repaired_name)
                  OR repaired_name = lower(repaired_name)) ASC,
                 seen_count DESC,
                 repaired_name COLLATE "C" ASC,
                 kind ASC
      ) AS rank
    FROM billings
  )
  SELECT id, slug, current_name, repaired_name, kind, source
  FROM ranked
  WHERE rank = 1
    AND repaired_name <> current_name
    ${recaseOnly ? sql`AND kind = 'recase'` : sql``}
`;

export async function repairArtistNames(
  database: Database,
  options: RepairArtistNamesOptions & { dryRun: boolean; sampleSize?: number },
): Promise<RepairArtistNamesResult> {
  const candidates = candidatesQuery(options);
  const found = await database.execute<RepairRow>(sql`
    ${candidates}
    ORDER BY current_name ASC
  `);

  const rows = [...found];
  const sample = rows
    .slice(0, options.sampleSize ?? SAMPLE_SIZE)
    .map((row) => ({
      slug: row.slug,
      from: row.current_name,
      to: row.repaired_name,
      kind: row.kind,
      source: row.source,
    }));

  const byKind = rows.reduce<Record<string, number>>((tally, row) => {
    tally[row.kind] = (tally[row.kind] ?? 0) + 1;
    return tally;
  }, {});

  if (options.dryRun || rows.length === 0) {
    return { candidates: rows.length, repaired: 0, sample, byKind };
  }

  // Re-derived rather than written from the ids read above: a concurrent crawl
  // may have changed a billing between the two statements, and the predicate
  // above is the one that decides. The `<> name` guard makes the write a no-op
  // for any row that has since been repaired by hand.
  const written = await database.execute<{ id: string }>(sql`
    UPDATE artists
    SET name = repair.repaired_name, updated_at = NOW()
    FROM (${candidates}) AS repair
    WHERE artists.id = repair.id
      AND artists.name <> repair.repaired_name
      -- Re-checked on the row being written, not just in the candidate read:
      -- an admin lock that commits while this UPDATE waits on the row must win.
      AND artists.name_locked_at IS NULL
    RETURNING artists.id
  `);

  return {
    candidates: rows.length,
    repaired: [...written].length,
    sample,
    byKind,
  };
}
