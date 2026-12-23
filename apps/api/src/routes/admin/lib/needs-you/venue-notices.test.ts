import { describe, expect, it } from 'vitest';
import { isNotice } from './venue-notices.js';

describe('isNotice', () => {
  it('takes 5 shows at a big venue, whatever its size', () => {
    expect(isNotice(4, 96)).toBe(false);
    expect(isNotice(5, 95)).toBe(true);
  });

  it('takes a quarter of the listings when that is fewer than 5', () => {
    // 12 listed: a quarter is 3.
    expect(isNotice(2, 10)).toBe(false);
    expect(isNotice(3, 9)).toBe(true);
    // 9 listed: a quarter is 2.25, so 3.
    expect(isNotice(2, 7)).toBe(false);
  });

  it('never calls one show a notice', () => {
    expect(isNotice(1, 0)).toBe(false);
    expect(isNotice(1, 2)).toBe(false);
    expect(isNotice(2, 0)).toBe(true);
  });

  it('falls back to 5 when the listings are not known', () => {
    expect(isNotice(4, null)).toBe(false);
    expect(isNotice(5, null)).toBe(true);
  });
});
