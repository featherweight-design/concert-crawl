/**
 * Every string the Passport prints.
 *
 * The card is rendered server-side into a PNG, so a typo here ships inside an
 * image that is then cached — there is no DOM to inspect and no way for a
 * reader to select the text and tell us it is wrong.
 */
export const PASSPORT_COPY = {
  /** Header eyebrow. The year is appended by the card. */
  eyebrow: 'PASSPORT',
  /** Printed when the account has no handle. The Passport is never anonymous. */
  fallbackHandle: '@you',
  /** The dashed stamp that closes a full page: `+N` then this. */
  moreNights: 'MORE NIGHTS',
  /** The city on the ID head. The Passport is a Denver passport. */
  city: 'DENVER',
  statNight: 'night',
  statNights: 'nights',
  statVenue: 'venue',
  statVenues: 'venues',
  statTopGenre: 'top genre',
  /** Stands in for the top genre before anything has been genred. */
  noGenre: '—',
  /** Footer tag prefix, e.g. `SINCE MAR 2026`. */
  footerSincePrefix: 'SINCE',
  /**
   * The share image's alt text (addendum 8, 03). It goes out as the text line
   * where a share target takes text; the page draws no preview `<img>` for it.
   */
  alt: {
    /** `@hugh's Concert Crawl Passport, 2026` */
    lead: (handle: string, year: number) =>
      `${handle}'s Concert Crawl Passport, ${year}`,
    noNights: 'no nights yet.',
    oneNight: (venue: string, date: string) =>
      `1 night at ${venue} on ${date}.`,
    nights: (nights: number, venues: number) =>
      `${nights} nights at ${venues} Denver ${venues === 1 ? 'venue' : 'venues'}`,
    topGenre: (genre: string) => `, top genre ${genre}.`,
    noGenre: '.',
    stamps: (artists: readonly string[], rest: number) => {
      const named =
        artists.length > 1
          ? `${artists.slice(0, -1).join(', ')} and ${artists.at(-1)}`
          : (artists[0] ?? '');
      return rest > 0
        ? ` Stamps for ${artists.join(', ')} and ${rest} more.`
        : ` Stamps for ${named}.`;
    },
  },
} as const;
