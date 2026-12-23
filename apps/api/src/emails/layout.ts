// apps/api/src/emails/layout.ts
//
// Shared HTML/plain-text scaffolding for every email (Emails v2, ported from
// design/design_handoff_emails_v2/reference): table layout, inline LIGHT
// styles, a 600px sheet, and one <style> block in <head> that carries the
// phone overrides and the Electric dark mode. Clients that strip <style> fall
// through to the finished light email.
//
// Theming is generated, not hand-written: every themed element names a
// ThemeRule below, whose light declarations go inline and whose dark
// declarations go in the media query and the Outlook `[data-ogsc]` /
// `[data-ogsb]` hooks, both built from the same LIGHT / ELECTRIC objects in
// palette.ts. Atoms live in atoms.ts; templates supply the title, preheader and
// the composed body rows.

import {
  ELECTRIC,
  EMAIL_FONT,
  EMAIL_MONO,
  LIGHT,
  type EmailPalette,
} from './palette.js';

// Environment-specific web origin, same convention as app.ts CORS:
// staging/local emails must not link prod.
export const webOrigin = (): string =>
  process.env['ALLOWED_ORIGIN'] ?? 'http://localhost:3000';

// The web app's user settings live under /me, driven by a ?section= query
// param (the valid values are SettingsRouteDesktop's `NavSection`).
export const notificationsUrl = (): string =>
  `${webOrigin()}/me?section=notifications`;
export const appUrl = (): string => webOrigin();

// The hosted CCMark tile (apps/web/public/email/cc-mark-96.png).
export const markUrl = (): string => `${webOrigin()}/email/cc-mark-96.png`;

export const LEGAL_LINE =
  'Concert Crawl · Featherweight Design, LLC · Denver, CO';

// The postal address CAN-SPAM asks for on commercial mail (emails v2 open
// question 3). UNSET until Hugh picks the address: the digest footer renders
// the address line only when this is non-null, and never a placeholder. Set it
// to a single line such as 'PO Box 123, Denver, CO 80202'.
export const MAILING_ADDRESS: string | null = null;

// Preheaders + section copy carry template vars (gifter names, tier labels) —
// escape so injected markup can't break the shell or smuggle links.
export const escapeHtml = (value: string): string =>
  value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');

// ── shell copy ───────────────────────────────────────────────
// Strings from COPY.md (`shell.*`, `dg.off`, `inv.footer`), copy-reviewed in
// emails PR 1a.
export const SHELL_COPY = {
  settings: 'Email settings',
  digestOff: 'Turn off the weekly digest',
  accountNote:
    'This is an account email, so it can’t be turned off. We only send one when you ask for it.',
  replyNote:
    'Replies to this email aren’t read. To say more, use Send feedback in the app’s menu.',
  inviteFooter: (email: string): string =>
    `Someone on the Concert Crawl team invited ${email}. Not expecting it? Ignore this email and nothing happens.`,
} as const;

// The three footers (README decision 2): digest (why you get it, one-click
// turn off), account (codes: can't be turned off) and invite (who invited this
// address). Only the digest uses the shell in 1a.
export type ShellFooter =
  | {
      kind: 'digest';
      note: string;
      // Signed one-click opt-out (#763 §8.2). Absent: the link falls back to
      // the Settings page.
      unsubscribeUrl?: string;
    }
  | { kind: 'account' }
  // An admin's answer to feedback: one email, no thread to reply into.
  | { kind: 'reply' }
  | { kind: 'invite'; email: string };

// ── theme rules ──────────────────────────────────────────────
export type Decl = readonly [prop: string, value: string];

export interface ThemeRule {
  cls: string;
  light: readonly Decl[];
  dark: readonly Decl[];
}

export const themeRule = (
  cls: string,
  build: (palette: EmailPalette) => readonly Decl[],
): ThemeRule => ({ cls, light: build(LIGHT), dark: build(ELECTRIC) });

/** Inline-style text for a declaration list: `a:b;c:d;`. */
export const declStyle = (decls: readonly Decl[]): string =>
  decls.map(([prop, value]) => `${prop}:${value};`).join('');

const important = (decls: readonly Decl[]): string =>
  decls.map(([prop, value]) => `${prop}:${value}!important;`).join('');

const color = (cls: string, pick: (palette: EmailPalette) => string) =>
  themeRule(cls, (palette) => [['color', pick(palette)]]);

export const THEME = {
  page: themeRule('cc-page', (pal) => [['background-color', pal.page]]),
  card: themeRule('cc-card', (pal) => [
    ['background-color', pal.card],
    ['border', `1px solid ${pal.border}`],
  ]),
  edge: themeRule('cc-edge', (pal) => [
    ['background-color', pal.edgeFrom],
    [
      'background-image',
      `linear-gradient(90deg,${pal.edgeFrom},${pal.edgeTo})`,
    ],
  ]),
  fg: color('cc-fg', (pal) => pal.fg),
  muted: color('cc-muted', (pal) => pal.muted),
  subtle: color('cc-subtle', (pal) => pal.subtle),
  signal: color('cc-signal', (pal) => pal.signal),
  accent: color('cc-accent', (pal) => pal.accent),
  onSignal: color('cc-on-signal', (pal) => pal.onSignal),
  ruleBottom: themeRule('cc-rule-b', (pal) => [
    ['border-bottom', `1px solid ${pal.border}`],
  ]),
  ruleTop: themeRule('cc-rule-t', (pal) => [
    ['border-top', `1px solid ${pal.border}`],
  ]),
  ruleFill: themeRule('cc-rule-fill', (pal) => [
    ['background-color', pal.border],
  ]),
  chipSignal: themeRule('cc-chip-signal', (pal) => [
    ['border', `1px solid ${pal.signal}`],
    ['color', pal.signal],
  ]),
  chipAccent: themeRule('cc-chip-accent', (pal) => [
    ['border', `1px solid ${pal.accent}`],
    ['color', pal.accent],
  ]),
  viewLink: themeRule('cc-view', (pal) => [
    ['border', `1px solid ${pal.border}`],
    ['color', pal.signal],
  ]),
  button: themeRule('cc-button', (pal) => [
    ['background-color', pal.buttonFrom],
    [
      'background-image',
      `linear-gradient(135deg,${pal.buttonFrom},${pal.buttonTo})`,
    ],
  ]),
} as const satisfies Record<string, ThemeRule>;

