import React from 'react';
import { IdentityArtPrint } from '@/components/consumer/identity-art/IdentityArtPrint';
import { venueGlyphKey } from '@/components/consumer/venue-glyph';
import { GlyphShapes } from '@/components/consumer/venue-glyph/VenueGlyph';
import { arcFontFraction, fitArtistName } from '@/lib/passport/arc';
import {
  stampColorsFor,
  stampDateParts,
  stampRingFor,
} from '@/lib/passport/stamp';
import type { AttendedShow } from '@/lib/passport/stats';
import type { ThemeName } from '@/theme/themes';

// The booklet's ink stamp for satori. It is the same stamp on the same 124-unit
// board (`BookletStamp`), drawn with what satori can render: the rings and the
// glyph in one filterless <svg>, resolved hex in place of CSS variables, and
// the artist set letter by letter along the arc, because satori draws an SVG as
// an image, where the card's loaded fonts do not reach a <textPath>.

const VIEWBOX = 124;
const CENTRE = VIEWBOX / 2;
const OUTER_RADIUS = 59;
const OUTER_STROKE = 2.4;
const INNER_RADIUS = 52;
const INNER_STROKE = 1;
const INNER_DASH = '3 3';
const ARTIST_RADIUS = 42.16;
const GLYPH_BOX = 39.68;
const GLYPH_X = (VIEWBOX - GLYPH_BOX) / 2;
const GLYPH_Y = 44.64;
const GLYPH_STROKE = 1.7;
const DATE_Y = 104.16;
const DATE_SIZE = 10.5;
const DATE_TRACKING = 2;
/** JetBrains Mono's advance, as a fraction of its font size. */
const MONO_ADVANCE = 0.6;
/** The board's 1.5 tracking at its 9.3 arc size, as a fraction of that size. */
const ARC_TRACKING = 1.5 / 9.3;
const STAMP_OPACITY = 0.95;

export interface PassportShareStampProps {
  show: AttendedShow;
  /** The stamp's diameter in output pixels. */
  size: number;
  /** Degrees. */
  tilt: number;
  theme: ThemeName;
}

interface ArcLetter {
  char: string;
  /** Degrees from straight up. */
  angle: number;
}

/** Each character's place along the top arc, centred on the stamp's crown. */
export const arcLetters = (name: string, fontSize: number): ArcLetter[] => {
  const advance = fontSize * (MONO_ADVANCE + ARC_TRACKING);
  const chars = Array.from(name);
  return chars.map((char, index) => ({
    char,
    angle:
      (((index - (chars.length - 1) / 2) * advance) / ARTIST_RADIUS) *
      (180 / Math.PI),
  }));
};

export const PassportShareStamp = ({
  show,
  size,
  tilt,
  theme,
}: PassportShareStampProps) => {
  const colors = stampColorsFor(show.venueSlug);
  const ring = stampRingFor(colors, theme);
  const text = theme === 'light' ? colors.lightText : colors.ring;
  const glyphKey = venueGlyphKey(show.venueSlug);
  const date = stampDateParts(show.date);
  const unit = size / VIEWBOX;

  const artist = fitArtistName(show.artist);
  const arcSize = arcFontFraction(Array.from(artist).length) * VIEWBOX;
  const letters = arcLetters(artist, arcSize);
  // A glyph's box is centred on its em box, so the baseline radius moves out
  // by roughly a third of the size to put the letters' feet on the arc.
  const letterRadius = ARTIST_RADIUS + arcSize * 0.35;
  const letterWidth =
    Math.round((arcSize * (MONO_ADVANCE + ARC_TRACKING) * unit * 2) / 2) * 2;

  const letterHeight = Math.round(arcSize * unit);
  const letterTop = Math.round((CENTRE - letterRadius - arcSize * 0.5) * unit);

  // Each turned layer is one flat rotation: nesting the letters inside a
  // turned wrapper makes satori snap them to uneven positions.
  const tiltLayer = {
    position: 'absolute',
    display: 'flex',
    left: 0,
    top: 0,
    width: size,
    height: size,
    transform: `rotate(${tilt}deg)`,
  } as const;

  return (
    <div
      data-passport-share-stamp={show.id}
      style={{
        position: 'relative',
        display: 'flex',
        width: size,
        height: size,
        opacity: STAMP_OPACITY,
      }}
    >
      <div style={tiltLayer}>
        {glyphKey === null && (
          <div
            style={{
              position: 'absolute',
              display: 'flex',
              left: GLYPH_X * unit,
              top: GLYPH_Y * unit,
              width: GLYPH_BOX * unit,
              height: GLYPH_BOX * unit,
              borderRadius: 9999,
              overflow: 'hidden',
            }}
          >
            <IdentityArtPrint
              name={show.venue}
              kind="venue"
              scale="micro"
              grain={0.08}
              width={GLYPH_BOX * unit}
              height={GLYPH_BOX * unit}
            />
          </div>
        )}
        <svg
          width={size}
          height={size}
          viewBox={`0 0 ${VIEWBOX} ${VIEWBOX}`}
          style={{ position: 'absolute', left: 0, top: 0 }}
        >
          <circle
            cx={CENTRE}
            cy={CENTRE}
            r={OUTER_RADIUS}
            fill="none"
            stroke={ring}
            strokeWidth={OUTER_STROKE}
          />
          <circle
            cx={CENTRE}
            cy={CENTRE}
            r={INNER_RADIUS}
            fill="none"
            stroke={ring}
            strokeWidth={INNER_STROKE}
            strokeDasharray={INNER_DASH}
          />
          {glyphKey !== null && (
            <g
              transform={`translate(${GLYPH_X} ${GLYPH_Y}) scale(${GLYPH_BOX / 24})`}
            >
              {/* Called, not mounted: satori takes only intrinsic elements
                inside an <svg>. */}
              {GlyphShapes({
                glyphKey,
                paint: colors.glyph,
                strokeWidth: GLYPH_STROKE,
              })}
            </g>
          )}
        </svg>
      </div>
      {letters.map(({ char, angle }, index) => (
        // A small box per letter, hung at the stamp's crown and turned about
        // the stamp's centre via an explicit origin.
        <div
          key={`${index}-${char}`}
          style={{
            position: 'absolute',
            display: 'flex',
            justifyContent: 'center',
            left: Math.round((size - letterWidth) / 2),
            top: letterTop,
            width: letterWidth,
            height: letterHeight,
            fontFamily: 'JetBrains Mono',
            fontWeight: 700,
            fontSize: letterHeight,
            lineHeight: 1,
            color: text,
            transformOrigin: `${letterWidth / 2}px ${Math.round(size / 2) - letterTop}px`,
            transform: `rotate(${angle + tilt}deg)`,
          }}
        >
          {char}
        </div>
      ))}
      {date !== null && (
        <div style={tiltLayer}>
          <div
            style={{
              position: 'absolute',
              display: 'flex',
              justifyContent: 'center',
              left: 0,
              top: (DATE_Y - DATE_SIZE) * unit,
              width: size,
              fontFamily: 'JetBrains Mono',
              fontWeight: 700,
              fontSize: DATE_SIZE * unit,
              letterSpacing: DATE_TRACKING * unit,
              color: text,
            }}
          >
            {`${date.month} ${date.day}`}
          </div>
        </div>
      )}
    </div>
  );
};
