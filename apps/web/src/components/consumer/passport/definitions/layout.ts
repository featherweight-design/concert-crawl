/**
 * The Passport share image's bands, in the 1080 design's pixels (addendum 8,
 * 03). These numbers are the design: the head, the stamp page and the foot are
 * drawn to them, and the two dashed gutters take the last four pixels.
 *
 * The file is drawn at 2x and displayed at 1x, because a phone that paints a
 * 1080 card into a 3x viewport upscales it and the stamp lettering goes soft.
 * Every length is multiplied, so proportions are identical.
 */
export const PASSPORT_CARD = {
  size: 1080,
  padX: 64,
  headHeight: 236,
  pageHeight: 596,
  footHeight: 244,
  /** One dashed rule between two bands. */
  gutter: 2,
  avatar: 84,
  avatarRing: 3,
} as const;

export const PASSPORT_PRINT_SCALE = 2;