const CORE_RULES: readonly ThemeRule[] = Object.values(THEME);

const PHONE_CSS = [
  '.cc-gutter{padding:10px!important}',
  '.cc-sheet{width:100%!important}',
  '.cc-px{padding-left:20px!important;padding-right:20px!important}',
  '.cc-h1{font-size:26px!important}',
  // The invite's printed code steps down so a full BETA code fits at 320; a
  // longer custom code (up to 20 characters) wraps rather than overflowing.
  '.cc-code{font-size:24px!important}',
  '.cc-button-table{width:100%!important}',
  // The venue drops to its own line on phones.
  '.cc-venue{display:block!important}',
  '.cc-venue-sep{display:none!important}',
].join('\n');

const darkCss = (rules: readonly ThemeRule[]): string => {
  const lines = (prefix: string): string[] =>
    rules.map((rule) => `${prefix}.${rule.cls}{${important(rule.dark)}}`);
  return [
    '@media (prefers-color-scheme:dark){',
    ...lines(''),
    '}',
    '/* Outlook.com and Outlook apps in dark mode */',
    ...lines('[data-ogsc] '),
    ...lines('[data-ogsb] '),
  ].join('\n');
};

export const renderThemeCss = (extraRules: readonly ThemeRule[]): string =>
  [
    ':root{color-scheme:light dark;supported-color-schemes:light dark}',
    `@media (max-width:600px){\n${PHONE_CSS}\n}`,
    darkCss([...CORE_RULES, ...extraRules]),
  ].join('\n');

// A zero-width spacer run after the preheader, so the client does not pull
// body text into the inbox preview.
const PREHEADER_SPACERS = '&#8199;&#65279;&#847;'.repeat(12);

interface EmailShellInput {
  /** The subject, for <title>. */
  title: string;
  preheader: string;
  /** Rows dropped straight into the 600px sheet: edge, header, body, footer. */
  bodyRows: string;
  /** Theme rules a template's own classes need (the digest's genre colors). */
  extraRules?: readonly ThemeRule[];
}

// bodyRows is a concatenation of `<tr>` strings (from atoms.ts), each owning
// its own padding.
export const renderEmailShell = ({
  title,
  preheader,
  bodyRows,
  extraRules = [],
}: EmailShellInput): string => `<!doctype html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>${escapeHtml(title)}</title>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700;800;900&amp;family=JetBrains+Mono:wght@500;700&amp;display=swap" rel="stylesheet">
<style>
${renderThemeCss(extraRules)}
</style>
</head>
<body style="margin:0;padding:0;${declStyle(THEME.page.light)}" class="${THEME.page.cls}">
<div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all">${escapeHtml(preheader)}${PREHEADER_SPACERS}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;${declStyle(THEME.page.light)}" class="${THEME.page.cls}">
<tr>
<td align="center" style="padding:32px 16px;font-family:${EMAIL_FONT}" class="cc-gutter">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:600px;border-collapse:separate;${declStyle(THEME.card.light)}border-radius:16px;overflow:hidden" class="${THEME.card.cls} cc-sheet">
${bodyRows}
</table>
</td>
</tr>
</table>
</body>
</html>`;

interface TextShellInput {
  body: string;
  footer: ShellFooter;
  /** Defaults to MAILING_ADDRESS; a parameter so tests can exercise both. */
  mailingAddress?: string | null;
}

const TEXT_RULE = '----------------------------------------';

// Plain-text footer mirrors the HTML footer for the same kind (reference/text).
export const renderTextShell = ({
  body,
  footer,
  mailingAddress = MAILING_ADDRESS,
}: TextShellInput): string => {
  const address = mailingAddress === null ? [] : [mailingAddress];
  switch (footer.kind) {
    case 'digest':
      return [
        body,
        '',
        footer.note,
        '',
        TEXT_RULE,
        `${SHELL_COPY.digestOff}: ${footer.unsubscribeUrl ?? notificationsUrl()}`,
        `${SHELL_COPY.settings}: ${notificationsUrl()}`,
        LEGAL_LINE,
        ...address,
      ].join('\n');
    case 'account':
      return [body, '', TEXT_RULE, SHELL_COPY.accountNote, LEGAL_LINE].join(
        '\n',
      );
    case 'reply':
      return [body, '', TEXT_RULE, SHELL_COPY.replyNote, LEGAL_LINE].join('\n');
    case 'invite':
      return [
        body,
        '',
        TEXT_RULE,
        SHELL_COPY.inviteFooter(footer.email),
        LEGAL_LINE,
      ].join('\n');
  }
};

// Re-exported so atoms.ts and templates share the exact font stacks.
export { EMAIL_FONT, EMAIL_MONO };
