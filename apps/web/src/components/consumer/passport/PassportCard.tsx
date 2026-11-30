import type { AvatarColor } from '@concert-crawl/types';
import React from 'react';
import {
  PASSPORT_CARD,
  PASSPORT_PRINT_SCALE,
} from '@/components/consumer/passport/definitions/layout';
import { PASSPORT_COPY } from '@/components/consumer/passport/definitions/copy';
import { PassportShareAvatar } from '@/components/consumer/passport/PassportShareAvatar';
import { PassportShareStamp } from '@/components/consumer/passport/PassportShareStamp';
import { ShareWordmark } from '@/components/consumer/share/ShareWordmark';
import { passportCodeLine } from '@/lib/passport/booklet';
import { shareStampPage } from '@/lib/passport/share-fill';
import { passportHandle, sinceLabel } from '@/lib/passport/stamp';
import { passportStats, type AttendedShow } from '@/lib/passport/stats';
import type { ThemeName } from '@/theme/themes';

// The share image renders inside satori, not a browser: no CSS variables, no
// `drop-shadow` or backdrop blur, no `textPath` in an <svg>, and every element
// with more than one child needs `display: 'flex'`. It draws the booklet's own
// parts (the ID head, one stamp page, the ID foot) so the image and the page
// it advertises are the same document.

/** The MRZ line's width in characters; a longer handle runs past it, never cut. */
const MRZ_LENGTH = 44;

export interface PassportCardProps {
  /** Attended shows, newest first, as `toAttendedShows` returns them. */
  shows: AttendedShow[];
  /** Resolved theme tokens from `lib/share/theme-tokens.ts`. */
  tokens: Record<string, string>;
  theme: ThemeName;
  /** The account's handle. Nullable: `user_profiles.handle` is. */
  handle: string | null;
  avatarColor: AvatarColor | null;
  /** A data URI, or null for the initial avatar. */
  photo: string | null;
  year: number;
  /** Device-pixel multiplier. See `PASSPORT_PRINT_SCALE`. */
  scale?: number;
  /**
   * Stamps already drawn as images, by show id (see `renderStampImages`). A
   * night without one draws the stamp component in place.
   */
  stampImages?: ReadonlyMap<string, string>;
}

/** The MRZ line padded with trailing `<`, as a real one is. */
export const mrzLine = (line: string): string => line.padEnd(MRZ_LENGTH, '<');

