import { Hono } from 'hono';
import { getAuth } from '@hono/clerk-auth';
import { clerkAuth } from '../middleware/auth.js';
import { publicReadLimit } from '../middleware/public-read-limit.js';
import {
  isStatementTimeout,
  SEARCH_STATEMENT_TIMEOUT_MS,
  SEARCH_TIMED_OUT_ERROR,
  withStatementTimeout,
} from '../lib/statement-timeout.js';
import { z } from 'zod';
import {
  HIDING_MATCH_STATUSES,
  db,
  artists,
  events,
  mbArtistPhotos,
  mbArtists,
  userEvents,
  venues,
} from '@concert-crawl/db';
import { upcomingEventConditions } from '@concert-crawl/db/upcoming-events';
import {
  and,
  asc,
  desc,
  eq,
  ilike,
  inArray,
  isNull,
  notExists,
  or,
  sql,
} from 'drizzle-orm';
import { canonicalizeArtist } from '@concert-crawl/types';
import type {
  ArtistSearchAllResult,
  ArtistSearchResult,
} from '@concert-crawl/types';
import {
  loadFollowedCanonicalNames,
  loadNextShowByCanonical,
} from '../lib/artist-follows.js';
import {
  billedCanonicalNames,
  billsAnyCanonicalName,
  displayHeadliner,
  portraitCanonicalName,
} from '../lib/event-billing.js';
import { todayInDenver } from '../lib/time.js';
import { apiLogger } from '../lib/logger.js';
import { containsPattern, escapeLikePattern } from '../lib/escape-like.js';
import {
  loadPriceByTierByEventId,
  resolveDisplayPrice,
} from '../lib/price-aggregation/index.js';
import {
  servableArtistPhotoUrl,
  servableMbPhotoUrl,
} from '../lib/artist-photo.js';

export const searchRouter = new Hono();

// GET /v1/search/popular — top 5 upcoming events by watcher count, no auth required
searchRouter.get('/popular', publicReadLimit('list'), async (ctx) => {
  const today = todayInDenver();

  const watcherCount = sql<number>`cast(count(${userEvents.id}) as int)`;

  const rows = await db
    .select({
      id: events.id,
      title: events.title,
      artist: displayHeadliner(),
      date: events.date,
      imageUrl: events.imageUrl,
      artistPhotoUrl: servableArtistPhotoUrl(),
      ticketPriceMin: events.ticketPriceMin,
      // The row's genre ring and chip (B19). Grouped by the primary key, so
      // it needs no GROUP BY entry of its own.
      genre: events.genre,
      watcherCount,
      venueName: venues.name,
      venueSlug: venues.slug,
    })
    .from(events)
    .innerJoin(
      venues,
      and(eq(events.venueId, venues.id), eq(venues.active, true)),
    )
    // The row imagery chain every other event surface uses (#1525).
    // canonical_name is uniquely indexed, so this cannot multiply rows and the
    // watcher count stays a count of watchers. `artists.photoUrl` still has to
    // join the GROUP BY below, because the aggregate makes every selected
    // column either grouped or aggregated.
    .leftJoin(artists, eq(portraitCanonicalName(), artists.canonicalName))
    .leftJoin(
      userEvents,
      and(eq(userEvents.eventId, events.id), eq(userEvents.status, 'watching')),
    )
    .where(
      and(
        // A row the crawler stopped seeing should not be presented as
        // "popular" even if it accumulated watchers before it disappeared.
        ...upcomingEventConditions({ from: today }),
      ),
    )
    .groupBy(
      events.id,
      venues.name,
      venues.slug,
      artists.photoUrl,
      artists.photoFetchedAt,
    )
    .orderBy(desc(watcherCount), asc(events.date))
    .limit(5);

  // The row's price is the cheapest corroborated tier, as on Browse; the
  // scalar is only the fallback for crawler prices with no submissions (#1365).
  const priceByTierByEventId = await loadPriceByTierByEventId(
    rows.map((row) => row.id),
  );

  const data = rows.map((row) => ({
    id: row.id,
    title: row.title,
    artist: row.artist,
    date: row.date,
    imageUrl: row.imageUrl ?? null,
    artistPhotoUrl: row.artistPhotoUrl ?? null,
    ticketPriceMin: resolveDisplayPrice(
      priceByTierByEventId.get(row.id) ?? [],
      row.ticketPriceMin,
    ),
    genre: row.genre ?? null,
    watcherCount: row.watcherCount,
    venue: { name: row.venueName, slug: row.venueSlug },
  }));

  return ctx.json({ success: true, data });
});

