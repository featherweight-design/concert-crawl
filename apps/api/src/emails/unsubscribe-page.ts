// apps/api/src/emails/unsubscribe-page.ts
//
// The page GET /v1/email/unsubscribe renders (Emails v2, boards
// 08-unsubscribe-page). It opens straight off an email, signed out, so it stays
// a self-contained, inline-styled page with no web shell. Colors come from the
// email palettes through the same ThemeRule helper the emails use: LIGHT
// inline, ELECTRIC under prefers-color-scheme: dark.
//
// The page reads the same whether or not an account exists for the link: no
// state names the person or anything from the account. The URL carries the
// signed token, so no-referrer keeps it out of the font and link requests.

import type { UnsubscribeFamily } from '../lib/email-unsubscribe.js';
import {
  THEME,
  appUrl,
  declStyle,
  escapeHtml,
  markUrl,
  notificationsUrl,
  themeRule,
  type ThemeRule,
} from './layout.js';
import { EMAIL_FONT, LIGHT } from './palette.js';

export const UNSUBSCRIBE_COPY = {
  pageTitle: 'Concert Crawl',
  markAlt: 'Concert Crawl',
  off: {
    digest: {
      title: 'The weekly digest is off',
      body: 'You won’t get it anymore. Account emails, like sign-in codes, still come when you ask for them.',
      back: 'Changed your mind? Turn it back on in Settings.',
    },
    product: {
      title: 'Product emails are off',
      body: 'You won’t get them anymore. Account emails, like sign-in codes, still come when you ask for them.',
      back: 'Changed your mind? Turn them back on in Settings.',
    },
  },
  badTitle: 'That link didn’t work',
  badBody:
    'This link is broken or too old. You can still turn emails off in Settings → Notifications.',
  downTitle: 'Something went wrong',
  downBody:
    'We couldn’t turn it off just now. Try the link again in a minute, or use Settings → Notifications.',
  settings: 'Open Settings',
  home: 'Go to Concert Crawl',
} as const;

export type UnsubscribePageState =
  | {
      kind: 'off';
      family: UnsubscribeFamily;
      /** False while Settings has no switch for this family to go back to. */
      canTurnBackOn: boolean;
    }
  | { kind: 'bad' }
  | { kind: 'down' };

const PAGE_RULES = {
  doneMark: themeRule('cc-done', (pal) => [
    ['border', `1.5px solid ${pal.signal}`],
    ['color', pal.signal],
  ]),
  warnMark: themeRule('cc-warn', (pal) => [
    ['border', `1.5px solid ${pal.warn}`],
    ['color', pal.warn],
  ]),
} as const satisfies Record<string, ThemeRule>;

const ALL_RULES: readonly ThemeRule[] = [
  THEME.page,
  THEME.card,
  THEME.edge,
  THEME.fg,
  THEME.muted,
  THEME.signal,
  THEME.onSignal,
  THEME.button,
  PAGE_RULES.doneMark,
  PAGE_RULES.warnMark,
];

const important = (rule: ThemeRule): string =>
  rule.dark.map(([prop, value]) => `${prop}:${value}!important;`).join('');

const PAGE_CSS = [
  ':root{color-scheme:light dark}',
  '.cc-unsub{padding:56px 16px}',
  '@media (min-width:640px){.cc-unsub{padding:120px 16px}}',
  '@media (prefers-color-scheme:dark){',
  ...ALL_RULES.map((rule) => `.${rule.cls}{${important(rule)}}`),
  '}',
].join('\n');

const text = (size: number, margin: number): string =>
  `margin:0;margin-top:${margin}px;font-family:${EMAIL_FONT};font-size:${size}px;line-height:1.55;`;

const link = (rule: ThemeRule, href: string, label: string): string =>
  `<a href="${escapeHtml(href)}" style="${declStyle(rule.light)}font-weight:600;text-decoration:underline;text-underline-offset:2px" class="${rule.cls}">${escapeHtml(label)}</a>`;

