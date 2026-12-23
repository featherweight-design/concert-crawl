import { describe, expect, it } from 'vitest';
import { SHARE_TILTS, shareStampPage } from '../share-fill';
import type { AttendedShow } from '../stats';

const shows = (count: number): AttendedShow[] =>
  Array.from({ length: count }, (_, index) => ({
    id: `s${index}`,
    artist: `A${index}`,
    venue: 'V',
    venueSlug: 'v',
    genre: null,
    // newest first, as toAttendedShows leaves them
    attendingAt: '2026-01-01T18:00:00.000Z',
    date: `2026-01-${String(30 - index).padStart(2, '0')}`,
    priceFinal: null,
  }));

const shape = (nights: number) => {
  const page = shareStampPage(shows(nights));
  return {
    cols: page.cols,
    stamp: page.stamp,
    rows: page.rows.length,
    slots: page.rows.flat().length,
  };
};

describe('shareStampPage: the fill rule table', () => {
  it.each([
    [1, 1, 1, 400],
    [2, 2, 1, 330],
    [3, 2, 2, 250],
    [4, 2, 2, 250],
    [5, 3, 2, 236],
    [6, 3, 2, 236],
    [7, 3, 3, 182],
    [9, 3, 3, 182],
    [10, 4, 3, 172],
    [12, 4, 3, 172],
    [13, 4, 4, 136],
    [16, 4, 4, 136],
    [17, 5, 4, 132],
    [20, 5, 4, 132],
    [21, 5, 4, 132],
    [60, 5, 4, 132],
  ])('%i nights: %i cols, %i rows, %ipx', (nights, cols, rows, stamp) => {
    expect(shape(nights)).toMatchObject({ cols, rows, stamp });
  });

  it('draws oldest first', () => {
    const slots = shareStampPage(shows(3)).rows.flat();
    expect(
      slots.map((slot) => (slot.kind === 'night' ? slot.show.id : '+')),
    ).toEqual(['s2', 's1', 's0']);
  });

  it('uses the ten share tilts in order, repeating', () => {
    const slots = shareStampPage(shows(12)).rows.flat();
    const tilts = slots.map((slot) => (slot.kind === 'night' ? slot.tilt : 0));
    expect(tilts.slice(0, 10)).toEqual([...SHARE_TILTS]);
    expect(tilts[10]).toBe(SHARE_TILTS[0]);
  });

  it('centres a short last row by leaving it short, never padded', () => {
    expect(shareStampPage(shows(5)).rows.map((row) => row.length)).toEqual([
      3, 2,
    ]);
  });

  it('draws the newest 19 then a "+N" counting every night left out', () => {
    const page = shareStampPage(shows(24));
    const slots = page.rows.flat();
    expect(slots).toHaveLength(20);
    expect(slots.at(-1)).toEqual({ kind: 'more', count: 5 });
    const first = slots[0];
    // The newest 19 of 24 are s0..s18; oldest of those (s18) draws first.
    expect(first?.kind === 'night' && first.show.id).toBe('s18');
  });

  it('exactly 20 nights has no "+N" stamp', () => {
    expect(
      shareStampPage(shows(20))
        .rows.flat()
        .some((slot) => slot.kind === 'more'),
    ).toBe(false);
  });
});