// ── Artist results (#1115 PR-G) ─────────────────────────────────────────────
// The search palette already derives "artist" rows from matching events; those
// route to a filtered browse query. This endpoint is the other thing entirely:
// artists that have a PAGE, routed to `/artists/{slug}`.

// Artists are a garnish on a search whose primary answer is shows. Three rows
// is enough to recognise the act you meant without pushing the event and venue
// sections below the fold on a 320px screen.
const ARTIST_RESULT_LIMIT = 3;

// Widened candidate pool so the visible-event filter below has something to
// work with: an artist whose only events are hidden drops out, and without
// slack a single such row could empty the section.
const ARTIST_CANDIDATE_LIMIT = 25;

const UPCOMING_STATUSES = new Set(['upcoming', 'cancelled', 'postponed']);

// Two characters is the same floor the client debouncer uses; below it the
// ILIKE degenerates into "most of the table". Validated as a bare string rather
// than an object because the param name (`q`) is a single character, which the
// repo's `id-length` rule bans as an object key.
const artistSearchQuerySchema = z.string().trim().min(2).max(200);

// `scope=all` is the artist-search box's list (artist-search plan PR 4): our
// artists with shows, then ours without, then MusicBrainz acts from the slim
// table. The default `shows` keeps the gated three-row garnish above for the
// search palette and the artist picker until the UI PR switches a caller.
const artistSearchScopeSchema = z.enum(['shows', 'all']).default('shows');

// The drawn cap (addendum 13): eight rows in the whole `scope=all` list.
const ARTIST_SEARCH_ALL_LIMIT = 8;

// pg_trgm indexes a pattern only when it holds a whole trigram. A two-character
// "%ab%" has none, so the slim table's GIN indexes cannot help and the query
// would read every MusicBrainz row. Below three characters, `scope=all` lists
// our own artists only.
const MB_SEARCH_MIN_LENGTH = 3;

// The most common genre in a tally; the first one counted wins a tie.
const topGenre = (tally: Map<string, number> | undefined): string | null => {
  let best: string | null = null;
  let bestCount = 0;
  for (const [genre, count] of tally ?? []) {
    if (count > bestCount) {
      best = genre;
      bestCount = count;
    }
  }
  return best;
};

// MusicBrainz's `type` is Person, Group, Orchestra, Choir, Character or Other.
// The preview words only the first two; anything else reads as missing.
const toArtistKind = (type: string | null): ArtistSearchAllResult['type'] => {
  if (type === 'Person') return 'person';
  if (type === 'Group') return 'group';
  return null;
};

// A name this similar to the query (pg_trgm, 0 to 1) counts as a real match
// even when it is a typo of it: "Metalica" against "Metallica" scores 0.73.
// Below the floor a row is only a substring or alias hit, and notability must
// not lift it over a real match ("Rezzo" scores 0.57 against "Rezz", so a
// linked "Rezzo" never outranks an exact "Rezz").
const MB_MATCH_FLOOR = 0.6;

// The typo path is for longer queries. Short ones are covered by the
// substring match, and a three or four letter query would otherwise pull in
// every name sharing a trigram.
const MB_FUZZY_MIN_LENGTH = 5;

