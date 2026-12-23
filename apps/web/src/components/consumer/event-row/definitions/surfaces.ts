/**
 * Rule 1 — context subtraction. The surface declares what it already carries;
 * the row drops it. Adding a surface is an entry in this file and nothing else.
 */

export type RowSurface =
  'browse' | 'venue' | 'watching' | 'related' | 'crew' | 'crewLens' | 'artist';

/** The units line 3 can render, in reading order. */
export const WHEN_WHERE_UNITS = ['date', 'time', 'venue'] as const;
export type WhenWhereUnit = (typeof WHEN_WHERE_UNITS)[number];

/**
 * Only date and venue can be carried out of line 3. Time is never stated by a
 * page header or a page title, so no surface can subtract it. `artist` is
 * carried out of line 1 instead, which is why it is not a `WhenWhereUnit`.
 */
export type CarriedContext =
  Extract<WhenWhereUnit, 'date' | 'venue'> | 'artist';

export type MetaChipKind = 'crew' | 'series' | 'genre' | 'provenance';

/** The artwork's edge in px, at a wide row and at a narrow (<=360px) one. */
export interface RowArtSize {
  wide: number;
  narrow: number;
}

/**
 * Most rows give the narrow title column the 12px back by shrinking the art to
 * 44. The related list does not: the B+ event board (`bp-m-event_m_end`) draws
 * its rows at a 358px column with the full 56px ringed tile.
 */
const SHRINKING_ART: RowArtSize = { wide: 56, narrow: 44 };
const FULL_ART: RowArtSize = { wide: 56, narrow: 56 };

export interface SurfaceConfig {
  /** The artwork's size. Ring and clip follow it; nothing else keys on it. */
  artSize: RowArtSize;
  /** Context the surface states elsewhere, so the row must not repeat it. */
  carries: readonly CarriedContext[];
  /** Which chips compete for the meta budget, best claim first. */
  chipPriority: readonly MetaChipKind[];
  /** A trailing gutter is reserved only where the surface has a row action. */
  hasActionGutter: boolean;
  /** Cards with their own edge, versus rows separated by a divider. */
  carded: boolean;
  /** The saved-price delta is a Watching idea; a Browse price never goes green. */
  showsDelta: boolean;
  /**
   * Whether the surface's payload carries a price at all. A surface that does
   * not must suppress the slot rather than pass `null` through: the row reads
   * `null` as "to be announced", which is a claim about the show rather than
   * about what we fetched.
   */
  showsPrice: boolean;
  /**
   * Whether line 1 may carry a tour clause. A tour name helps someone deciding
   * between shows and is noise on a list of shows already decided on, so it is
   * a per-surface declaration exactly like the price slot rather than a
   * property of the data.
   */
  showsTour: boolean;
  /**
   * Line 1 renders the tour name at title weight and moves the artist to a
   * screen-reader span. Mutually exclusive with `showsTour`: a surface that
   * carries the artist has nothing left to hang a clause off.
   */
  promotesTour: boolean;
  /**
   * Whether the surface's payload can carry a support billing at all. This is
   * what `rowMin` keys the reserved height on, so it gates the render too —
   * a line 2 the reservation did not account for is a list that steps.
   */
  showsSupports: boolean;
}

