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
  /** When the fan marked it, ISO. Breaks a tie the way Concerts does. */
  attendingAt: string;
  /** What the user actually paid, when known. */
  priceFinal: number | null;
}

export interface PassportTally {
  name: string;
  count: number;
}

interface RecentTally {
  count: number;
  recency: number;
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

/**
 * Highest count wins; an exact tie resolves to whichever name was marked most
 * recently, then to the first one seen. This is the rule `computeHistoryStats`
 * in the API uses, so Concerts and the Passport name the same top genre.
 */
const topOf = (tallies: Map<string, RecentTally>): PassportTally | null => {
  let top: (PassportTally & RecentTally) | null = null;
  for (const [name, { count, recency }] of tallies) {
    if (
      top === null ||
      count > top.count ||
      (count === top.count && recency > top.recency)
    ) {
      top = { name, count, recency };
    }
  }
  return top === null ? null : { name: top.name, count: top.count };
};

const addTo = (
  tallies: Map<string, RecentTally>,
  name: string,
  attendingAt: string,
): void => {
  const stamp = Date.parse(attendingAt);
  const recency = Number.isNaN(stamp) ? 0 : stamp;
  const existing = tallies.get(name);
  tallies.set(name, {
    count: (existing?.count ?? 0) + 1,
    recency: Math.max(existing?.recency ?? 0, recency),
  });
};

export const passportStats = (shows: AttendedShow[]): PassportStats => {
  if (shows.length === 0) return emptyStats();

  const venues = new Set<string>();
  const artists = new Set<string>();
  const genreCounts = new Map<string, RecentTally>();
  const venueCounts = new Map<string, RecentTally>();
  let totalSpent = 0;
  // `YYYY-MM-DD` compares lexicographically, so the extremes need no `Date` at
  // all and no host-timezone drift can reach them (#596). Tracked in the same
  // pass as the tallies rather than by sorting a copy of the whole history.
  let first: AttendedShow | null = null;
  let last: AttendedShow | null = null;

  for (const show of shows) {
    venues.add(show.venue);
    artists.add(show.artist);
    addTo(venueCounts, show.venue, show.attendingAt);
    // A show with no genre is not a genre called "null" — it simply does not
    // vote. The prototype counted `undefined` as a bucket and could print it.
    if (show.genre !== null && show.genre !== '') {
      addTo(genreCounts, show.genre, show.attendingAt);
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
    topGenre: topOf(genreCounts),
    topVenue: topOf(venueCounts),
    first,
    last,
    totalSpent,
  };
};
