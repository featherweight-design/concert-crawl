import { describe, expect, it } from 'vitest';
import { passportAltText } from '../alt-text';
import type { AttendedShow } from '../stats';

const show = (
  index: number,
  over: Partial<AttendedShow> = {},
): AttendedShow => ({
  id: `s${index}`,
  artist: `Artist ${index}`,
  venue: `Venue ${index % 2}`,
  venueSlug: `v${index % 2}`,
  genre: 'punk',
  attendingAt: '2026-03-01T18:00:00.000Z',
  date: `2026-03-${String(20 - index).padStart(2, '0')}`,
  priceFinal: null,
  ...over,
});
const list = (count: number) =>
  Array.from({ length: count }, (_, i) => show(i));

describe('passportAltText', () => {
  it('names the stats and the first three drawn artists, oldest first', () => {
    expect(
      passportAltText({ shows: list(7), handle: '@huey', year: 2026 }),
    ).toBe(
      "@huey's Concert Crawl Passport, 2026: 7 nights at 2 Denver venues, top genre punk. Stamps for Artist 6, Artist 5, Artist 4 and 4 more.",
    );
  });

  it('names the venue and date for one night', () => {
    expect(
      passportAltText({ shows: [show(0)], handle: 'huey', year: 2026 }),
    ).toBe(
      "@huey's Concert Crawl Passport, 2026: 1 night at Venue 0 on Mar 20.",
    );
  });

  it('drops the top genre clause when nothing is genred', () => {
    expect(
      passportAltText({
        shows: [show(0, { genre: null }), show(1, { genre: null })],
        handle: 'huey',
        year: 2026,
      }),
    ).toContain('2 nights at 2 Denver venues. Stamps for');
  });

  it('uses @you and says so when there are no nights', () => {
    expect(passportAltText({ shows: [], handle: null, year: 2026 })).toBe(
      "@you's Concert Crawl Passport, 2026: no nights yet.",
    );
  });

  it('says "and N more" only when more nights exist than are named', () => {
    expect(
      passportAltText({ shows: list(2), handle: 'a', year: 2026 }),
    ).toContain('Stamps for Artist 1 and Artist 0.');
  });
});