// The slim MusicBrainz table's half of `scope=all`: acts no `artists` row
// holds, because one that a row holds is already offered (or deliberately
// hidden) as ours.
//
// Order, best first:
//   1. Real matches (exact name, or similar enough to be a typo) before mere
//      substring and alias hits.
//   2. Among real matches, notability: a row with both a Spotify and a
//      Wikidata link, then one link, then neither. This is what puts the real
//      Jack White above six namesakes, and Metallica above a parody spelled
//      exactly as the typo.
//   3. Then closeness (similarity), exact name, prefix, and name.
// Rows are only ordered, never dropped.
//
// The alias match goes through the IMMUTABLE wrapper
// `mb_artist_aliases_text()`, the expression the alias trigram index is built
// on; `array_to_string()` here would read every row instead. The typo path
// uses `%` (index-assisted, default 0.3 threshold) and then the floor.
const searchMbArtists = async (
  query: string,
  limit: number,
): Promise<ArtistSearchAllResult[]> => {
  if (limit <= 0 || query.length < MB_SEARCH_MIN_LENGTH) return [];
  const pattern = containsPattern(query);
  // Lowered in SQL on both sides, so Postgres's case folding is the only one.
  const mbRank = sql<number>`case
      when lower(${mbArtists.name}) = lower(${query}) then 0
      when lower(${mbArtists.name}) like lower(${`${escapeLikePattern(query)}%`}) then 1
      else 2
    end`;
  const nameSimilarity = sql<number>`similarity(${mbArtists.name}, ${query})`;
  const isRealMatch = sql<number>`case
      when lower(${mbArtists.name}) = lower(${query}) then 0
      when ${nameSimilarity} >= ${MB_MATCH_FLOOR} then 0
      else 1
    end`;
  const notability = sql<number>`case
      when ${mbArtists.spotifyId} is not null and ${mbArtists.wikidataId} is not null then 0
      when ${mbArtists.spotifyId} is not null or ${mbArtists.wikidataId} is not null then 1
      else 2
    end`;
  const fuzzy =
    query.length >= MB_FUZZY_MIN_LENGTH
      ? [
          and(
            sql`${mbArtists.name} % ${query}`,
            sql`${nameSimilarity} >= ${MB_MATCH_FLOOR}`,
          ),
        ]
      : [];
  // An ILIKE over the whole MusicBrainz table, so it takes the same statement
  // timeout as the candidate scan; the caller answers a cancel with 503.
  const rows = await withStatementTimeout(SEARCH_STATEMENT_TIMEOUT_MS, (tx) =>
    tx
      .select({
        mbid: mbArtists.mbid,
        name: mbArtists.name,
        disambiguation: mbArtists.disambiguation,
        area: mbArtists.area,
        type: mbArtists.type,
        photoUrl: servableMbPhotoUrl(),
      })
      .from(mbArtists)
      .leftJoin(mbArtistPhotos, eq(mbArtistPhotos.mbid, mbArtists.mbid))
      .where(
        and(
          or(
            ilike(mbArtists.name, pattern),
            sql`public.mb_artist_aliases_text(${mbArtists.aliases}) ilike ${pattern}`,
            ...fuzzy,
          ),
          notExists(
            db
              .select({ mbid: artists.mbid })
              .from(artists)
              .where(eq(artists.mbid, mbArtists.mbid)),
          ),
        ),
      )
      .orderBy(
        asc(isRealMatch),
        // Notability orders real matches only; below the floor, the kind of
        // match (exact, prefix, substring) leads, so a linked act with a weak
        // match stays below.
        sql`case when ${isRealMatch} = 0 then ${notability} else ${mbRank} end`,
        desc(nameSimilarity),
        asc(mbRank),
        asc(notability),
        asc(mbArtists.name),
        asc(mbArtists.mbid),
      )
      .limit(limit),
  );
  return rows.map((row) => ({
    name: row.name,
    slug: null,
    photoUrl: row.photoUrl,
    upcomingShowCount: 0,
    nextShow: null,
    // A follow of an MBID creates its `artists` row (plan PR 5), which moves
    // the act into our half of the list. An act still here has no follow.
    following: false,
    genre: null,
    mbid: row.mbid,
    disambiguation: row.disambiguation,
    area: row.area,
    type: toArtistKind(row.type),
    hasShows: false,
  }));
};

