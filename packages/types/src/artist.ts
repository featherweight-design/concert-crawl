// Artist page response contract (#1115, PR-D). Shared by the API handler and
// the web client so the route shell (PR-E) and the embed/follow surfaces
// (PR-F) consume exactly what `GET /v1/artists/:slug` emits.

import type { EventStatus } from './event-status.js';

/** An upcoming show for this artist, ascending by date. */
export interface ArtistShow {
  eventId: string;
  /**
   * A promoted fan sold-out report (isSoldOutSql). Optional because the web
   * and API deploy separately: a payload without it reads as not sold out.
   */
  isSoldOut?: boolean;
  /** `YYYY-MM-DD`, straight from `events.date` — no timezone conversion. */
  iso: string;
  /** `HH:MM:SS` local to the venue, or null when the crawl found no show time. */
  showTime: string | null;
  venue: string;
  venueSlug: string;
  /**
   * The venue's own icon, for its tile. Optional for the same reason as
   * `isSoldOut`: without it the tile falls back to the one drawn for the slug.
   */
  venueGlyphSvg?: string | null;
  city: string | null;
  /**
   * Cheapest corroborated tier, falling back to `events.ticketPriceMin`
   * whenever the event has no corroborated tier to aggregate — usually a
   * crawler-sourced price nobody has submitted against, though the fallback
   * turns on the absent tier rather than on how the scalar was written. Null
   * when unknown. Resolved through the price-aggregation helpers rather than
   * read off the event scalar, which holds whatever price was written last and
   * made this page quote a higher price than Event Detail (#1364/#1365/#1366).
   */
  price: number | null;
  /**
   * The artist page carries the artist, so the row promotes the tour name into
   * the title slot instead. Null falls the row back to the artist name.
   */
  tourName: string | null;
  /** Feeds the row's genre chip, which is this surface's only chip. */
  genres: string[];
  imageUrl: string | null;
  /**
   * Cancelled and postponed shows stay in the upcoming list — a show the
   * visitor is watching must not disappear at the moment it is cancelled,
   * which is the moment they most need to see it. The row carries its status
   * so the card renders the same treatment the events list does.
   */
  status: EventStatus;
}

/** A past show for this artist, descending by date. Prices are not surfaced. */
export interface ArtistPastShow {
  eventId: string;
  iso: string;
  venue: string;
  venueSlug: string;
  /** As on `ArtistShow`. */
  venueGlyphSvg?: string | null;
  city: string | null;
  /** The caller's own attendance: null when signed out. */
  attending: boolean | null;
}

/**
 * `count` MUST equal `past.length` and `venues` MUST be drawn from `past` —
 * the history line ("We've caught them N times: X, Y and Z") is rendered from this
 * object while the list below it is rendered from `past`, so any drift makes
 * the page contradict itself. Both are computed from one query.
 */
export interface ArtistHistory {
  count: number;
  /** Deduped venue names in first-seen (most-recent-first) order. */
  venues: string[];
}

export interface ArtistDetailResponse {
  artist: {
    name: string;
    slug: string;
    spotifyArtistId: string | null;
    photoUrl: string | null;
  };
  /** Upcoming shows, ascending. */
  shows: ArtistShow[];
  /** Past shows, descending. */
  past: ArtistPastShow[];
  /** More past nights exist beyond `past`: the page offers "Show older". */
  pastHasMore: boolean;
  history: ArtistHistory;
  /** Present only when the request carries a session. Null when anonymous. */
  following: boolean | null;
  /**
   * The signed-in viewer's open wrong-artist report on this artist, or null
   * (none open, or anonymous). Drives the card's reported state.
   */
  myOpenReport: ArtistReportSummary | null;
  /**
   * What the page is matched to, for the report sheet's compare panel. Null
   * when the artist has no Spotify match. `genres` is null when the match was
   * never genre-hydrated ("unknown", not "none").
   */
  match: ArtistMatchSummary | null;
}

export const ARTIST_REPORT_REASONS = [
  'different_artist',
  'wrong_photo',
  'not_an_artist',
  'other',
] as const;
export type ArtistReportReason = (typeof ARTIST_REPORT_REASONS)[number];

export const ARTIST_REPORT_NOTE_MAX = 280;
/** The longest Spotify link the report accepts; the form caps its input to match. */
export const ARTIST_REPORT_LINK_MAX = 300;

export interface ArtistReportSummary {
  id: string;
  reason: ArtistReportReason;
  createdAt: string;
}

export interface ArtistMatchSummary {
  spotifyArtistId: string;
  spotifyUrl: string;
  genres: string[] | null;
}

/**
 * One row of `GET /v1/search/artists` (#1115 PR-G) — an artist who has a page
 * worth landing on. Structurally distinct from the event-derived artist rows
 * the search palette already renders: these carry a `slug` and route to
 * `/artists/{slug}`, not to a filtered browse query.
 */
