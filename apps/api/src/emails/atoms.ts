// apps/api/src/emails/atoms.ts
//
// String-HTML port of the Emails v2 shell and parts
// (design/design_handoff_emails_v2/reference, em.py's `edge`, `header`,
// `footer`, `button`). Each atom returns an HTML fragment; row atoms return a
// full-width `<tr>` that drops into the 600px sheet in renderEmailShell. This
// is the ONLY place header and footer markup lives. Colors come from the
// ThemeRules in layout.ts (light inline, Electric in the generated <style>),
// never from hex written here.

import type { GenreBucket } from '@concert-crawl/types';
import {
  EMAIL_FONT as FONT,
  EMAIL_MONO as MONO,
  GENRE_ELECTRIC,
  GENRE_LIGHT,
  LIGHT,
  MARK_BACKGROUND,
  tint,
  type EmailPalette,
} from './palette.js';
import {
  LEGAL_LINE,
  MAILING_ADDRESS,
  SHELL_COPY,
  THEME,
  declStyle,
  escapeHtml,
  markUrl,
  notificationsUrl,
  themeRule,
  type ShellFooter,
  type ThemeRule,
} from './layout.js';

const inline = (rule: ThemeRule): string => declStyle(rule.light);

// ── generic row wrapper ──────────────────────────────────────
// `pad` is the full CSS padding (36px gutters); `cc-px` swaps the gutters for
// 20px on phones.
// The invite footer's sentence comes from SHELL_COPY, the same string the
// text footer prints; only the invitee's address is set in the strong colour.
const EMAIL_SLOT = '\u0000';
const inviteFooterHtml = (email: string): string =>
  SHELL_COPY.inviteFooter(EMAIL_SLOT)
    .split(EMAIL_SLOT)
    .map(escapeHtml)
    .join(
      `<span style="${inline(THEME.fg)}" class="${THEME.fg.cls}">${escapeHtml(email)}</span>`,
    );

export const row = (pad: string, inner: string): string =>
  `<tr><td style="padding:${pad};" class="cc-px">${inner}</td></tr>`;

// ── sheet top edge ───────────────────────────────────────────
// Blue-to-pink gradient where gradients render, solid signal (the bgcolor
// attribute and background-color) where they don't (Outlook for Windows).
export const edgeRow = (): string =>
  `<tr><td height="4" bgcolor="${LIGHT.edgeFrom}" style="height:4px;line-height:4px;font-size:0;${inline(THEME.edge)}" class="${THEME.edge.cls}">&nbsp;</td></tr>`;

// ── small text parts ─────────────────────────────────────────
const EYEBROW_STYLE = `font-family:${MONO};font-size:10px;letter-spacing:0.18em;text-transform:uppercase;font-weight:700;line-height:1.4;`;

/** A mono eyebrow line (the digest's "This week in Denver · Nov 16–22"). */
export const kicker = (text: string): string =>
  `<div style="${EYEBROW_STYLE}${inline(THEME.subtle)}margin-bottom:12px" class="${THEME.subtle.cls}">${escapeHtml(text)}</div>`;

/** A mono section label sitting above a list ("Based on your taste"). */
export const sectionLabel = (text: string): string =>
  `<div style="${EYEBROW_STYLE}${inline(THEME.subtle)}margin-bottom:4px" class="${THEME.subtle.cls}">${escapeHtml(text)}</div>`;

/** The h1. `innerHtml` is pre-escaped; use `highlight` for the signal span. */
export const heading = (innerHtml: string): string =>
  `<h1 style="margin:0;font-family:${FONT};font-weight:900;font-size:30px;line-height:1.12;letter-spacing:-0.025em;${inline(THEME.fg)}" class="${THEME.fg.cls} cc-h1">${innerHtml}</h1>`;

export const highlight = (text: string): string =>
  `<span style="${inline(THEME.signal)}" class="${THEME.signal.cls}">${escapeHtml(text)}</span>`;

export const lede = (text: string, marginTop = 10): string =>
  `<p style="margin:0;font-family:${FONT};font-size:15px;line-height:1.55;${inline(THEME.muted)}margin-top:${marginTop}px" class="${THEME.muted.cls}">${escapeHtml(text)}</p>`;

// ── EmWordmark ───────────────────────────────────────────────
// Live text, `concert` + `crawl.` with NO space (as in the app).
export const wordmark = (): string =>
  `<td style="vertical-align:middle;padding-left:10px;font-family:${FONT};font-size:18px;font-weight:800;letter-spacing:-0.02em;${inline(THEME.fg)}white-space:nowrap" class="${THEME.fg.cls}">concert<span style="${inline(THEME.accent)}" class="${THEME.accent.cls}">crawl.</span></td>`;

