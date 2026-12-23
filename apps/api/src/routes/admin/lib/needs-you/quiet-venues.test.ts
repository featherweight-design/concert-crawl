import { describe, expect, it } from 'vitest';
import { isOutdoor, offSeasonUntil, quietCause } from './quiet-venues.js';

const SUMMER = [0, 0, 0, 2, 9, 9, 9, 9, 5, 1, 0, 0];

describe('offSeasonUntil', () => {
  it('ends the season on the first month last year had shows again', () => {
    expect(
      offSeasonUntil({
        outdoor: false,
        monthsLastYear: SUMMER,
        today: '2026-12-23',
      }),
    ).toBe('2027-04-01');
    expect(
      offSeasonUntil({
        outdoor: false,
        monthsLastYear: SUMMER,
        today: '2026-02-10',
      }),
    ).toBe('2026-04-01');
  });

  it('is not a season when last year had shows this month, outdoor or not', () => {
    expect(
      offSeasonUntil({
        outdoor: true,
        monthsLastYear: Array.from({ length: 12 }, () => 3),
        today: '2026-12-23',
      }),
    ).toBeNull();
  });

  it('goes by an outdoor winter only when last year is unknown', () => {
    const base = { monthsLastYear: null, today: '2026-12-23' };
    expect(offSeasonUntil({ ...base, outdoor: true })).toBe('2027-04-01');
    expect(offSeasonUntil({ ...base, outdoor: false })).toBeNull();
    expect(
      offSeasonUntil({
        outdoor: true,
        monthsLastYear: null,
        today: '2026-07-01',
      }),
    ).toBeNull();
  });
});

describe('isOutdoor', () => {
  it('goes by whole words in the venue type', () => {
    expect(isOutdoor('Amphitheater')).toBe(true);
    expect(isOutdoor('Pavilion')).toBe(true);
    expect(isOutdoor('Sparks Theater')).toBe(false);
    expect(isOutdoor(null)).toBe(false);
  });
});

describe('quietCause', () => {
  const base = {
    eventsFound: 7,
    until: null,
    reader: 'json_ld',
    readersBefore: ['json_ld', 'json_ld', 'json_ld'],
  };

  it('puts another reader first, then the season, then a round count', () => {
    expect(quietCause({ ...base, until: '2027-04-01' }).cause).toBe(
      'off_season',
    );
    expect(quietCause({ ...base, until: '2027-04-01', reader: 'llm' })).toEqual(
      {
        cause: 'page_change',
        reader: 'llm',
        usualReader: 'json_ld',
      },
    );
    expect(quietCause({ ...base, eventsFound: 20 }).cause).toBe('cap');
  });

  it('says nothing when the run does not', () => {
    expect(quietCause(base).cause).toBeNull();
    // No reader was used by most of the runs before.
    expect(
      quietCause({ ...base, reader: 'llm', readersBefore: ['json_ld', null] })
        .cause,
    ).toBeNull();
  });
});