export interface ArtistSearchResult {
  name: string;
  slug: string;
  /** Cached Spotify image, or null — the row renders a glyph either way. */
  photoUrl: string | null;
  /** Consumer-visible upcoming shows. May be 0 for an artist with only past shows. */
  upcomingShowCount: number;
  /**
   * The soonest consumer-visible Denver date, or null when the artist has only
   * past shows — which is a normal state here, not a defect: search lists any
   * artist with at least one non-hidden event, past or upcoming, and "played
   * Denver before, nothing upcoming" is a perfectly good reason to follow
   * someone. Null exactly when `upcomingShowCount` is 0: both sides apply the
   * same forward-looking rule, a deactivated venue included.
   *
   * Same shape the suggestions endpoint returns, so a surface drawing rows
   * from either reads one field rather than two.
   */
  nextShow: FollowedArtistNextShow | null;
  /**
   * Whether the requesting viewer follows this artist, from ANY source. Always
   * `false` for an anonymous request — the search route stays public, so there
   * is no session to read.
   */
  following: boolean;
  /**
   * The artist's most common primary genre across their visible shows, for the
   * search row's chip. Null when none of their shows carries one; absent on an
   * older payload.
   */
  genre?: string | null;
}

/**
 * One row of `GET /v1/search/artists?scope=all` (artist-search plan PR 4): an
 * act the search box offers, ours or MusicBrainz's. Rows come in one ranked
 * list: our artists with shows, then our artists without shows, then acts from
 * the slim MusicBrainz table whose MBID no `artists` row holds yet. Our half is
 * drawn from the 25 best name matches, so it is not every act we hold. One of
 * ours with no MBID can sit beside its own MusicBrainz act; `disambiguation`
 * and `area` tell the two apart.
 *
 * Shares every field with `ArtistSearchResult` except `slug`, which is null
 * for a MusicBrainz-only act: it has no page until a follow creates its row.
 */
export interface ArtistSearchAllResult extends Omit<
  ArtistSearchResult,
  'slug'
> {
  /** Null exactly for a MusicBrainz-only act (`hasShows` false, `mbid` set). */
  slug: string | null;
  /** The MusicBrainz identity, or null for one of our artists not yet matched. */
  mbid: string | null;
  /** MusicBrainz's line for telling same-named acts apart, when it has one. */
  disambiguation: string | null;
  /** MusicBrainz's area name (a country, sometimes a city), when known. */
  area: string | null;
  /**
   * MusicBrainz's kind of act, for the preview's TYPE line. Only a person or
   * a group is carried; Orchestra, Choir, Character, Other and a missing
   * value are null. Always null for one of our own artists.
   */
  type: 'person' | 'group' | null;
  /**
   * Whether the act has at least one consumer-visible event, past or
   * upcoming: the same gate the default scope applies to every row.
   */
  hasShows: boolean;
}

/** Response body for POST/DELETE `/v1/artists/:slug/follow`. */
export interface ArtistFollowResponse {
  following: boolean;
}

/**
 * Response body for POST `/v1/artists/follow` (follow by MBID). The follow may
 * have just created the artist's row, so the client learns the slug here, to
 * open the page and to unfollow (`DELETE /v1/artists/:slug/follow`).
 */
export interface ArtistFollowByMbidResponse extends ArtistFollowResponse {
  slug: string;
}

/**
 * Every way a `user_artist_follows` row can come into existence. Ground truth
 * for `artistFollowSourceEnum` (`packages/db/src/schema/social.ts`), which is
 * declared from this tuple so the DB enum and the API contract cannot drift.
 * There is no bare `'spotify'` value — a Spotify-sourced follow is one of the
 * two `spotify_*` members.
 */
export const ARTIST_FOLLOW_SOURCES = [
  'manual',
  'spotify_followed',
  'spotify_top',
] as const;

export type ArtistFollowSource = (typeof ARTIST_FOLLOW_SOURCES)[number];

/**
 * The artist's next consumer-visible Denver date. Null on a `FollowedArtist`
 * is a normal, common case — "played Denver before, nothing upcoming" — not an
 * error, and the row still renders a live follow affordance (eng spec §5.1).
 */
export interface FollowedArtistNextShow {
  eventId: string;
  /** `YYYY-MM-DD`, straight from `events.date` — no timezone conversion. */
  iso: string;
  venue: string;
  venueSlug: string;
  /**
   * Cheapest corroborated tier, falling back to `events.ticketPriceMin`. Null
   * means no price is known; each surface words that itself, so this type does
   * not promise a phrase. Resolved through the price-aggregation helpers rather
   * than read off the event scalar, which holds whatever price was written last
   * and made every surface that reached for it disagree with Event Detail
   * (#1364/#1365/#1366).
   */
  price: number | null;
  /**
   * The show's raw genres (`events.genre`), lead first. Surfaces color the
   * card by the lead genre's Vibe bucket (B+ rule 2); empty when unknown.
   */
  genres: string[];
}

