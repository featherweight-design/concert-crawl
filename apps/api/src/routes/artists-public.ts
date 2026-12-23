import { Hono } from 'hono';
import { getAuth } from '@hono/clerk-auth';
import { clerkAuth } from '../middleware/auth.js';
import { zValidator } from '@hono/zod-validator';
import { z } from 'zod';
import type { SpotifyCandidateSnapshot } from '@concert-crawl/db';
import {
  db,
  artists,
  events,
  heldByMbidFollow,
  userArtistFollows,
  userEvents,
  venues,
} from '@concert-crawl/db';
import {
  and,
  asc,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  ne,
  sql,
} from 'drizzle-orm';
import {
  ARTIST_SLUG_MAX_LENGTH,
  ARTIST_SUGGESTIONS_DEFAULT_LIMIT,
  ARTIST_SUGGESTIONS_MAX_LIMIT,
  expandBucket,
} from '@concert-crawl/types';
import type {
  ArtistDetailResponse,
  ArtistMatchSummary,
  ArtistNextNightResponse,
  ArtistPastShow,
  ArtistShow,
  ArtistSuggestion,
} from '@concert-crawl/types';
import { loadOpenReport } from './artist-reports.js';
import { loadNextShowByCanonical } from '../lib/artist-follows.js';
import { isSoldOutForFansSql } from '../lib/sold-out.js';
import { billsCanonicalName } from '../lib/event-billing.js';
import { dedupeNights } from '../lib/dedupe-nights.js';
import {
  loadPriceByTierByEventId,
  lowestHeadlinePrice,
} from '../lib/price-aggregation/index.js';
import { parsePrice } from '../lib/price.js';
import { todayInDenver } from '../lib/time.js';
import { servableSpotifyCandidates } from '../lib/artist-candidates.js';
import { servableArtistPhotoUrl } from '../lib/artist-photo.js';
import { publicReadLimit } from '../middleware/public-read-limit.js';

export const artistsPublicRouter = new Hono();

// The compare panel in the report sheet: what the page is matched to. Genres
// come from the match-time candidate snapshot; `genres` stays null when that
// snapshot was never genre-hydrated.
function matchSummary(
  spotifyArtistId: string | null,
  candidates: SpotifyCandidateSnapshot[] | null,
): ArtistMatchSummary | null {
  if (!spotifyArtistId) return null;
  const hit = candidates?.find((cand) => cand.id === spotifyArtistId);
  return {
    spotifyArtistId,
    // Built from the id, never taken from the snapshot, so the sheet's link
    // can only ever point at open.spotify.com.
    spotifyUrl: `https://open.spotify.com/artist/${spotifyArtistId}`,
    genres: hit?.genres ?? null,
  };
}

// Past shows are capped so an artist with a decade of history can't produce an
// unbounded response. The page's "Show older" row asks for a bigger window
// (`?pastLimit=`, the next 50 at a time, addendum-3 README 25), and the response
// says whether more exist. `history.count` is derived from the returned rows, so
// a LIMIT that hides rows also lowers the count by design. A separate COUNT(*)
// would drift.
const PAST_LIMIT = 50;
/** The most a caller can ask for, so a hand-rolled query can't unbound it. */
const PAST_LIMIT_MAX = 500;

const artistQuerySchema = z.object({
  pastLimit: z.coerce
    .number()
    .int()
    .min(PAST_LIMIT)
    .max(PAST_LIMIT_MAX)
    .optional()
    .default(PAST_LIMIT),
});
/** Rows fetched per night wanted, so duplicate rows can be collapsed. */
const PAST_DUPLICATE_HEADROOM = 3;
const UPCOMING_LIMIT = 50;

// Public, like every other /v1 read route. The plan described a
// REQUIRE_BETA_AUTH router gate copied from venues-public.ts, but that flag was
// removed repo-wide before this branch existed — reinstating it here would make
// this one surface uniquely capable of 401ing on a setting nothing else reads.
// Reachability for logged-out visitors is decided in the web middleware
// matcher, not here.
//
// Clerk is mounted so `getAuth(ctx)` can resolve a session when one is present.
// It never rejects — anonymous readers get `following: null`.
artistsPublicRouter.use('*', clerkAuth);