const homeLink = (): string =>
  `<p style="${text(14, 14)}">${link(THEME.muted, appUrl(), UNSUBSCRIBE_COPY.home)}</p>`;

const settingsButton = (): string =>
  `<div style="margin-top:22px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate"><tr><td align="center" bgcolor="${LIGHT.buttonFrom}" style="${declStyle(THEME.button.light)}border-radius:12px" class="${THEME.button.cls}"><a href="${escapeHtml(notificationsUrl())}" style="display:block;padding:15px 30px;font-family:${EMAIL_FONT};font-size:16px;font-weight:800;${declStyle(THEME.onSignal.light)}text-decoration:none" class="${THEME.onSignal.cls}">${escapeHtml(UNSUBSCRIBE_COPY.settings)}</a></td></tr></table></div>`;

const statusMark = (done: boolean): string => {
  const rule = done ? PAGE_RULES.doneMark : PAGE_RULES.warnMark;
  // The glyph is decorative: the heading says what happened.
  return `<div aria-hidden="true" style="width:44px;height:44px;border-radius:22px;${declStyle(rule.light)}text-align:center;line-height:42px;font-family:${EMAIL_FONT};font-size:20px;font-weight:800;margin:0 auto 18px;box-sizing:border-box" class="${rule.cls}">${done ? '✓' : '!'}</div>`;
};

const content = (
  state: UnsubscribePageState,
): { done: boolean; title: string; body: string; next: string } => {
  switch (state.kind) {
    case 'off': {
      const copy = UNSUBSCRIBE_COPY.off[state.family];
      const backLink = state.canTurnBackOn
        ? `<p style="${text(14, 18)}">${link(THEME.signal, notificationsUrl(), copy.back)}</p>`
        : '';
      return {
        done: true,
        title: copy.title,
        body: copy.body,
        next: `${backLink}${homeLink()}`,
      };
    }
    case 'bad':
      return {
        done: false,
        title: UNSUBSCRIBE_COPY.badTitle,
        body: UNSUBSCRIBE_COPY.badBody,
        next: `${settingsButton()}${homeLink()}`,
      };
    case 'down':
      return {
        done: false,
        title: UNSUBSCRIBE_COPY.downTitle,
        body: UNSUBSCRIBE_COPY.downBody,
        next: `${settingsButton()}${homeLink()}`,
      };
  }
};

export const renderUnsubscribePage = (state: UnsubscribePageState): string => {
  const { done, title, body, next } = content(state);
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="robots" content="noindex">
<meta name="referrer" content="no-referrer">
<title>${escapeHtml(UNSUBSCRIBE_COPY.pageTitle)}</title>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;800;900&amp;display=swap" rel="stylesheet">
<style>
${PAGE_CSS}
</style>
</head>
<body style="margin:0;${declStyle(THEME.page.light)}" class="${THEME.page.cls}">
<main style="min-height:100vh;box-sizing:border-box;font-family:${EMAIL_FONT}" class="cc-unsub">
<div style="max-width:440px;margin:0 auto;${declStyle(THEME.card.light)}border-radius:16px;overflow:hidden" class="${THEME.card.cls}">
<div style="height:4px;${declStyle(THEME.edge.light)}" class="${THEME.edge.cls}"></div>
<div style="padding:34px 28px 30px;text-align:center">
<img src="${escapeHtml(markUrl())}" width="40" height="40" alt="${escapeHtml(UNSUBSCRIBE_COPY.markAlt)}" style="display:block;margin:0 auto 22px;border-radius:9px">
${statusMark(done)}
<h1 style="margin:0;font-family:${EMAIL_FONT};font-weight:900;font-size:24px;line-height:1.12;letter-spacing:-0.025em;${declStyle(THEME.fg.light)}" class="${THEME.fg.cls}">${escapeHtml(title)}</h1>
<p style="${text(15, 10)}${declStyle(THEME.muted.light)}" class="${THEME.muted.cls}">${escapeHtml(body)}</p>
${next}
</div>
</div>
</main>
</body>
</html>`;
};
