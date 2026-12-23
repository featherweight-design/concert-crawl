import type { ReactNode } from 'react';
import { validateGlyphSvg } from '@concert-crawl/types';

import { CustomNeonHero } from './CustomNeonHero';
import type { VenueSignAlign } from './definitions/sign-layout';
import { venueGlyphKey } from './definitions/venue-glyph-keys';
import {
  VENUE_HERO_SETTINGS,
  type VenueHeroSetting,
} from './definitions/venue-settings';
import { VenueNeonArt } from './VenueNeonArt';

interface VenueSignProps {
  slug: string;
  /** The venue's own icon; it wins over the one drawn for its slug. */
  glyphSvg?: string | null | undefined;
  /** The backdrop an admin picked; null keeps the board's for a drawn venue. */
  heroSetting?: VenueHeroSetting | null | undefined;
  glyphSize: number;
  glyphSizeSm?: number;
  align?: VenueSignAlign;
  /** What a venue with no icon and no backdrop shows. */
  fallback: ReactNode;
}

/** The venue's own icon when it passes the style check, else null. */
export const ownGlyph = (glyphSvg: string | null | undefined): string | null =>
  glyphSvg && validateGlyphSvg(glyphSvg).ok ? glyphSvg : null;

/** Whether the venue has a sign, own or drawn, so a caller can drop its initials. */
export const hasVenueSign = ({
  slug,
  glyphSvg,
}: Pick<VenueSignProps, 'slug' | 'glyphSvg'>): boolean =>
  venueGlyphKey(slug) !== null || ownGlyph(glyphSvg) !== null;

/**
 * The backdrop a venue's hero shows: the one picked for it, else the drawn
 * venue's, else Street behind an own icon (addendum 6, item 2), else none.
 */
export const venueHeroSetting = ({
  slug,
  glyphSvg,
  heroSetting,
}: Pick<
  VenueSignProps,
  'slug' | 'glyphSvg' | 'heroSetting'
>): VenueHeroSetting | null => {
  const glyphKey = venueGlyphKey(slug);
  return (
    heroSetting ??
    (glyphKey !== null
      ? VENUE_HERO_SETTINGS[glyphKey]
      : ownGlyph(glyphSvg) !== null
        ? 'street'
        : null)
  );
};

/**
 * A venue's hero art, whichever it has: its own icon in neon, the sign drawn
 * for its slug, or the backdrop alone. Fills its positioned parent.
 */
export const VenueSign = ({
  slug,
  glyphSvg,
  heroSetting,
  fallback,
  ...layout
}: VenueSignProps) => {
  const own = ownGlyph(glyphSvg);
  const glyphKey = venueGlyphKey(slug);
  const setting = venueHeroSetting({ slug, glyphSvg, heroSetting });
  if (setting === null) return fallback;
  if (own === null && glyphKey !== null)
    return <VenueNeonArt glyphKey={glyphKey} setting={setting} {...layout} />;
  return (
    <CustomNeonHero
      glyphSvg={own}
      setting={setting}
      // Only the page hero, which grows its sign, is wide enough for that scene.
      wide={layout.glyphSizeSm !== undefined}
      {...layout}
    />
  );
};
