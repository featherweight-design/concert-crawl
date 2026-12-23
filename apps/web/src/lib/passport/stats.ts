/**
 * Every number the Passport prints derives from this module.
 *
 * Ported from the `h_stats` prototype in
 * `design/design_handoff_shareable_cards/history-data.jsx`. The prototype read
 * a global fixture array; this takes a typed input so the card, the PNG route
 * and Concert History all compute the same totals from real rows.
 */

export interface AttendedShow {
  id: string;
  artist: string;
  venue: string;
  /** Picks the stamp's glyph and colours (B+ rule 4: a stamp is its venue's). */
  venueSlug: string;
  genre: string | null;
  /** The event's local calendar date, `YYYY-MM-DD`. */
  date: string;
  /** What the user actually paid, when known. */
  priceFinal: number | null;
  /** When the fan marked it, an ISO instant. Breaks a tie between genres or venues. */
  attendingAt?: string;
}

export interface PassportTally {
  name: string;
  count: number;
}

export interface PassportStats {
  nights: number;
  venues: number;
  artists: number;
  topGenre: PassportTally | null;
  topVenue: PassportTally | null;
  first: AttendedShow | null;
  last: AttendedShow | null;
  totalSpent: number;
}

/**
 * Built per call rather than shared: `PassportStats` is a plain mutable object,
 * so one caller adjusting a field on a returned zero-passport would change what
 * every later empty history reports.
 */
const emptyStats = (): PassportStats => ({
  nights: 0,
  venues: 0,
  artists: 0,
  topGenre: null,
  topVenue: null,
  first: null,
  last: null,
  totalSpent: 0,
});

interface Votes {
  count: number;
  /** The newest mark behind this name, in ms; 0 when unknown. */
  recency: number;
}

const vote = (votes: Map<string, Votes>, name: string, recency: number) => {
  const seen = votes.get(name);
  votes.set(name, {
    count: (seen?.count ?? 0) + 1,
    recency: Math.max(seen?.recency ?? 0, recency),
  });
};

/**
 * Highest count wins; a tie goes to the name marked most recently, the rule
 * Concerts uses (`topBy` in `apps/api/src/lib/history-stats.ts`), so the two
 * pages never name different top genres. Still tied: whichever was seen first.
 */
const topOf = (votes: Map<string, Votes>): PassportTally | null => {
  let top: (PassportTally & Votes) | null = null;
  for (const [name, { count, recency }] of votes) {
    if (
      top === null ||
      count > top.count ||
      (count === top.count && recency > top.recency)
    ) {
      top = { name, count, recency };
    }
  }
  return top && { name: top.name, count: top.count };
};

export const passportStats = (shows: AttendedShow[]): PassportStats => {
  if (shows.length === 0) return emptyStats();

  const venues = new Set<string>();
  const artists = new Set<string>();
  const genreVotes = new Map<string, Votes>();
  const venueVotes = new Map<string, Votes>();
  let totalSpent = 0;
  // `YYYY-MM-DD` compares lexicographically, so the extremes need no `Date` at
  // all and no host-timezone drift can reach them (#596). Tracked in the same
  // pass as the tallies rather than by sorting a copy of the whole history.
  let first: AttendedShow | null = null;
  let last: AttendedShow | null = null;

  for (const show of shows) {
    venues.add(show.venue);
    artists.add(show.artist);
    const marked = Date.parse(show.attendingAt ?? '');
    const recency = Number.isNaN(marked) ? 0 : marked;
    vote(venueVotes, show.venue, recency);
    // A show with no genre is not a genre called "null" — it simply does not
    // vote. The prototype counted `undefined` as a bucket and could print it.
    if (show.genre !== null && show.genre !== '') {
      vote(genreVotes, show.genre, recency);
    }
    if (show.priceFinal !== null) totalSpent += show.priceFinal;
    // Strict on `first` and loose on `last` keeps the ties resolving the way a
    // stable sort did: the earliest-listed row of a shared date wins `first`,
    // the latest-listed wins `last`.
    if (first === null || show.date < first.date) first = show;
    if (last === null || show.date >= last.date) last = show;
  }

  return {
    nights: shows.length,
    venues: venues.size,
    artists: artists.size,
    topGenre: topOf(genreVotes),
    topVenue: topOf(venueVotes),
    first,
    last,
    totalSpent,
  };
};