// Mirrors artistSlug() output (packages/types/src/artist-slug.ts). A param that
// cannot be a slug is answered with the same 404 as a slug that simply doesn't
// exist — a public reader learns nothing from the difference.
const slugParamSchema = z.object({
  slug: z
    .string()
    .min(1)
    .max(ARTIST_SLUG_MAX_LENGTH)
    .regex(/^[a-z0-9-]+$/),
});

// Cancelled and postponed rows stay, matching every other list surface.
const SCHEDULED_STATUSES = ['upcoming', 'cancelled', 'postponed'] as const;

// There are 16 buckets (@concert-crawl/types) and the onboarding step can only
// send bucket labels, so anything past that is not a real selection — the cap
// exists so a hand-rolled query string can't expand into an unbounded ARRAY[].
const MAX_GENRE_FILTERS = 24;

// The count cap alone still lets 24 megabyte-long values through into the
// ARRAY[] predicate. The longest real bucket label is well under this, so the
// ceiling is generous and still bounds the query. `filterVibe` on /v1/events
// caps each of its values the same way.
const MAX_GENRE_LENGTH = 64;

const suggestionsQuerySchema = z.object({
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(ARTIST_SUGGESTIONS_MAX_LIMIT)
    .optional()
    .default(ARTIST_SUGGESTIONS_DEFAULT_LIMIT),
  // Comma-separated bucket labels from the onboarding genre step. Parsed here
  // rather than repeated per-callsite so an all-empty list (`?genres=,,`) is a
  // 400 instead of silently behaving like "no filter" — a caller that asked
  // for a filter and got everything would look like the filter was ignored.
  genres: z
    .string()
    .optional()
    .transform((raw) =>
      raw === undefined
        ? undefined
        : raw
            .split(',')
            .map((value) => value.trim())
            .filter((value) => value.length > 0),
    )
    .refine(
      (values) =>
        values === undefined ||
        (values.length > 0 &&
          values.length <= MAX_GENRE_FILTERS &&
          values.every((value) => value.length <= MAX_GENRE_LENGTH)),
      { message: 'Invalid genres' },
    ),
});

