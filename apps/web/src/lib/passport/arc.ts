/**
 * How an artist's name sits on a stamp's top arc (addendum 8, 03 "long
 * names"). The booklet and the share image draw the same stamp, so they share
 * this rule instead of keeping two copies of it.
 *
 * Up to 18 characters the name is set at the base size, 7.5% of the stamp.
 * From 19 to 24 it shrinks to fit the same arc, never below 5.5%. Past 24 it is
 * cut at the last space before the 23rd character and ends with an ellipsis,
 * mid-word only when one word is longer than 23.
 */

/** The longest name the arc takes at the base size. */
const BASE_FIT_CHARS = 18;
/** The longest name the arc takes at all, ellipsis included. */
const MAX_CHARS = 24;
/** Where a cut name breaks: before this character. */
const CUT_AT = 23;
const BASE_PERCENT = 0.075;
const FLOOR_PERCENT = 0.055;

export const fitArtistName = (artist: string): string => {
  // By code point, so an astral character is one letter here and in the
  // callers' counts, and a cut never splits a surrogate pair.
  const upper = Array.from(artist.toUpperCase());
  if (upper.length <= MAX_CHARS) {
    return upper.join('');
  }
  const head = upper.slice(0, CUT_AT).join('');
  const space = head.lastIndexOf(' ');
  return `${(space > 0 ? head.slice(0, space) : head).trimEnd()}…`;
};

/** The arc's font size as a fraction of the stamp, for an already fitted name. */
export const arcFontFraction = (charCount: number): number =>
  Math.max(
    FLOOR_PERCENT,
    Math.min(BASE_PERCENT, (BASE_PERCENT * BASE_FIT_CHARS) / charCount),
  );

/** The board's 1.5 tracking at its 9.3 arc size, as a fraction of the arc's size. */
export const ARC_TRACKING = 1.5 / 9.3;

/** The base size, which the booklet's 9.3 / 124 and the share stamp both use. */
export const ARC_BASE_FRACTION = BASE_PERCENT;
