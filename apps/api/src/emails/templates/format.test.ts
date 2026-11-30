import { describe, expect, it } from 'vitest';

import { formatShowDate, formatShowTime, formatWeekRange } from './format.js';

describe('formatShowDate', () => {
  it('reads the date as a plain calendar date', () => {
    expect(formatShowDate('2026-11-17')).toBe('Tue, Nov 17');
  });
  it('returns an unreadable value unchanged', () => {
    expect(formatShowDate('nope')).toBe('nope');
  });
});

describe('formatShowTime', () => {
  it.each([
    ['20:00:00', '8 PM'],
    ['19:30:00', '7:30 PM'],
    ['00:00:00', '12 AM'],
    ['12:15:00', '12:15 PM'],
    ['09:05:00', '9:05 AM'],
  ])('%s -> %s', (input, expected) => {
    expect(formatShowTime(input)).toBe(expected);
  });
  it('is null when absent or unreadable', () => {
    expect(formatShowTime(null)).toBeNull();
    expect(formatShowTime('soon')).toBeNull();
    expect(formatShowTime('25:00:00')).toBeNull();
    expect(formatShowTime('12:99:00')).toBeNull();
  });
});

describe('formatWeekRange', () => {
  it('collapses the month within one month', () => {
    expect(formatWeekRange('2026-11-16', '2026-11-22')).toBe('Nov 16–22');
  });
  it('names both months across a boundary', () => {
    expect(formatWeekRange('2026-11-28', '2026-12-04')).toBe('Nov 28–Dec 4');
  });
});