// GET /v1/artists/suggestions — followable artists with an upcoming Denver date
//
// ⚠️ MUST stay registered above `GET /:slug`. `suggestions` satisfies
// slugParamSchema, so a later registration would be shadowed and answer 404 as
// a missing artist.
//
// Ordering is by count of upcoming consumer-visible Denver shows desc, then
// soonest date asc, then name asc. The eng spec asked for "follower count",
// which describes a column that does not exist and is not being added —
// artists are a projection off event billing strings, not an authored table
// with metrics (Gate 1 decision D3). Local booking volume is the better signal
// anyway: this shelf recruits follows for shows you can actually go to, not
// for global fame.
//
// `?genres=` (PR 8, onboarding) is that WHERE. It filters on the EVENT's genre
// array, never the artist's: artists carry no genre of their own and are not
// getting a table for one (Gate 1, decision D3). Overlapping the billed events
// is also what makes every onboarding suggestion followable by construction —
// a row only appears because it has an upcoming Denver date in that bucket.
artistsPublicRouter.get(
  '/suggestions',
  publicReadLimit('list'),
  zValidator('query', suggestionsQuerySchema, (result, ctx) => {
    if (!result.success) {
      return ctx.json({ success: false, error: 'Invalid query' }, 400);
    }
  }),
  async (ctx) => {
    const { limit, genres } = ctx.req.valid('query');
    const today = todayInDenver();

    // Bucket taxonomy (#1101), same expansion the browse Vibe filter applies
    // in events.ts: 'punk' widens to every sub-genre in the bucket, and an
    // unknown value falls through verbatim so a raw sub-genre still matches.
    // Multiple buckets UNION — one overlap against the merged value set —
    // because picking two genres means "either", not "both".
    const genreCondition =
      genres === undefined
        ? undefined
        : (() => {
            const values = Array.from(
              new Set(genres.flatMap((genre) => expandBucket(genre))),
            );
            const placeholders = sql.join(
              values.map((value) => sql`${value}`),
              sql`, `,
            );
            // `&&` rather than `= ANY` so the GIN index on events.genre is usable.
            return sql`${events.genre} && ARRAY[${placeholders}]::text[]`;
          })();

    // Same billing match the detail route uses, but column-to-column rather
    // than against a literal.
    const appearsOnBill = billsCanonicalName(artists.canonicalName);

    const upcomingCount = sql<number>`count(distinct ${events.id})::int`;
    const soonestDate = sql<string>`min(${events.date})`;

    const rows = await db
      .select({
        name: artists.name,
        slug: artists.slug,
        canonicalName: artists.canonicalName,
        photoUrl: servableArtistPhotoUrl(),
        upcomingShowCount: upcomingCount,
      })
      .from(artists)
      .innerJoin(events, appearsOnBill)
      .innerJoin(
        venues,
        and(eq(events.venueId, venues.id), eq(venues.active, true)),
      )
      .where(
        and(
          eq(artists.hidden, false),
          // The consumer filter pair every public query applies (#607).
          eq(events.hiddenFromConsumer, false),
          isNull(events.firstMissingAt),
          inArray(events.status, [...SCHEDULED_STATUSES]),
          gte(events.date, today),
          genreCondition,
        ),
      )
      .groupBy(
        artists.id,
        artists.name,
        artists.slug,
        artists.canonicalName,
        artists.photoUrl,
        artists.photoFetchedAt,
      )
      .orderBy(desc(upcomingCount), asc(soonestDate), asc(artists.name))
      .limit(limit);

    const canonicalNames = rows.map((row) => row.canonicalName);
    const nextShows = await loadNextShowByCanonical(canonicalNames);

    // Anonymous readers get `following: null` — there is no session to read,
    // and `false` would be a claim we cannot make.
    const authInfo = getAuth(ctx);
    let followed: Set<string> | null = null;
    if (authInfo?.userId && canonicalNames.length > 0) {
      // `spotify_top` is listening history, not a follow — counting it would
      // render the badge pre-engaged for an artist the user never followed.
      // Mirrors the detail route above.
      const followRows = await db
        .select({ canonicalName: userArtistFollows.canonicalName })
        .from(userArtistFollows)
        .where(
          and(
            eq(userArtistFollows.userId, authInfo.userId),
            inArray(userArtistFollows.canonicalName, canonicalNames),
            ne(userArtistFollows.source, 'spotify_top'),
          ),
        );
      followed = new Set(followRows.map((row) => row.canonicalName));
    }

    const data: ArtistSuggestion[] = rows.flatMap((row): ArtistSuggestion[] => {
      const nextShow = nextShows.get(row.canonicalName);
      // Unreachable by construction — the row exists because it has an
      // upcoming consumer-visible date at an active venue, which is exactly
      // what loadNextShowByCanonical asks. Dropped rather than faked so a
      // future divergence between the two queries can never emit a
      // suggestion with no date attached.
      if (!nextShow) return [];
      return [
        {
          name: row.name,
          slug: row.slug,
          photoUrl: row.photoUrl,
          upcomingShowCount: row.upcomingShowCount,
          nextShow,
          following: followed === null ? null : followed.has(row.canonicalName),
        },
      ];
    });

    return ctx.json({ success: true, data });
  },
);

