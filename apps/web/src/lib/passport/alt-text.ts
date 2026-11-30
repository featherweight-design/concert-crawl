import { PASSPORT_COPY } from '@/components/consumer/passport/definitions/copy';
import { shareStampPage } from '@/lib/passport/share-fill';
import { passportHandle, stampDateParts } from '@/lib/passport/stamp';
import { passportStats, type AttendedShow } from '@/lib/passport/stats';

/** How many drawn artists the alt text names. */
const NAMED_ARTISTS = 3;

/** `MAR 14` as `Mar 14`: a screen reader says the word, not the letters. */
const spokenDate = (date: string): string => {
  const parts = stampDateParts(date);
  if (parts === null) return date;
  return `${parts.month.charAt(0)}${parts.month.slice(1).toLowerCase()} ${parts.day}`;
};

/**
 * The share image's alt text. The artists it names are the first three the
 * image draws (oldest first), so the text and the picture agree; the stats and
 * the "more" count cover every night.
 */
export const passportAltText = (params: {
  shows: readonly AttendedShow[];
  handle: string | null;
  year: number;
}): string => {
  const { alt } = PASSPORT_COPY;
  const lead = alt.lead(passportHandle(params.handle), params.year);
  const stats = passportStats([...params.shows]);

  if (stats.nights === 0) return `${lead}: ${alt.noNights}`;

  const only = stats.first;
  if (stats.nights === 1 && only !== null) {
    return `${lead}: ${alt.oneNight(only.venue, spokenDate(only.date))}`;
  }

  const drawn = shareStampPage(params.shows)
    .rows.flat()
    .flatMap((slot) => (slot.kind === 'night' ? [slot.show.artist] : []))
    .slice(0, NAMED_ARTISTS);
  const genre =
    stats.topGenre === null ? alt.noGenre : alt.topGenre(stats.topGenre.name);
  return `${lead}: ${alt.nights(stats.nights, stats.venues)}${genre}${alt.stamps(drawn, stats.nights - drawn.length)}`;
};
