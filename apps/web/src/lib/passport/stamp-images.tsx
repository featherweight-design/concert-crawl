import { ImageResponse } from 'next/og';
import React from 'react';
import { PASSPORT_PRINT_SCALE } from '@/components/consumer/passport/definitions/layout';
import { PassportShareStamp } from '@/components/consumer/passport/PassportShareStamp';
import { shareStampPage } from '@/lib/passport/share-fill';
import type { AttendedShow } from '@/lib/passport/stats';
import type { ThemeName } from '@/theme/themes';
import type { LoadedShareFont } from '@/lib/share/fonts';

/**
 * Every night's stamp, drawn on a canvas of its own and handed back as a PNG
 * data URI keyed by show id.
 *
 * Satori places rotated text less precisely the further the text sits from the
 * canvas origin: drawn inside the 2160px card, the arc letters drift into
 * uneven gaps and overlaps. On a canvas the stamp's own size they sit true, so
 * the card embeds these images rather than the stamp component.
 */
/** Stamps rendered at once. */
const STAMP_BATCH = 4;

export const renderStampImages = async (
  shows: readonly AttendedShow[],
  theme: ThemeName,
  fonts: LoadedShareFont[],
): Promise<Map<string, string>> => {
  const page = shareStampPage(shows);
  const size = Math.round(page.stamp * PASSPORT_PRINT_SCALE);
  const nights = page.rows
    .flat()
    .flatMap((slot) => (slot.kind === 'night' ? [slot] : []));
  const images = new Map<string, string>();
  // A few at a time: 19 satori and resvg renders at once is a memory spike.
  for (let start = 0; start < nights.length; start += STAMP_BATCH) {
    const batch = nights.slice(start, start + STAMP_BATCH);
    const entries = await Promise.all(
      batch.map(async ({ show, tilt }) => {
        try {
          const bytes = await new ImageResponse(
            <PassportShareStamp
              show={show}
              size={size}
              tilt={tilt}
              theme={theme}
            />,
            { width: size, height: size, fonts },
          ).arrayBuffer();
          return [
            show.id,
            `data:image/png;base64,${Buffer.from(bytes).toString('base64')}`,
          ] as const;
        } catch (err) {
          // The card draws this one stamp inline instead of failing whole.
          console.error('[passport card] stamp render failed', { err });
          return null;
        }
      }),
    );
    for (const entry of entries) {
      if (entry !== null) images.set(entry[0], entry[1]);
    }
  }
  return images;
};