// GET /v1/artists/:slug — artist detail + upcoming/past shows (public)
artistsPublicRouter.get(
  '/:slug',
  publicReadLimit('detail'),
  zValidator('param', slugParamSchema, (result, ctx) => {
    if (!result.success) {
      return ctx.json({ success: false, error: 'Artist not found' }, 404);
    }
  }),
  zValidator('query', artistQuerySchema, (result, ctx) => {
    if (!result.success) {
      return ctx.json({ success: false, error: 'Invalid query' }, 400);
    }
  }),
  async (ctx) => {
    const { slug } = ctx.req.valid('param');
    const { pastLimit } = ctx.req.valid('query');

    const [artist] = await db
      .select({
        id: artists.id,
        name: artists.name,
        slug: artists.slug,
        canonicalName: artists.canonicalName,
        spotifyArtistId: artists.spotifyArtistId,
        photoUrl: servableArtistPhotoUrl(),
        spotifyCandidates: servableSpotifyCandidates(),
      })
      .from(artists)
      // A hidden row (#1342) answers exactly like a slug that never existed —
      // an admin hid it because it doesn't name a performer, so there is
      // nothing for a reader to learn from the difference.
      .where(and(eq(artists.slug, slug), eq(artists.hidden, false)));

    if (!artist) {
      return ctx.json({ success: false, error: 'Artist not found' }, 404);
    }

    const today = todayInDenver();

    const appearsOnBill = billsCanonicalName(artist.canonicalName);

    // The consumer filter pair every public query applies: non-concert rows
    // are hidden, and crawler-flagged stale rows are suppressed so a duplicate
    // extraction can't inflate what the page renders (#607).
    const consumerVisible = and(
      eq(events.hiddenFromConsumer, false),
      isNull(events.firstMissingAt),
    );

    const showColumns = {
      eventId: events.id,
      iso: events.date,
      showTime: events.showTime,
      ticketPriceMin: events.ticketPriceMin,
      status: events.status,
      venue: venues.name,
      venueSlug: venues.slug,
      venueGlyphSvg: venues.glyphSvg,
      city: venues.city,
    };

    // The upcoming row renders through the shared event row, which promotes
    // the tour name into the title slot and chips one genre. The past row is a
    // bare line and needs none of it.
    const upcomingColumns = {
      ...showColumns,
      tourName: events.tourName,
      genre: events.genre,
      imageUrl: events.imageUrl,
      isSoldOut: isSoldOutForFansSql(),
    };

    const upcomingRows = await db
      .select(upcomingColumns)
      .from(events)
      .innerJoin(
        venues,
        and(eq(events.venueId, venues.id), eq(venues.active, true)),
      )
      .where(
        and(
          appearsOnBill,
          consumerVisible,
          // Cancelled and postponed rows stay, matching every other list
          // surface (events.ts). A show the visitor is watching must not
          // vanish from the artist page the moment it is cancelled.
          inArray(events.status, ['upcoming', 'cancelled', 'postponed']),
          gte(events.date, today),
        ),
      )
      .orderBy(asc(events.date), asc(events.showTime))
      .limit(UPCOMING_LIMIT);

    const pastRows = await db
      .select(showColumns)
      .from(events)
      // Deliberately not filtered on venues.active (#1299), unlike the
      // upcoming query above. Deactivation removes a venue from everything
      // forward-looking; it does not un-happen the shows it already hosted.
      // A venue that asked us to remove its data is the exception: removed_at
      // takes its past shows off too.
      .innerJoin(
        venues,
        and(eq(events.venueId, venues.id), isNull(venues.removedAt)),
      )
      .where(
        and(
          appearsOnBill,
          consumerVisible,
          lt(events.date, today),
          // A cancelled show never happened, so it is not part of "we've
          // caught them N times". Postponed rows stay: the date moved, the
          // show still occurred on our map.
          ne(events.status, 'cancelled'),
        ),
      )
      .orderBy(desc(events.date), desc(events.showTime))
      // Fetched with headroom: duplicate rows of one night are collapsed below,
      // and they must not eat the PAST_LIMIT window of distinct nights.
      // One night more than shown, so "are there older shows" is a fact of the
      // rows and not a second query.
      .limit((pastLimit + 1) * PAST_DUPLICATE_HEADROOM);

    // The cheapest corroborated tier, falling back to the denormalized scalar
    // whenever the event has no corroborated tier to aggregate — usually a
    // crawler-sourced price nobody has submitted against, but the condition is
    // the absent tier, not the price's origin. Reading `ticketPriceMin` alone
    // is what made this page quote a higher price than Event Detail whenever a
    // cheaper tier existed (#1365).
    const priceByTierByEventId = await loadPriceByTierByEventId(
      upcomingRows.map((row) => row.eventId),
    );

    const shows: ArtistShow[] = upcomingRows.map((row) => ({
      eventId: row.eventId,
      iso: row.iso,
      showTime: row.showTime,
      venue: row.venue,
      venueSlug: row.venueSlug,
      venueGlyphSvg: row.venueGlyphSvg,
      city: row.city,
      price:
        lowestHeadlinePrice(priceByTierByEventId.get(row.eventId) ?? []) ??
        parsePrice(row.ticketPriceMin),
      tourName: row.tourName,
      genres: row.genre ?? [],
      imageUrl: row.imageUrl,
      status: row.status,
      isSoldOut: row.isSoldOut,
    }));

    // The caller's own attendance over the past rows we are about to return,
    // in one query. Null when signed out, as `following` is.
    const authInfo = getAuth(ctx);
    let attendedIds: Set<string> | null = null;
    if (authInfo?.userId) {
      const attendedRows =
        pastRows.length === 0
          ? []
          : await db
              .select({ eventId: userEvents.eventId })
              .from(userEvents)
              .where(
                and(
                  eq(userEvents.userId, authInfo.userId),
                  isNotNull(userEvents.attendingAt),
                  inArray(
                    userEvents.eventId,
                    pastRows.map((row) => row.eventId),
                  ),
                ),
              );
      attendedIds = new Set(attendedRows.map((row) => row.eventId));
    }

    // One night at one venue is one show: the crawler can keep several event
    // rows for it (a venue page and a ticketing page, say), and past rows are
    // not under the unique index that stops that for upcoming ones. The row
    // the caller stamped wins, so "I went" never reads off beside their night.
    const nights = dedupeNights(pastRows, attendedIds);
    // More nights than the window, or a fetch that filled its row window: when
    // duplicate rows ate the headroom the deduped count can sit at or under the
    // window while older nights still exist, so a full fetch also offers "Show
    // older" (the worst case is one click that adds nothing).
    const pastHasMore =
      nights.length > pastLimit ||
      pastRows.length >= (pastLimit + 1) * PAST_DUPLICATE_HEADROOM;
    const past: ArtistPastShow[] = nights.slice(0, pastLimit).map((row) => ({
      eventId: row.eventId,
      iso: row.iso,
      venue: row.venue,
      venueSlug: row.venueSlug,
      venueGlyphSvg: row.venueGlyphSvg,
      city: row.city,
      attending: attendedIds ? attendedIds.has(row.eventId) : null,
    }));

    // The gate `search.ts` already applies and this route did not: an artist
    // is only real if at least one consumer-visible event bills them (#1343).
    // Every event hidden means the projection captured something that is not a
    // performer, and the page would otherwise render a name, a follow button
    // and no shows at all — worse than a 404, because it looks like we lost
    // the data rather than never having had an artist.
    //
    // Asked of `events` directly rather than of `shows`/`past`, which are
    // narrower: a past cancelled show is dropped from both lists but was
    // still billed to a real performer, and the two lists are additionally
    // capped by LIMIT. Only "nothing consumer-visible bills them at all" is a
    // 404 — the same question search.ts asks.
    //
    // One exception: a row a follow made by MBID holds (artist-search plan
    // PR 5). Following an act before Denver bills it is the point of that
    // follow, so its page answers with no shows. Only that endpoint writes
    // such a follow, and no client calls it until the search UI ships. Read
    // here rather than in the artist select, so a page with shows never pays
    // for it.
    if (shows.length === 0 && past.length === 0) {
      const [billed] = await db
        .select({ id: events.id })
        .from(events)
        .where(and(appearsOnBill, consumerVisible))
        .limit(1);

      const [held] = billed
        ? []
        : await db
            .select({ id: artists.id })
            .from(artists)
            .where(and(eq(artists.id, artist.id), heldByMbidFollow));

      if (!billed && !held) {
        return ctx.json({ success: false, error: 'Artist not found' }, 404);
      }
    }

    // Derived from `past` itself — never a separate COUNT(*), which would
    // drift past PAST_LIMIT and make the history sentence contradict the list
    // rendered underneath it.
    const historyVenues: string[] = [];
    for (const row of past) {
      if (!historyVenues.includes(row.venue)) historyVenues.push(row.venue);
    }

    let following: boolean | null = null;
    if (authInfo?.userId) {
      // `manual` and `spotify_followed` are both follows the user performed;
      // `spotify_top` is listening history, and counting it would render the
      // button pre-engaged for an artist they never followed — pressing it to
      // unfollow would then do nothing visible, because DELETE is scoped to
      // `source = 'manual'`. DELETE still only removes the `manual` row, so a
      // Spotify-synced user stays `following: true` after unfollowing —
      // intentional, and asserted in the follow tests.
      const [followRow] = await db
        .select({ id: userArtistFollows.id })
        .from(userArtistFollows)
        .where(
          and(
            eq(userArtistFollows.userId, authInfo.userId),
            eq(userArtistFollows.canonicalName, artist.canonicalName),
            ne(userArtistFollows.source, 'spotify_top'),
          ),
        )
        .limit(1);
      following = Boolean(followRow);
    }

    const myOpenReport = authInfo?.userId
      ? await loadOpenReport(artist.id, authInfo.userId)
      : null;

    const data: ArtistDetailResponse = {
      artist: {
        name: artist.name,
        slug: artist.slug,
        spotifyArtistId: artist.spotifyArtistId,
        photoUrl: artist.photoUrl,
      },
      shows,
      past,
      pastHasMore,
      history: { count: past.length, venues: historyVenues },
      following,
      myOpenReport,
      match: matchSummary(artist.spotifyArtistId, artist.spotifyCandidates),
    };

    return ctx.json({ success: true, data });
  },
);

