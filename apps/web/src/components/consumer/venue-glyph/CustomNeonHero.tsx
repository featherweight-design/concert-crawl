import { useId, useMemo } from 'react';
import { GLYPH_STROKE_WIDTH, validateGlyphSvg } from '@concert-crawl/types';

import { CUSTOM_NEON, customStrokeColour } from './definitions/custom-neon';
import type { VenueHeroSetting } from './definitions/venue-settings';
import {
  signBoxClass,
  signSize,
  type VenueSignAlign,
} from './definitions/sign-layout';
import { VenueBackdrop } from './VenueBackdrop';
import { CustomShape } from './VenueGlyph';

interface CustomNeonHeroProps {
  /**
   * The venue's own `glyph_svg`; checked again here, never drawn as HTML. Null
   * draws the backdrop alone, for a venue with a setting and no icon.
   */
  glyphSvg: string | null;
  /** The backdrop family the glyph hangs in front of. */
  setting: VenueHeroSetting;
  /** Edge of the glyph's square, px. */
  glyphSize: number;
  /** A larger edge from `lg` up, as `VenueNeonArt`'s. */
  glyphSizeSm?: number;
  /** Where the sign sits, as `VenueNeonArt`'s. */
  align?: VenueSignAlign;
  /** Draw the wide scene from `lg` up; the flagship cards turn it off. */
  wide?: boolean;
}

/**
 * The venue page hero for a venue with its own glyph, saved over any drawn for
 * its slug: the glyph in neon, in the palette of the backdrop it hangs
 * in (`CUSTOM_NEON[setting]`). The Icon step previews it before the glyph is
 * saved. Fills its positioned parent. Decorative.
 */
export function CustomNeonHero({
  glyphSvg,
  setting,
  glyphSize,
  glyphSizeSm,
  align = 'center',
  wide = true,
}: CustomNeonHeroProps) {
  const uid = useId().replace(/:/g, '');
  const glowId = `cn${uid}f`;
  const checked = useMemo(
    () => (glyphSvg === null ? null : validateGlyphSvg(glyphSvg)),
    [glyphSvg],
  );
  const { ground, from, to, halo } = CUSTOM_NEON[setting];
  return (
    <div
      aria-hidden="true"
      data-venue-neon="custom"
      data-venue-setting={setting}
      style={{
        position: 'absolute',
        inset: 0,
        overflow: 'hidden',
        background: ground,
      }}
    >
      <VenueBackdrop
        setting={setting}
        from={from}
        to={to}
        ground={ground}
        uid={uid}
        wide={wide}
      />
      <div className={signBoxClass(align)}>
        {checked?.ok && (
          <svg
            viewBox="-2 -2 28 28"
            focusable="false"
            data-venue-glyph="custom"
            {...signSize(glyphSize, glyphSizeSm)}
          >
            <defs>
              <filter id={glowId} x="-50%" y="-50%" width="200%" height="200%">
                <feGaussianBlur stdDeviation="0.45" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>
            <circle
              cx={12}
              cy={12}
              r={14}
              fill={halo.outer}
              fillOpacity={0.1}
            />
            <circle
              cx={12}
              cy={12}
              r={8.67}
              fill={halo.inner}
              fillOpacity={0.1}
            />
            <g
              filter={`url(#${glowId})`}
              fill="none"
              strokeWidth={GLYPH_STROKE_WIDTH * 0.6}
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              {checked.shapes.map((shape, i) => (
                <g key={i} stroke={customStrokeColour(setting, i)}>
                  <CustomShape shape={shape} />
                </g>
              ))}
            </g>
          </svg>
        )}
      </div>
    </div>
  );
}