export const PassportCard = ({
  shows,
  tokens,
  theme,
  handle,
  avatarColor,
  photo,
  year,
  scale = PASSPORT_PRINT_SCALE,
  stampImages,
}: PassportCardProps) => {
  const px = (value: number): number => value * scale;
  const stats = passportStats(shows);
  const who = passportHandle(handle);
  const since = sinceLabel(stats.first?.date);
  const page = shareStampPage(shows);
  const stampImage = (id: string): string | undefined => stampImages?.get(id);

  const bg = tokens['bg'] ?? '#06070F';
  const fg = tokens['fg'] ?? '#FFFFFF';
  const fgMuted = tokens['fg-muted'] ?? '#9AA8C7';
  const signal = tokens['signal'] ?? '#22D3EE';
  const accent = tokens['accent'] ?? '#F472B6';
  const surface = tokens['surface-1'] ?? '#12131F';
  const rule = tokens['border-strong'] ?? 'rgba(255,255,255,0.22)';
  const tone = tokens[avatarColor ?? 'signal'] ?? signal;

  const placeLine = [
    PASSPORT_COPY.city,
    since === null
      ? null
      : `${PASSPORT_COPY.footerSincePrefix} ${since.toUpperCase()}`,
  ]
    .filter((part): part is string => part !== null && part !== '')
    .join(' · ');

  const code = mrzLine(
    passportCodeLine({
      handle: handle === null || handle.trim() === '' ? 'you' : handle,
      city: PASSPORT_COPY.city,
      year,
      nights: stats.nights,
      venues: stats.venues,
    }),
  );

  const dashed = {
    display: 'flex',
    width: px(PASSPORT_CARD.size - PASSPORT_CARD.padX * 2),
    height: 0,
    borderTop: `${px(PASSPORT_CARD.gutter)}px dashed ${rule}`,
    alignSelf: 'center',
  } as const;

  const stamp = page.stamp;
  const statValue = (value: string, tint?: string) => ({
    value,
    tint,
  });
  const statRow = [
    statValue(String(stats.nights), signal),
    statValue(String(stats.venues)),
    statValue(stats.topGenre?.name ?? PASSPORT_COPY.noGenre),
  ];
  const labels = [
    stats.nights === 1 ? PASSPORT_COPY.statNight : PASSPORT_COPY.statNights,
    stats.venues === 1 ? PASSPORT_COPY.statVenue : PASSPORT_COPY.statVenues,
    PASSPORT_COPY.statTopGenre,
  ];

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        width: px(PASSPORT_CARD.size),
        height: px(PASSPORT_CARD.size),
        background: bg,
        color: fg,
        fontFamily: 'Inter',
      }}
    >
      {/* ID head */}
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          height: px(PASSPORT_CARD.headHeight),
          padding: `${px(36)}px ${px(PASSPORT_CARD.padX)}px ${px(28)}px`,
        }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              fontFamily: 'JetBrains Mono',
              fontWeight: 700,
              fontSize: px(22),
              letterSpacing: px(4),
              color: signal,
            }}
          >
            <div
              style={{
                display: 'flex',
                width: px(12),
                height: px(12),
                borderRadius: 9999,
                background: signal,
                marginRight: px(14),
              }}
            />
            {`${PASSPORT_COPY.eyebrow} · ${year}`}
          </div>
          <ShareWordmark size={px(34)} color={fg} accent={accent} />
        </div>
        <div style={{ display: 'flex', alignItems: 'center' }}>
          <PassportShareAvatar
            handle={handle}
            photo={photo}
            tone={tone}
            surface={surface}
            size={px(PASSPORT_CARD.avatar)}
            ring={px(PASSPORT_CARD.avatarRing)}
          />
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              marginLeft: px(24),
            }}
          >
            <div
              style={{
                display: 'flex',
                fontWeight: 900,
                fontSize: px(56),
                letterSpacing: '-0.03em',
                lineHeight: 1,
              }}
            >
              {who}
            </div>
            <div
              style={{
                display: 'flex',
                marginTop: px(10),
                fontFamily: 'JetBrains Mono',
                fontWeight: 700,
                fontSize: px(20),
                letterSpacing: px(3),
                color: fgMuted,
              }}
            >
              {placeLine}
            </div>
          </div>
        </div>
      </div>

      <div style={dashed} />

      {/* Stamp page, on dotted paper */}
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          height: px(PASSPORT_CARD.pageHeight),
          backgroundImage: `radial-gradient(circle, ${rule} ${px(1.2)}px, transparent ${px(1.6)}px)`,
          backgroundSize: `${px(22)}px ${px(22)}px`,
        }}
      >
        {page.rows.map((row, rowIndex) => (
          <div key={rowIndex} style={{ display: 'flex' }}>
            {row.map((slot, slotIndex) =>
              slot.kind === 'night' ? (
                <div
                  key={slot.show.id}
                  style={{
                    display: 'flex',
                    width: px(stamp),
                    height: px(stamp),
                  }}
                >
                  {stampImage(slot.show.id) === undefined ? (
                    <PassportShareStamp
                      show={slot.show}
                      size={px(stamp)}
                      tilt={slot.tilt}
                      theme={theme}
                    />
                  ) : (
                    // eslint-disable-next-line @next/next/no-img-element -- satori draws a plain img; next/image does not run in an ImageResponse
                    <img
                      src={stampImage(slot.show.id)}
                      width={px(stamp)}
                      height={px(stamp)}
                      alt=""
                    />
                  )}
                </div>
              ) : (
                <div
                  key={`more-${slotIndex}`}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    width: px(stamp),
                    height: px(stamp),
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      justifyContent: 'center',
                      width: px(stamp * 0.9),
                      height: px(stamp * 0.9),
                      borderRadius: 9999,
                      border: `${px(2)}px dashed ${rule}`,
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        fontWeight: 900,
                        fontSize: px(stamp * 0.3),
                        letterSpacing: '-0.04em',
                        lineHeight: 1,
                        // Satori's `background-clip: text` needs a solid colour
                        // to fall back to, so the "+N" is drawn in one ink.
                        color: signal,
                      }}
                    >
                      {`+${slot.count}`}
                    </div>
                    <div
                      style={{
                        display: 'flex',
                        marginTop: px(stamp * 0.04),
                        fontFamily: 'JetBrains Mono',
                        fontWeight: 700,
                        fontSize: px(stamp * 0.085),
                        letterSpacing: px(stamp * 0.012),
                        color: fgMuted,
                      }}
                    >
                      {PASSPORT_COPY.moreNights}
                    </div>
                  </div>
                </div>
              ),
            )}
          </div>
        ))}
      </div>

      <div style={dashed} />

      {/* ID foot */}
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          height: px(PASSPORT_CARD.footHeight),
          padding: `${px(34)}px ${px(PASSPORT_CARD.padX)}px ${px(30)}px`,
        }}
      >
        <div style={{ display: 'flex' }}>
          {statRow.map((stat, index) => (
            <div
              key={labels[index]}
              style={{
                display: 'flex',
                flexDirection: 'column',
                marginRight: px(56),
              }}
            >
              <div
                style={{
                  display: 'flex',
                  fontWeight: 900,
                  fontSize: px(64),
                  letterSpacing: '-0.04em',
                  lineHeight: 1,
                  color: stat.tint ?? fg,
                }}
              >
                {stat.value}
              </div>
              <div
                style={{
                  display: 'flex',
                  marginTop: px(12),
                  fontFamily: 'JetBrains Mono',
                  fontWeight: 700,
                  fontSize: px(18),
                  letterSpacing: px(3),
                  color: fgMuted,
                  textTransform: 'uppercase',
                }}
              >
                {labels[index]}
              </div>
            </div>
          ))}
        </div>
        <div
          style={{
            display: 'flex',
            fontFamily: 'JetBrains Mono',
            fontWeight: 700,
            fontSize: px(22),
            letterSpacing: px(3),
            color: fgMuted,
          }}
        >
          {code}
        </div>
      </div>
    </div>
  );
};