// GET /v1/artists/:slug/next-night — where an old artist URL goes once an admin
// rules the row a recurring Series night (recurring-series plan, decision 7).
//
// The detail route above keeps its 404 for every hidden row, a series
// included. This is the one narrow lookup the artist page makes after that 404:
// the series' next listed night, so `/artists/{slug}` can redirect there
// (temporarily: "It's an artist" lifts the verdict). Anything that is not a
// series, a Not an artist row included, and a series with no night ahead,
// answers the same 404, so the page falls through to not found as before.
//
// The night must be one a fan can open and attend: on sale or announced
// (`upcoming`, not cancelled or postponed), visible, at an active venue, today
// or later in Denver's calendar.
artistsPublicRouter.get(
  '/:slug/next-night',
  publicReadLimit('detail'),
  zValidator('param', slugParamSchema, (result, ctx) => {
    if (!result.success) {
      return ctx.json({ success: false, error: 'Not found' }, 404);
    }
  }),
  async (ctx) => {
    const { slug } = ctx.req.valid('param');

    const [series] = await db
      .select({ canonicalName: artists.canonicalName })
      .from(artists)
      .where(and(eq(artists.slug, slug), eq(artists.matchStatus, 'series')));
    if (!series) {
      return ctx.json({ success: false, error: 'Not found' }, 404);
    }

    const [night] = await db
      .select({ eventId: events.id })
      .from(events)
      .innerJoin(
        venues,
        and(eq(events.venueId, venues.id), eq(venues.active, true)),
      )
      .where(
        and(
          billsCanonicalName(series.canonicalName),
          eq(events.hiddenFromConsumer, false),
          isNull(events.firstMissingAt),
          eq(events.status, 'upcoming'),
          gte(events.date, todayInDenver()),
        ),
      )
      .orderBy(asc(events.date), asc(events.showTime), asc(events.id))
      .limit(1);
    if (!night) {
      return ctx.json({ success: false, error: 'Not found' }, 404);
    }

    const data: ArtistNextNightResponse = { eventId: night.eventId };
    return ctx.json({ success: true, data });
  },
);