// ── EmHeader ─────────────────────────────────────────────────
// The CCMark tile as a hosted PNG (width, height, alt and a background behind
// it for images-off clients), the wordmark, and a mono eyebrow naming the email.
export const headerRow = (eyebrow: string): string =>
  `<tr><td style="padding:22px 36px 0 36px" class="cc-px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;"><tr><td width="36" style="width:36px;vertical-align:middle"><img src="${escapeHtml(markUrl())}" width="32" height="32" alt="Concert Crawl" style="display:block;width:32px;height:32px;border:0;border-radius:7px;background-color:${MARK_BACKGROUND};font-family:${FONT};font-size:10px;${inline(THEME.muted)}" class="${THEME.muted.cls}"></td>${wordmark()}<td align="right" style="vertical-align:middle"><div style="${EYEBROW_STYLE}${inline(THEME.subtle)}" class="${THEME.subtle.cls}">${escapeHtml(eyebrow)}</div></td></tr></table></td></tr>`;

// ── EmButton ─────────────────────────────────────────────────
// A colored cell with a link inside, so it survives Outlook for Windows (Word
// ignores the gradient and radius and draws the solid bgcolor, square).
export const button = (label: string, href: string): string =>
  `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;width:auto" class="cc-button-table"><tr><td align="center" bgcolor="${LIGHT.buttonFrom}" style="border-radius:12px;${inline(THEME.button)}" class="${THEME.button.cls}"><a href="${escapeHtml(href)}" style="display:block;padding:15px 30px;font-family:${FONT};font-size:16px;font-weight:800;${inline(THEME.onSignal)}text-decoration:none;border-radius:12px" class="${THEME.onSignal.cls}">${escapeHtml(label)}</a></td></tr></table>`;

export const buttonRow = (
  label: string,
  href: string,
  pad = '24px 36px 28px 36px',
): string => row(pad, button(label, href));

// ── chips and the View link ──────────────────────────────────
const CHIP_STYLE = `display:inline-block;height:18px;line-height:18px;padding:0 7px;border-radius:5px;font-family:${MONO};font-size:9.5px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;vertical-align:middle;`;

/** `signal` is Watching; `accent` (the status color) is Sold out. */
export const chip = (tone: 'signal' | 'accent', label: string): string => {
  const rule = tone === 'signal' ? THEME.chipSignal : THEME.chipAccent;
  return `<span style="${CHIP_STYLE}${inline(rule)}" class="${rule.cls}">${escapeHtml(label)}</span>`;
};

export const viewLink = (label: string, href: string): string =>
  `<a href="${escapeHtml(href)}" style="display:inline-block;margin-top:8px;padding:6px 12px;border-radius:8px;font-family:${FONT};font-size:12px;font-weight:700;${inline(THEME.viewLink)}text-decoration:none;white-space:nowrap" class="${THEME.viewLink.cls}">${escapeHtml(label)}</a>`;

// ── genre ring, edge and tile ────────────────────────────────
// The digest's rows lead with the Browse treatment: a 2px genre left edge on
// the row and a 2px genre ring on the photo (or a tile with the initial). A
// bucket-less show gets a neutral. Classes are per bucket, so the dark values
// are generated for the buckets a given email actually uses.
type GenreKey = GenreBucket | 'neutral';

const TINT_AMOUNT = 0.25;

const ringFor = (palette: EmailPalette, key: GenreKey): string =>
  key === 'neutral'
    ? palette.subtle
    : (palette === LIGHT ? GENRE_LIGHT : GENRE_ELECTRIC)[key];

const genreRules = (key: GenreKey) => {
  const ring = (palette: EmailPalette) => ringFor(palette, key);
  const fill = (palette: EmailPalette) =>
    tint(ring(palette), palette.card, TINT_AMOUNT);
  return {
    edge: themeRule(`cc-ge-${key}`, (pal) => [['background-color', ring(pal)]]),
    img: themeRule(`cc-gi-${key}`, (pal) => [
      ['border', `2px solid ${ring(pal)}`],
      ['color', pal.muted],
      ['background-color', fill(pal)],
    ]),
    tile: themeRule(`cc-gt-${key}`, (pal) => [
      ['border', `2px solid ${ring(pal)}`],
      ['color', ring(pal)],
      ['background-color', fill(pal)],
    ]),
  };
};

const genreKey = (bucket: GenreBucket | null): GenreKey => bucket ?? 'neutral';

/** The theme rules for every distinct genre the email's rows use. */
export const genreThemeRules = (
  buckets: ReadonlyArray<GenreBucket | null>,
): ThemeRule[] =>
  [...new Set(buckets.map(genreKey))].flatMap((key) => {
    const { edge, img, tile } = genreRules(key);
    return [edge, img, tile];
  });

