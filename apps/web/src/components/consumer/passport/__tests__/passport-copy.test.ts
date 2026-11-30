import { describe, expect, it } from 'vitest';

import { CONSUMER_COPY } from '@/components/consumer/definitions/copy';
import { PASSPORT_COPY } from '@/components/consumer/passport/definitions/copy';

const COPY = CONSUMER_COPY.passport;

// `passport_book` / `passport_book_m`: the subtitle counts the stamps.
describe('passport copy', () => {
  it('counts nights, venues and pages in the subtitle', () => {
    expect(COPY.statsSubtitle(11, 8, 3)).toBe(
      '11 nights, 8 venues, three pages so far.',
    );
  });

  it('uses the singular for one, and digits past ten pages', () => {
    expect(COPY.statsSubtitle(1, 1, 1)).toBe(
      '1 night, 1 venue, one page so far.',
    );
    expect(COPY.statsSubtitle(44, 12, 12)).toBe(
      '44 nights, 12 venues, 12 pages so far.',
    );
  });

  it('reads the phone pager as "Page 3 · 11 nights", without "so far"', () => {
    expect(COPY.pageNights(3, 11)).toBe('Page 3 · 11 nights');
    expect(COPY.pageNights(1, 1)).toBe('Page 1 · 1 night');
  });

  it('writes the share image alt text without em-dashes', () => {
    const { alt } = PASSPORT_COPY;
    const lines = [
      alt.lead('@hugh', 2026),
      alt.noNights,
      alt.oneNight('Red Rocks', 'Mar 14'),
      alt.nights(3, 1),
      alt.topGenre('indie'),
      alt.stamps(['A', 'B', 'C'], 4),
    ];
    for (const line of lines) expect(line).not.toContain('\u2014');
  });

  it('names a singular venue and joins two or three artists', () => {
    const { alt } = PASSPORT_COPY;
    expect(alt.nights(2, 1)).toBe('2 nights at 1 Denver venue');
    expect(alt.stamps(['A', 'B', 'C'], 0)).toBe(' Stamps for A, B and C.');
    expect(alt.stamps(['A', 'B', 'C'], 4)).toBe(
      ' Stamps for A, B, C and 4 more.',
    );
  });
});
