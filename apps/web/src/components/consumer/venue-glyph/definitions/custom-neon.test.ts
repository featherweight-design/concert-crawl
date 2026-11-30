import { describe, expect, it } from 'vitest';

import { CUSTOM_NEON, customStrokeColour } from './custom-neon';
import type { VenueHeroSetting } from './venue-settings';

const SETTINGS: VenueHeroSetting[] = [
  'street',
  'outdoor',
  'arena',
  'theater',
  'club',
  'gallery',
];

describe('CUSTOM_NEON', () => {
  it('has a palette per setting with three strokes', () => {
    for (const setting of SETTINGS) {
      expect(CUSTOM_NEON[setting].strokes).toHaveLength(3);
    }
  });

  it('gives shape n stroke ((n - 1) mod 3) + 1, lead first', () => {
    const { strokes } = CUSTOM_NEON.arena;
    expect(customStrokeColour('arena', 0)).toBe(strokes[0]);
    expect(customStrokeColour('arena', 2)).toBe(strokes[2]);
    expect(customStrokeColour('arena', 3)).toBe(strokes[0]);
  });

  it('differs between settings', () => {
    expect(CUSTOM_NEON.street.ground).not.toBe(CUSTOM_NEON.club.ground);
  });
});
