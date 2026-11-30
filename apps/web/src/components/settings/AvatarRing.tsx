import type { AvatarColor } from '@concert-crawl/types';
import { Avatar } from './Avatar';
import { avatarPair } from './definitions/styles';

interface AvatarRingProps {
  handle: string | null;
  avatarColor: AvatarColor | null;
  avatarSecondColor: AvatarColor | null;
  /** Outer diameter, ring included. */
  size: number;
  /** Colour of the gap between the ring and whatever the avatar sits on. */
  cutout?: string;
  /**
   * Wash the disc with both colours, as the Edit profile preview draws it
   * (more-s-e_mix), instead of the first colour alone.
   */
  washBoth?: boolean;
}

/**
 * The B+ avatar: a gradient ring in the user's two colours around a tinted
 * disc with the initial filled by the same gradient. An anonymous profile has
 * no initial to draw, so it wears a neutral ring around the dashed placeholder.
 */
export const AvatarRing = ({
  handle,
  avatarColor,
  avatarSecondColor,
  size,
  cutout,
  washBoth = false,
}: AvatarRingProps) => {
  const ring = Math.max(2, Math.round(size / 28));

  // No handle: the same ring and cutout, drawn neutral (addendum 14, 3g), with
  // the dashed placeholder inside it.
  if (!handle) {
    return (
      <div
        aria-hidden="true"
        data-avatar-ring="neutral"
        className="flex shrink-0 items-center justify-center rounded-full"
        style={{
          width: size,
          height: size,
          padding: ring,
          background:
            'linear-gradient(135deg, var(--border-strong), var(--fg-muted))',
          boxShadow: cutout ? `0 0 0 4px ${cutout}` : undefined,
        }}
      >
        <Avatar
          handle={null}
          avatarColor={avatarColor}
          size={size - ring * 2}
        />
      </div>
    );
  }

  const { first, second } = avatarPair(avatarColor, avatarSecondColor);
  const fill = `linear-gradient(135deg, var(--${first}), var(--${second}))`;

  return (
    <div
      aria-hidden="true"
      className="flex shrink-0 items-center justify-center rounded-full"
      style={{
        width: size,
        height: size,
        padding: ring,
        background: fill,
        boxShadow: cutout ? `0 0 0 4px ${cutout}` : undefined,
      }}
    >
      <span
        className="flex h-full w-full select-none items-center justify-center rounded-full"
        style={{
          background: washBoth
            ? `linear-gradient(135deg, color-mix(in oklch, var(--${first}) 34%, var(--bg)), color-mix(in oklch, var(--${second}) 34%, var(--bg)))`
            : `color-mix(in oklch, var(--${first}) 10%, var(--bg))`,
        }}
      >
        <span
          style={{
            fontSize: Math.round(size * 0.44),
            fontWeight: 900,
            lineHeight: 1,
            letterSpacing: '-0.02em',
            backgroundImage: fill,
            WebkitBackgroundClip: 'text',
            backgroundClip: 'text',
            color: 'transparent',
          }}
        >
          {handle.charAt(0).toUpperCase()}
        </span>
      </span>
    </div>
  );
};
