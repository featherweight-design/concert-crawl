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

/** Where an own icon hangs with no setting stored and no drawn venue's to keep (addendum 6, item 2). */
const DEFAULT_SETTING: VenueHeroSetting = 'street';

/** Whether the venue has any hero art of its own, so a caller can drop its initials. */
export const hasVenueSign = ({
  slug,
  glyphSvg,
  heroSetting,
}: Pick<VenueSignProps, 'slug' | 'glyphSvg' | 'heroSetting'>): boolean =>
  venueGlyphKey(slug) !== null ||
  Boolean(heroSetting) ||
  (Boolean(glyphSvg) && validateGlyphSvg(glyphSvg ?? '').ok);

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
  const own = glyphSvg && validateGlyphSvg(glyphSvg).ok ? glyphSvg : null;
  const glyphKey = venueGlyphKey(slug);
  if (own === null && glyphKey !== null)
    return (
      <VenueNeonArt
        glyphKey={glyphKey}
        {...(heroSetting ? { setting: heroSetting } : {})}
        {...layout}
      />
    );
  if (own === null && !heroSetting) return fallback;
  return (
    <CustomNeonHero
      glyphSvg={own}
      setting={
        heroSetting ??
        (glyphKey === null ? DEFAULT_SETTING : VENUE_HERO_SETTINGS[glyphKey])
      }
      {...layout}
    />
  );
};
