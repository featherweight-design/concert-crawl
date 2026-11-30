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
  const entries = await Promise.all(
    nights.map(async ({ show, tilt }) => {
      const bytes = await new ImageResponse(
        <PassportShareStamp
          show={show}
          size={size}
          tilt={tilt}
          theme={theme}
        />,
        { width: size, height: size, fonts },
      ).arrayBuffer();
      const uri = `data:image/png;base64,${Buffer.from(bytes).toString('base64')}`;
      return [show.id, uri] as const;
    }),
  );
  return new Map(entries);
};
