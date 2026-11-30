// apps/api/src/emails/palette.ts
//
// Email-only palettes (Emails v2, design/design_handoff_emails_v2). CSS
// variables don't survive email clients, so these are plain hex constants.
//
// Two palettes, never the reader's chosen app theme:
//   - LIGHT is the inline default. Every client gets a finished email even if
//     it strips <style>, and Gmail's apps (which recolor on their own and
//     ignore dark-mode CSS) handle a light design predictably.
//   - ELECTRIC is the dark-mode override, applied by `prefers-color-scheme:
//     dark` and the Outlook `[data-ogsc]`/`[data-ogsb]` hooks.
// layout.ts generates both the inline styles and the dark overrides from these
// two objects, so the two cannot drift. Hex values are lifted from
// reference/weekly-digest.html (inline styles = LIGHT, <style> overrides =
// ELECTRIC).

import type { GenreBucket } from '@concert-crawl/types';

export interface EmailPalette {
  page: string;
  card: string;
  border: string;
  fg: string;
  muted: string;
  subtle: string;
  signal: string;
  accent: string;
  /** Text on a signal-filled button. */
  onSignal: string;
  /** The sheet's top edge: `edgeFrom` solid, then to `edgeTo` where gradients render. */
  edgeFrom: string;
  edgeTo: string;
  buttonFrom: string;
  buttonTo: string;
  /** The amber of a warning mark (the unsubscribe page's failures). */
  warn: string;
  /** A panel set into the card (the invite's ticket). */
  inset: string;
  /** The filled circle behind a step number (the invite's next steps). */
  stepFill: string;
}

export const LIGHT: EmailPalette = {
  page: '#F2F5FB',
  card: '#FFFFFF',
  border: '#DCE3F0',
  fg: '#070A1A',
  muted: '#4A5374',
  subtle: '#6B7490',
  signal: '#0080A0',
  accent: '#E0297A',
  onSignal: '#FFFFFF',
  edgeFrom: '#0080A0',
  edgeTo: '#E0297A',
  buttonFrom: '#0080A0',
  buttonTo: '#A8457F',
  warn: '#8A5200',
  inset: '#F2F5FB',
  stepFill: '#E8EDF6',
};

export const ELECTRIC: EmailPalette = {
  page: '#070A1A',
  card: '#0E1226',
  border: '#1F2748',
  fg: '#E8F3FF',
  muted: '#9AA8C7',
  subtle: '#7A87A8',
  signal: '#7AE6FF',
  accent: '#FF7BD4',
  onSignal: '#070A1A',
  edgeFrom: '#7AE6FF',
  edgeTo: '#FF7BD4',
  buttonFrom: '#7AE6FF',
  buttonTo: '#DDA1E0',
  warn: '#FFD27A',
  inset: '#11162E',
  stepFill: '#171D3A',
};

/**
 * The background behind the hosted CCMark PNG, so images-off clients show a
 * dark tile with the alt text rather than a hole. The tile art is dark in both
 * themes.
 */
export const MARK_BACKGROUND = ELECTRIC.page;

export const EMAIL_FONT =
  "Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif";
export const EMAIL_MONO =
  "'JetBrains Mono','SFMono-Regular',Menlo,Consolas,monospace";

// ── genre colors ─────────────────────────────────────────────
// The app's `--genre-<bucket>` tokens (apps/web/src/app/globals.css): the
// light-theme values for LIGHT, the dark-theme values for ELECTRIC. The
// reference only draws six buckets (electronic, indie, rock, pop, folk,
// hip-hop); the rest follow the same tokens. A Record over GenreBucket, so a
// bucket added to packages/types fails to compile until it has a color.
export const GENRE_LIGHT: Record<GenreBucket, string> = {
  electronic: '#0083A3',
  'hip-hop': '#8A6A00',
  pop: '#C2187F',
  indie: '#5B45C9',
  rock: '#A65F00',
  metal: '#6A3BD6',
  punk: '#C2244A',
  folk: '#4E7A00',
  country: '#8A5A12',
  jazz: '#007F81',
  latin: '#B84A00',
  reggae: '#1F8A4F',
  jam: '#2B7A5E',
  world: '#9B2FB0',
  classical: '#4A5374',
  comedy: '#7A6F00',
};

export const GENRE_ELECTRIC: Record<GenreBucket, string> = {
  electronic: '#7AE6FF',
  'hip-hop': '#FFE36B',
  pop: '#FF7BD4',
  indie: '#B7A6FF',
  rock: '#FF8838',
  metal: '#A075FF',
  punk: '#FF6B8A',
  folk: '#C9F26E',
  country: '#E8C48A',
  jazz: '#5DD4D6',
  latin: '#FF9A5C',
  reggae: '#6EE7A0',
  jam: '#9EE6C9',
  world: '#F2A3FF',
  classical: '#D9E2F2',
  comedy: '#F7F08A',
};

const channel = (hex: string, offset: number): number =>
  Number.parseInt(hex.slice(offset, offset + 2), 16);

/**
 * `amount` of `hex` laid over `base`, as a solid hex (email has no alpha that
 * survives every client). 0.25 reproduces the reference's photo backgrounds
 * and genre tiles, e.g. #0083A3 over #FFFFFF is #BFE0E8.
 */
export const tint = (hex: string, base: string, amount: number): string => {
  const mixed = [1, 3, 5].map((offset) =>
    Math.round(
      channel(hex, offset) * amount + channel(base, offset) * (1 - amount),
    )
      .toString(16)
      .padStart(2, '0'),
  );
  return `#${mixed.join('').toUpperCase()}`;
};
