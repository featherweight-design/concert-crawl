// @vitest-environment jsdom

import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

import { mrzLine, PassportCard } from '../PassportCard';
import { PASSPORT_CARD } from '../definitions/layout';
import { PASSPORT_COPY } from '../definitions/copy';
import { arcLetters } from '../PassportShareStamp';
import { THEMES, THEME_NAMES } from '@/theme/themes';
import type { AttendedShow } from '@/lib/passport/stats';

afterEach(cleanup);

const show = (
  index: number,
  over: Partial<AttendedShow> = {},
): AttendedShow => ({
  id: `show-${index}`,
  artist: `Artist ${index}`,
  venue: `Venue ${index}`,
  venueSlug: `venue-${index}`,
  genre: 'punk',
  date: '2026-03-14',
  attendingAt: '2026-03-01T18:00:00.000Z',
  priceFinal: 20,
  ...over,
});

const shows = (count: number): AttendedShow[] =>
  Array.from({ length: count }, (_, i) => show(i));

const mount = (
  props: Partial<React.ComponentProps<typeof PassportCard>> = {},
) =>
  render(
    <PassportCard
      shows={shows(4)}
      tokens={THEMES.electric}
      theme="electric"
      handle="huey"
      avatarColor={null}
      photo={null}
      year={2026}
      {...props}
    />,
  );

const stampCount = (container: HTMLElement): number =>
  container.querySelectorAll('[data-passport-share-stamp]').length;

