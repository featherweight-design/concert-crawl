import React from 'react';

export interface PassportShareAvatarProps {
  /** The handle with no `@`; null draws the anonymous disc. */
  handle: string | null;
  /** A data URI. Null draws the initial. */
  photo: string | null;
  /** The person's own avatar colour, resolved to hex. */
  tone: string;
  /** Resolved surface and muted-ink hex for the disc and the anonymous case. */
  surface: string;
  size: number;
  ring: number;
}

/**
 * The Passport share image's avatar: a photo filling the disc, or the initial
 * in the person's own colour. It restates the in-app `Avatar` in satori's
 * terms (resolved hex, no `color-mix`, no CSS variables) because that one reads
 * the page's variables and satori has none.
 */
export const PassportShareAvatar = ({
  handle,
  photo,
  tone,
  surface,
  size,
  ring,
}: PassportShareAvatarProps) => (
  <div
    style={{
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      width: size,
      height: size,
      borderRadius: 9999,
      border: `${ring}px solid ${tone}`,
      background: surface,
      color: tone,
      fontFamily: 'Inter',
      fontWeight: 900,
      fontSize: size * 0.46,
      lineHeight: 1,
      overflow: 'hidden',
    }}
  >
    {photo !== null ? (
      // Satori draws an <img>; Next's <Image> has no meaning here.
      // eslint-disable-next-line @next/next/no-img-element -- rendered inside satori, not a browser
      <img
        src={photo}
        alt=""
        width={size - ring * 2}
        height={size - ring * 2}
        style={{ objectFit: 'cover' }}
      />
    ) : (
      (handle ?? '?').charAt(0).toUpperCase()
    )}
  </div>
);