// GET /v1/search/artists?q= — artists with their own page, no auth required.
// clerkAuth verifies any bearer JWT locally (no network/DB cost) so a
// signed-in caller gets `following` stamped on each row; anonymous requests
// pass straight through, skip the follow query, and read `following: false`.
// The route stays PUBLIC — never mount requireAuth here.
searchRouter.get(
  '/artists',
  clerkAuth,
  publicReadLimit('search'),
  async (ctx) => {
    const parsed = artistSearchQuerySchema.safeParse(ctx.req.query('q'));
    if (!parsed.success) {
      return ctx.json({ success: false, error: 'Invalid search query' }, 400);
    }
    // An empty `?scope=` reads as absent, so it takes the default.
    const scopeParsed = artistSearchScopeSchema.safeParse(
      ctx.req.query('scope') || undefined,
    );
    if (!scopeParsed.success) {
      return ctx.json({ success: false, error: 'Invalid search scope' }, 400);
    }
    const scope = scopeParsed.data;
    const query = parsed.data;
    const canonicalQuery = canonicalizeArtist(query);
    const pattern = containsPattern(query);

    // Ranking: an exact canonical hit ("Wolf") beats a prefix hit ("Wolf Alice")
    // beats an anywhere-substring hit ("She Wolf"). Name breaks ties so the order
    // is stable across requests.
    const matchRank = sql<number>`case
      when ${artists.canonicalName} = ${canonicalQuery} then 0
      when ${artists.canonicalName} like ${`${escapeLikePattern(canonicalQuery)}%`} then 1
      else 2
    end`;

    // The two ILIKE scans (ours here, MusicBrainz in searchMbArtists) are the
    // unbounded costs on this route, so each runs under a statement timeout; a
    // cancelled search answers 503, not a stack. The reads after them are
    // bounded by ARTIST_CANDIDATE_LIMIT names.
    const searchTimedOut = () => {
      apiLogger.warn(
        { searchLength: query.length },
        'GET /v1/search/artists: search cancelled by its statement timeout',
      );
      return ctx.json({ success: false, error: SEARCH_TIMED_OUT_ERROR }, 503);
    };
    const mbSearch = async (limit: number) => {
      try {
        return await searchMbArtists(query, limit);
      } catch (err) {
        if (!isStatementTimeout(err)) throw err;
        return null;
      }
    };
    let candidates;
    try {
      candidates = await withStatementTimeout(
        SEARCH_STATEMENT_TIMEOUT_MS,
        (tx) =>
          tx
            .select({
              name: artists.name,
              slug: artists.slug,
              canonicalName: artists.canonicalName,
              photoUrl: servableArtistPhotoUrl(),
              matchStatus: artists.matchStatus,
              mbid: artists.mbid,
            })
            .from(artists)
            .where(
              and(
                or(
                  ilike(artists.name, pattern),
                  ilike(artists.canonicalName, pattern),
                ),
                // Hidden rows have no page to route to (#1342).
                eq(artists.hidden, false),
              ),
            )
            .orderBy(asc(matchRank), asc(artists.name))
            .limit(ARTIST_CANDIDATE_LIMIT),
      );
    } catch (err) {
      if (!isStatementTimeout(err)) throw err;
      return searchTimedOut();
    }

    if (candidates.length === 0) {
      if (scope === 'shows') return ctx.json({ success: true, data: [] });
      const data: ArtistSearchAllResult[] | null = await mbSearch(
        ARTIST_SEARCH_ALL_LIMIT,
      );
      if (!data) return searchTimedOut();
      return ctx.json({ success: true, data });
    }

    const canonicalNames = candidates.map((row) => row.canonicalName);

    const appearsOnBill = billsAnyCanonicalName(canonicalNames);

    // The consumer filter pair every public query applies: non-concert rows are
    // hidden, and crawler-flagged stale rows are suppressed (#607). Aggregating
    // in JS rather than SQL is safe because ARTIST_CANDIDATE_LIMIT caps the
    // canonical-name list, so this reads at most 25 artists' events over four
    // columns — small enough that a UNION + unnest rewrite buys nothing.
    const billRows = await db
      .select({
        canonicalArtist: events.canonicalArtist,
        canonicalHeadliners: events.canonicalHeadliners,
        canonicalSupporting: events.canonicalSupporting,
        date: events.date,
        status: events.status,
        genre: events.genre,
        venueActive: venues.active,
        venueRemovedAt: venues.removedAt,
      })
      .from(events)
      // Joined rather than filtered, because the two things read off these rows
      // want different answers about a deactivated venue. Deactivation removes a
      // venue from everything FORWARD-LOOKING and does not un-happen the shows it
      // already hosted (#1299) — so the upcoming count below excludes it while
      // the "does this artist have anything to show" gate does not, exactly as
      // the artist page's own upcoming and past queries split.
      .innerJoin(venues, eq(events.venueId, venues.id))
      .where(
        and(
          appearsOnBill,
          eq(events.hiddenFromConsumer, false),
          isNull(events.firstMissingAt),
        ),
      )
      // A fixed order, so the genre tie-break below is stable across requests.
      .orderBy(asc(events.date), asc(events.id));

    const today = todayInDenver();
    const hasVisibleEvent = new Set<string>();
    const upcomingCounts = new Map<string, number>();
    // Genre tallies per artist, over every consumer-visible row that counts for
    // the artist (past or upcoming), so an artist with nothing upcoming still
    // gets the chip they are known for. The row shows the single most common
    // primary genre; ties go to the one seen first, which is stable because the
    // tally preserves insertion order.
    const genreTallies = new Map<string, Map<string, number>>();

    for (const row of billRows) {
      const onBill = billedCanonicalNames(row);
      // A future date at a deactivated venue appears on NEITHER half of the
      // artist page: its upcoming query filters on `venues.active` and its past
      // query only reaches dates that have been. So a row like that is not
      // "something to show" — an artist whose only row is one has a page with
      // nothing on it, which is exactly what this gate exists to keep out of
      // search. A PAST date at a deactivated venue still counts, because
      // deactivation does not un-happen it and the page still lists it (#1299).
      //
      // Cancelled is the exception the page draws itself: a cancelled show never
      // happened, so its past query excludes it while keeping postponed rows —
      // the date moved, the show still occurred. This gate follows that ruling
      // rather than restating it, or an artist whose only row is a cancelled
      // past date reaches a page with nothing on either half.
      // A venue removed at its own request takes its past shows off the artist
      // page as well (venues.removed_at), so they are not something to show.
      const isPast =
        row.date < today &&
        row.status !== 'cancelled' &&
        row.venueRemovedAt === null;
      // Same status triple the artist page's own upcoming section uses
      // (artists-public.ts) — counting only 'upcoming' would undercount, and
      // read "Past shows only" for an artist whose next date is postponed.
      // `venueActive` is what keeps this count in step with `nextShow` below,
      // which reaches the artist through a loader that inner-joins on it. Without
      // it an artist whose only future date is at a deactivated venue reported a
      // count with no date beside it, and the row had to choose which half to
      // believe.
      const isUpcoming =
        UPCOMING_STATUSES.has(row.status ?? '') &&
        row.date >= today &&
        row.venueActive;
      const primaryGenre = row.genre?.[0];
      for (const canonical of onBill) {
        if (isPast || isUpcoming) hasVisibleEvent.add(canonical);
        if ((isPast || isUpcoming) && primaryGenre) {
          const tally =
            genreTallies.get(canonical) ?? new Map<string, number>();
          tally.set(primaryGenre, (tally.get(primaryGenre) ?? 0) + 1);
          genreTallies.set(canonical, tally);
        }
        if (isUpcoming) {
          upcomingCounts.set(
            canonical,
            (upcomingCounts.get(canonical) ?? 0) + 1,
          );
        }
      }
    }

    // Follow state for the row's inline Follow button. Matched on the canonical
    // name and NOT filtered by `source` — a Spotify-synced follow and a native
    // one are the same product concept, so both read as following.
    const searchAuth = getAuth(ctx);
    const followed = searchAuth?.userId
      ? await loadFollowedCanonicalNames(searchAuth.userId)
      : null;

    // The soonest date per artist, from the same loader the suggestions endpoint
    // and the follows list use — so a row drawn from search carries the same
    // shape as one drawn from either, and there is no second definition of
    // "next show" to drift. Restricted to the artists that survived the
    // visible-event gate rather than every candidate: the loader answers in one
    // query, so the saving is a shorter name list in a single `where` rather than
    // a query per artist — small, and free.
    const visible = candidates.filter((row) =>
      hasVisibleEvent.has(row.canonicalName),
    );

    if (scope === 'all') {
      // Ours with shows, then ours without. A row a human marked as no act at
      // all (`not_an_artist`, or a recurring `series` night) has nothing to
      // offer without shows, so it stays out, exactly as it would have no page
      // to land on.
      const withoutShows = candidates.filter(
        (row) =>
          !hasVisibleEvent.has(row.canonicalName) &&
          !HIDING_MATCH_STATUSES.some((verdict) => verdict === row.matchStatus),
      );
      const ours = [...visible, ...withoutShows].slice(
        0,
        ARTIST_SEARCH_ALL_LIMIT,
      );
      const ourNextShows = await loadNextShowByCanonical(
        ours.map((row) => row.canonicalName),
      );
      // Our rows' MusicBrainz lines, read here rather than joined into the
      // candidate query so the default scope never touches the slim table.
      const ourMbids = ours.flatMap((row) => (row.mbid ? [row.mbid] : []));
      const mbLines = new Map(
        (ourMbids.length === 0
          ? []
          : await db
              .select({
                mbid: mbArtists.mbid,
                disambiguation: mbArtists.disambiguation,
                area: mbArtists.area,
              })
              .from(mbArtists)
              .where(inArray(mbArtists.mbid, ourMbids))
        ).map((row) => [row.mbid, row]),
      );
      const ourRows: ArtistSearchAllResult[] = ours.map((row) => ({
        name: row.name,
        slug: row.slug,
        photoUrl: row.photoUrl,
        upcomingShowCount: upcomingCounts.get(row.canonicalName) ?? 0,
        nextShow: ourNextShows.get(row.canonicalName) ?? null,
        following: followed?.has(row.canonicalName) ?? false,
        genre: topGenre(genreTallies.get(row.canonicalName)),
        mbid: row.mbid,
        disambiguation: row.mbid
          ? (mbLines.get(row.mbid)?.disambiguation ?? null)
          : null,
        area: row.mbid ? (mbLines.get(row.mbid)?.area ?? null) : null,
        // Ours open their page, not the preview, so nothing reads the kind.
        type: null,
        hasShows: hasVisibleEvent.has(row.canonicalName),
      }));
      const mbRows = await mbSearch(ARTIST_SEARCH_ALL_LIMIT - ourRows.length);
      if (!mbRows) return searchTimedOut();
      const data: ArtistSearchAllResult[] = [...ourRows, ...mbRows];
      return ctx.json({ success: true, data });
    }

    const nextShows = await loadNextShowByCanonical(
      visible.slice(0, ARTIST_RESULT_LIMIT).map((row) => row.canonicalName),
    );

    // "At least one non-hidden event" is the gate — an artist whose only rows
    // are hidden or stale has a page with nothing on it, so it stays out of
    // search even though the projection row exists.
    const data: ArtistSearchResult[] = visible
      .slice(0, ARTIST_RESULT_LIMIT)
      .map((row) => ({
        name: row.name,
        slug: row.slug,
        photoUrl: row.photoUrl,
        upcomingShowCount: upcomingCounts.get(row.canonicalName) ?? 0,
        nextShow: nextShows.get(row.canonicalName) ?? null,
        following: followed?.has(row.canonicalName) ?? false,
        genre: topGenre(genreTallies.get(row.canonicalName)),
      }));

    return ctx.json({ success: true, data });
  },
);
