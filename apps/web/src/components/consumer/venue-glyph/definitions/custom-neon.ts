import type { VenueHeroSetting } from './venue-settings';

/**
 * The neon a venue's own glyph (not one of the drawn 21) is shown in on the
 * hero (admin addendum 6, item 1, `01/custom-hero-palette-spec`): the glyph
 * takes the palette of the setting it hangs in, so the hero always matches the
 * picker thumbnail chosen (`05/all-six-settings`). The drawn 21 each carry a
 * hand-picked colour per stroke (`VENUE_NEON`); a custom glyph has no such
 * table, so shape n takes stroke ((n - 1) mod 3) + 1 of its setting's three.
 * The hexes are the board's art colours.
 */
export interface CustomNeonPalette {
  ground: string;
  from: string;
  to: string;
  halo: { outer: string; inner: string };
  strokes: readonly [string, string, string];
}

export const CUSTOM_NEON: Readonly<
  Record<VenueHeroSetting, CustomNeonPalette>
> = {
  street: {
    ground: '#160D08', // fwd-allow-hex: board art colour
    from: '#FF6A3D', // fwd-allow-hex: board art colour
    to: '#FFB838', // fwd-allow-hex: board art colour
    halo: { outer: '#FFB838', inner: '#7AE6FF' }, // fwd-allow-hex: board art colour
    strokes: ['#FFB838', '#FF6A3D', '#7AE6FF'], // fwd-allow-hex: board art colour
  },
  outdoor: {
    ground: '#140C22', // fwd-allow-hex: board art colour
    from: '#FFB838', // fwd-allow-hex: board art colour
    to: '#FF6A3D', // fwd-allow-hex: board art colour
    halo: { outer: '#FF6A3D', inner: '#A075FF' }, // fwd-allow-hex: board art colour
    strokes: ['#FFB838', '#FF6A3D', '#A075FF'], // fwd-allow-hex: board art colour
  },
  arena: {
    ground: '#06101F', // fwd-allow-hex: board art colour
    from: '#4DA3FF', // fwd-allow-hex: board art colour
    to: '#7AE6FF', // fwd-allow-hex: board art colour
    halo: { outer: '#7AE6FF', inner: '#FF7BD4' }, // fwd-allow-hex: board art colour
    strokes: ['#7AE6FF', '#4DA3FF', '#FF7BD4'], // fwd-allow-hex: board art colour
  },
  theater: {
    ground: '#1A0B0A', // fwd-allow-hex: board art colour
    from: '#FFE36B', // fwd-allow-hex: board art colour
    to: '#FF6A3D', // fwd-allow-hex: board art colour
    halo: { outer: '#FF6A3D', inner: '#FF7BD4' }, // fwd-allow-hex: board art colour
    strokes: ['#FF6A3D', '#FFE36B', '#FF7BD4'], // fwd-allow-hex: board art colour
  },
  club: {
    ground: '#06121C', // fwd-allow-hex: board art colour
    from: '#FF7BD4', // fwd-allow-hex: board art colour
    to: '#7AE6FF', // fwd-allow-hex: board art colour
    halo: { outer: '#7AE6FF', inner: '#FFE36B' }, // fwd-allow-hex: board art colour
    strokes: ['#7AE6FF', '#FF7BD4', '#FFE36B'], // fwd-allow-hex: board art colour
  },
  gallery: {
    ground: '#120A1E', // fwd-allow-hex: board art colour
    from: '#C9F26E', // fwd-allow-hex: board art colour
    to: '#FF7BD4', // fwd-allow-hex: board art colour
    halo: { outer: '#FF7BD4', inner: '#7AE6FF' }, // fwd-allow-hex: board art colour
    strokes: ['#FF7BD4', '#C9F26E', '#7AE6FF'], // fwd-allow-hex: board art colour
  },
};

/** The colour of a custom glyph's `index`th shape (zero-based) in `setting`. */
export const customStrokeColour = (
  setting: VenueHeroSetting,
  index: number,
): string => {
  const { strokes } = CUSTOM_NEON[setting];
  return strokes[index % strokes.length] ?? strokes[0];
};