/** One row of `GET /v1/me/artist-follows`. */
export interface FollowedArtist {
  /** Display name from the follow row, not the projection. */
  name: string;
  /**
   * Null when no `artists` projection row matches (or it is hidden) — a
   * Spotify-synced follow for an act that has never been billed in Denver has
   * no page to route to. The UI renders the name without a link.
   */
  slug: string | null;
  canonicalName: string;
  photoUrl: string | null;
  source: ArtistFollowSource;
  /** ISO-8601 timestamp of `user_artist_follows.created_at`. */
  followedAt: string;
  nextShow: FollowedArtistNextShow | null;
}

/**
 * One row of `GET /v1/artists/suggestions` — a followable artist with at least
 * one upcoming consumer-visible Denver date. Every row is followable by
 * construction (it has a `slug`, so it has a projection row), which is why
 * `slug` is non-nullable here and nullable on `FollowedArtist`.
 */
export interface ArtistSuggestion {
  name: string;
  slug: string;
  photoUrl: string | null;
  /** Consumer-visible upcoming Denver shows. Always >= 1. */
  upcomingShowCount: number;
  /** Never null — a suggestion exists because it has an upcoming date. */
  nextShow: FollowedArtistNextShow;
  /**
   * Whether the requesting viewer already follows this artist. `null` when the
   * request is anonymous — there is no session to read, and `false` would be a
   * claim we cannot make.
   */
  following: boolean | null;
}

/** Default and hard cap on `GET /v1/artists/suggestions?limit=`. */
export const ARTIST_SUGGESTIONS_DEFAULT_LIMIT = 12;
export const ARTIST_SUGGESTIONS_MAX_LIMIT = 24;

/**
 * Per-slug outcome of `POST /v1/me/artist-follows/bulk`. `already_following`
 * is a SUCCESS — the endpoint is idempotent, so re-committing a selection that
 * partially landed is never a conflict.
 */
export type BulkFollowStatus =
  'followed' | 'already_following' | 'artist_not_found';

export interface BulkFollowResult {
  slug: string;
  status: BulkFollowStatus;
}

export interface BulkFollowResponse {
  results: BulkFollowResult[];
  /** Slugs newly followed by this call — the count of `status: 'followed'`. */
  followedCount: number;
}

/** Hard cap on `POST /v1/me/artist-follows/bulk` body length. */
export const BULK_FOLLOW_MAX_SLUGS = 50;

/**
 * GET /v1/artists/:slug/info (artist-search plan PR 6). Ships dark: no client
 * reads it until Design's no-shows artist page lands.
 *
 * `image` follows plan decision 5: the Spotify photo, then a Commons photo
 * whose file licence permits reuse, then null (the client draws the
 * IdentityArt plate). A Commons image always carries what its credit line
 * needs; a non-free or English-Wikipedia-only upload is never returned.
 */
export type ArtistInfoImage =
  | { source: 'spotify'; url: string }
  | {
      source: 'commons';
      /** A thumbnail on upload.wikimedia.org. */
      url: string;
      /** The file's author, as plain text. Null only for public-domain and CC0 files. */
      credit: string | null;
      /** The licence's short name, e.g. "CC BY-SA 4.0". */
      license: string;
      licenseUrl: string | null;
      /** The file's Commons description page, which the credit links to. */
      fileUrl: string;
    };

/** MusicBrainz facts from the slim table (plan decision 6, first tier). */
export interface ArtistInfoFacts {
  mbid: string;
  /** Person, Group, Orchestra, Choir, Character or Other. */
  type: string | null;
  area: string | null;
  disambiguation: string | null;
  links: {
    musicbrainz: string;
    wikidata: string | null;
    spotify: string | null;
  };
}

/**
 * The English Wikipedia lead summary, unmodified (plan decision 6, second
 * tier). The text is CC BY-SA, so it is only ever shown with its credit and
 * link: `articleUrl`, `license` and `licenseUrl` are part of the extract.
 */
export interface ArtistInfoSummary {
  extract: string;
  articleTitle: string;
  articleUrl: string;
  license: 'CC BY-SA 4.0';
  licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/';
}

/**
 * The human verdicts that say "there is no act here": Not an artist, and
 * Series (a recurring night). Each hides the row from every public artist
 * surface, the match job never picks it up again, and the reaper and the MBID
 * backfill leave it alone. Only "It's an artist" lifts one. Lives here so the
 * web admin and `@concert-crawl/db` read the one list.
 */
export const HIDING_MATCH_STATUSES = ['not_an_artist', 'series'] as const;

/**
 * `GET /v1/artists/:slug/next-night`: the next listed night of a row an admin
 * ruled a recurring Series, which its old artist URL redirects to.
 */
export interface ArtistNextNightResponse {
  eventId: string;
}

export interface ArtistInfoResponse {
  image: ArtistInfoImage | null;
  /** Null when the artist has no MBID or the slim table has no row for it. */
  facts: ArtistInfoFacts | null;
  /** Null when there is no Wikidata link, no English article, or Wikimedia did not answer. */
  summary: ArtistInfoSummary | null;
}