describe('<PassportCard /> the booklet card', () => {
  it('prints the year alongside the passport eyebrow', () => {
    mount();
    expect(screen.getByText(`${PASSPORT_COPY.eyebrow} · 2026`)).toBeTruthy();
  });

  it('prints the handle it was given and DENVER with the since date', () => {
    mount({ handle: '@huey' });
    expect(screen.getByText('@huey')).toBeTruthy();
    expect(
      screen.getByText(`${PASSPORT_COPY.city} · SINCE MAR 2026`),
    ).toBeTruthy();
  });

  it('falls back to @you and the MRZ line reads YOU', () => {
    const { container } = mount({ handle: null });
    expect(screen.getByText(PASSPORT_COPY.fallbackHandle)).toBeTruthy();
    expect(container.textContent).toContain('<<YOU<<<<');
  });

  it('never prints an email or a real name', () => {
    const { container } = mount({ handle: null });
    expect(container.textContent).not.toMatch(/@.+\./);
  });

  it('prints the stats derived from every night, not the drawn ones', () => {
    mount({
      shows: [
        show(1, {
          venue: 'Bluebird',
          venueSlug: 'bluebird-theater',
          genre: 'punk',
        }),
        show(2, {
          venue: 'Bluebird',
          venueSlug: 'bluebird-theater',
          genre: 'punk',
        }),
        show(3, { venue: 'Ogden', venueSlug: 'ogden-theatre', genre: 'jazz' }),
      ],
    });
    // A digit in an artist's arc letters is also a lone "3": read each stat
    // as the value above its own label.
    const valueOf = (label: string) =>
      screen.getByText(label).previousElementSibling?.textContent;
    expect(valueOf(PASSPORT_COPY.statNights)).toBe('3');
    expect(valueOf(PASSPORT_COPY.statVenues)).toBe('2');
    expect(screen.getByText('punk')).toBeTruthy();
  });

  it('singularises a one-night passport', () => {
    mount({ shows: [show(1)] });
    expect(screen.getByText(PASSPORT_COPY.statNight)).toBeTruthy();
    expect(screen.getByText(PASSPORT_COPY.statVenue)).toBeTruthy();
  });

  it('dashes the top genre when nothing is genred', () => {
    mount({ shows: [show(1, { genre: null })] });
    expect(screen.getByText(PASSPORT_COPY.noGenre)).toBeTruthy();
  });

  it('renders an empty passport without a stamp or a throw', () => {
    const { container } = mount({ shows: [] });
    expect(stampCount(container)).toBe(0);
  });

  describe('the stamp page', () => {
    it('draws one stamp per night up to 20 and no "more" stamp', () => {
      const { container } = mount({ shows: shows(20) });
      expect(stampCount(container)).toBe(20);
      expect(screen.queryByText(PASSPORT_COPY.moreNights)).toBeNull();
    });

    it('draws the newest 19 and "+N MORE NIGHTS" from 21 up', () => {
      const { container } = mount({ shows: shows(24) });
      expect(stampCount(container)).toBe(19);
      expect(screen.getByText('+5')).toBeTruthy();
      expect(screen.getByText(PASSPORT_COPY.moreNights)).toBeTruthy();
    });

    it('is the booklet stamp: rings, the glyph, the arc letters and the date', () => {
      const { container } = mount({
        shows: [
          show(1, { artist: 'Khruangbin', venueSlug: 'the-church-nightclub' }),
        ],
      });
      const stamp = container.querySelector('[data-passport-share-stamp]');
      // The two rings, plus any circles in the venue's glyph.
      expect(stamp?.querySelectorAll('circle').length).toBeGreaterThanOrEqual(
        2,
      );
      expect(stamp?.querySelector('svg')?.getAttribute('viewBox')).toBe(
        '0 0 124 124',
      );
      expect(stamp?.textContent).toContain('KHRUANGBIN'.slice(0, 1));
      expect(stamp?.textContent).toContain('MAR 14');
    });

    it('uses no filter, backdrop blur, CSS variable or textPath', () => {
      const { container } = mount({ shows: shows(7) });
      const html = container.innerHTML;
      expect(html).not.toContain('drop-shadow');
      expect(html).not.toContain('backdrop-filter');
      expect(html).not.toContain('var(--');
      expect(html).not.toContain('textPath');
      expect(html).not.toContain('<filter');
    });
  });

  describe('bands', () => {
    it('adds up to the square with the two dashed gutters', () => {
      expect(
        PASSPORT_CARD.headHeight +
          PASSPORT_CARD.pageHeight +
          PASSPORT_CARD.footHeight +
          PASSPORT_CARD.gutter * 2,
      ).toBe(PASSPORT_CARD.size);
    });

    it('draws at 2x by default: every length doubles', () => {
      const { container } = mount();
      const root = container.firstElementChild;
      if (!(root instanceof HTMLElement)) throw new Error('no root');
      expect(root.style.width).toBe(`${PASSPORT_CARD.size * 2}px`);
    });
  });

  describe('the MRZ line', () => {
    it('pads to a fixed width with trailing <', () => {
      expect(mrzLine('P<CCRAWL<<HUEY')).toHaveLength(44);
      expect(mrzLine('P<CCRAWL<<HUEY').endsWith('<<<<<')).toBe(true);
    });

    it('never cuts a line longer than the width', () => {
      const long = 'X'.repeat(50);
      expect(mrzLine(long)).toBe(long);
    });
  });

  describe('the arc letters', () => {
    it('sit symmetrically about the crown', () => {
      const letters = arcLetters('ABCD', 9.3);
      expect(letters[0]?.angle).toBeCloseTo(-(letters[3]?.angle ?? 0));
      expect(letters[1]?.angle).toBeCloseTo(-(letters[2]?.angle ?? 0));
    });
  });

  describe('avatar', () => {
    it('draws the initial with no photo', () => {
      mount({ handle: 'huey' });
      expect(screen.getByText('H')).toBeTruthy();
    });

    it('draws the photo, inlined, when there is one', () => {
      const { container } = mount({ photo: 'data:image/png;base64,AAAA' });
      expect(container.querySelector('img')?.getAttribute('src')).toBe(
        'data:image/png;base64,AAAA',
      );
    });
  });

  describe('nine-theme matrix', () => {
    it.each(THEME_NAMES)('renders %s', (name) => {
      expect(() =>
        mount({ tokens: THEMES[name], theme: name, shows: shows(24) }),
      ).not.toThrow();
    });
  });
});