export const SURFACES: Record<RowSurface, SurfaceConfig> = {
  // Date group headers run the list, so every row under one is that date.
  browse: {
    artSize: SHRINKING_ART,
    carries: ['date'],
    chipPriority: ['series', 'genre'],
    hasActionGutter: false,
    carded: true,
    showsDelta: false,
    showsPrice: true,
    showsTour: true,
    promotesTour: false,
    showsSupports: true,
  },
  // The venue is the page. Carded to match the B+ venue board (`bp-venue`).
  venue: {
    artSize: SHRINKING_ART,
    carries: ['venue'],
    chipPriority: ['series', 'genre'],
    hasActionGutter: false,
    carded: true,
    showsDelta: false,
    showsPrice: true,
    showsTour: true,
    promotesTour: false,
    showsSupports: true,
  },
  // "More at this venue" / "More from this artist" on event detail. The list
  // has no headers at all, so the row states everything.
  //
  // The B+ event board draws each row with the watch eye at the right and the
  // 56px ringed tile even at phone width. The gutter is a declaration, not a
  // promise: the signed-out event page renders no watch control, passes no
  // action, and so reserves no gutter.
  related: {
    artSize: FULL_ART,
    carries: [],
    chipPriority: ['series', 'genre'],
    hasActionGutter: true,
    carded: false,
    showsDelta: false,
    showsPrice: true,
    showsTour: true,
    promotesTour: false,
    showsSupports: true,
  },
  // Watching's group headers are loose windows ("This week"), not dates, so the
  // row is the only thing that can say when the show is.
  //
  // The only surface with no tour clause: Watching is a list of shows already
  // decided on, so a tour name buys nothing and the room goes to the units the
  // row alone can state.
  //
  // B+ dropped the Stale price chip everywhere. Staleness itself still drives
  // the price surfaces that word it. The series label leads, as on every other
  // row (Hugh, 2026-12-23): on a phone it wins the room over provenance. Then
  // provenance (`bp-watching`) and genre (the more-st-rows board), within the
  // two-chip budget.
  watching: {
    artSize: SHRINKING_ART,
    carries: [],
    chipPriority: ['series', 'provenance', 'genre'],
    hasActionGutter: true,
    carded: true,
    showsDelta: true,
    showsPrice: true,
    showsTour: false,
    promotesTour: false,
    showsSupports: false,
  },
  // The crew home. Both crew surfaces are discovery — shows someone else is
  // going to, which you have not decided on — so they take the tour clause on
  // the same grounds as Browse. The handoff's surface table predates both and
  // names neither; defaulting them to Browse's behaviour is the ruling.
  //
  // Date headers run Coming up exactly as they run Browse, and
  // `CrewShow` carries no price, so the slot is suppressed rather than left to
  // announce a "TBA" the show never earned.
  crew: {
    artSize: SHRINKING_ART,
    carries: ['date'],
    chipPriority: ['crew', 'genre'],
    hasActionGutter: false,
    carded: false,
    showsDelta: false,
    showsPrice: false,
    showsTour: true,
    promotesTour: false,
    showsSupports: false,
  },
  // Browse under a crew lens. The list is Browse's own date-grouped list, so
  // the date is carried exactly as it is there; the price is suppressed for
  // the same reason as `crew`, because the lens feed is the crew shows query.
  //
  // The crew chip ranks first, which is the whole of decision 5: the budget is
  // two chips, so a row with crew presence pushes `genre`, last in the
  // priority, out by ordering alone. There is no removal rule to keep in
  // sync: a row with no crew chip gets `genre` back for free.
  crewLens: {
    artSize: SHRINKING_ART,
    carries: ['date'],
    chipPriority: ['crew', 'genre'],
    hasActionGutter: false,
    carded: false,
    showsDelta: false,
    showsPrice: false,
    showsTour: true,
    promotesTour: false,
    showsSupports: false,
  },
  // The artist page states the artist in its header, so the row subtracts it
  // from line 1 and the tour name takes the slot instead — the one surface
  // where the tour is the most distinguishing thing on the row. `following`
  // leaves the chip priority on the same grounds: the page has its own follow
  // control, so a chip repeating it says nothing the header did not.
  //
  // The list has no date headers, so line 3 still states date, time and venue.
  artist: {
    artSize: SHRINKING_ART,
    carries: ['artist'],
    chipPriority: ['genre'],
    hasActionGutter: true,
    carded: false,
    showsDelta: false,
    showsPrice: true,
    showsTour: false,
    promotesTour: true,
    showsSupports: false,
  },
};

export function whenWhereUnits(surface: RowSurface): WhenWhereUnit[] {
  const { carries } = SURFACES[surface];
  return WHEN_WHERE_UNITS.filter(
    (unit) => !carries.some((carried) => carried === unit),
  );
}