/** The 2px left edge cell of a show row. */
export const genreEdgeCell = (bucket: GenreBucket | null): string => {
  const { edge } = genreRules(genreKey(bucket));
  return `<td width="2" style="width:2px;${inline(edge)}font-size:0;line-height:0" class="${edge.cls}">&nbsp;</td>`;
};

const initialOf = (name: string): string =>
  Array.from(name.trim())[0]?.toUpperCase() ?? '?';

/**
 * The 56px thumbnail: the photo with its genre ring, or, with no image, a
 * genre tile carrying the artist's initial (labelled for screen readers).
 */
export const thumb = (
  artist: string,
  imageUrl: string | null,
  bucket: GenreBucket | null,
): string => {
  const { img, tile } = genreRules(genreKey(bucket));
  if (imageUrl === null) {
    return `<div role="img" aria-label="${escapeHtml(artist)}" style="width:56px;height:56px;border-radius:10px;text-align:center;font-family:${FONT};font-size:24px;font-weight:900;line-height:56px;${inline(tile)}" class="${tile.cls}">${escapeHtml(initialOf(artist))}</div>`;
  }
  return `<img src="${escapeHtml(imageUrl)}" width="56" height="56" alt="${escapeHtml(artist)}" style="display:block;width:56px;height:56px;border-radius:10px;font-family:${FONT};font-size:10px;${inline(img)}" class="${img.cls}">`;
};

// ── EmFooter ─────────────────────────────────────────────────
const FOOTER_TEXT = `margin:0;font-family:${FONT};font-size:13px;line-height:1.55;`;

const legalBlock = (mailingAddress: string | null): string =>
  `<div style="font-family:${MONO};font-size:10px;letter-spacing:0.06em;font-weight:500;${inline(THEME.subtle)}line-height:1.7" class="${THEME.subtle.cls}">${escapeHtml(LEGAL_LINE)}${mailingAddress === null ? '' : `<br>${escapeHtml(mailingAddress)}`}</div>`;

const footerBody = (
  footer: ShellFooter,
  mailingAddress: string | null,
): string => {
  switch (footer.kind) {
    case 'digest':
      return `<p style="${FOOTER_TEXT}${inline(THEME.muted)}margin-bottom:12px" class="${THEME.muted.cls}">${escapeHtml(footer.note)}</p><p style="margin:0 0 14px 0;font-family:${FONT};font-size:13px;line-height:1.9;${inline(THEME.muted)}" class="${THEME.muted.cls}"><a href="${escapeHtml(footer.unsubscribeUrl ?? notificationsUrl())}" style="${inline(THEME.fg)}font-weight:600;text-decoration:underline;text-underline-offset:2px" class="${THEME.fg.cls}">${escapeHtml(SHELL_COPY.digestOff)}</a><span style="${inline(THEME.subtle)}" class="${THEME.subtle.cls}">&nbsp;&nbsp;·&nbsp;&nbsp;</span><a href="${escapeHtml(notificationsUrl())}" style="${inline(THEME.muted)}font-weight:600;text-decoration:underline;text-underline-offset:2px" class="${THEME.muted.cls}">${escapeHtml(SHELL_COPY.settings)}</a></p>${legalBlock(mailingAddress)}`;
    case 'account':
      return `<p style="${FOOTER_TEXT}${inline(THEME.muted)}margin-bottom:12px" class="${THEME.muted.cls}">${escapeHtml(SHELL_COPY.accountNote)}</p>${legalBlock(null)}`;
    case 'reply':
      return `<p style="${FOOTER_TEXT}${inline(THEME.muted)}margin-bottom:12px" class="${THEME.muted.cls}">${escapeHtml(SHELL_COPY.replyNote)}</p>${legalBlock(null)}`;
    case 'invite':
      return `<p style="${FOOTER_TEXT}${inline(THEME.muted)}margin-bottom:12px" class="${THEME.muted.cls}">${inviteFooterHtml(footer.email)}</p>${legalBlock(null)}`;
  }
};

/**
 * The rule plus the footer rows for one footer kind. The postal address
 * renders only in the digest footer, and only when MAILING_ADDRESS is set.
 */
export const footerRows = (
  footer: ShellFooter,
  mailingAddress: string | null = MAILING_ADDRESS,
): string =>
  `${row('0 36px', `<div style="height:1px;line-height:1px;font-size:0;${inline(THEME.ruleFill)}" class="${THEME.ruleFill.cls}">&nbsp;</div>`)}${row('20px 36px 28px 36px', footerBody(footer, footer.kind === 'digest' ? mailingAddress : null))}`;

export { escapeHtml };
