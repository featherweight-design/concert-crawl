// invite_code: an admin emails an invite code (Emails v2, board 01,
// design/design_handoff_emails_v2/reference/invite*.html).
//
// The code sits on the share sheet's ticket: a label, the code printed in full,
// a perforation with notches, and an "Admits one" stub with the expiry (or No
// expiry). The button opens the invite screen with the code filled in
// (`/auth/code?code=`), the typed URL is the fallback when the button fails, and
// "What happens next" mirrors the sign-up step trail. The footer is the invite
// kind: who was invited, ignore it and nothing happens. No postal address.
//
// Registered beside the digest so it gets the same fixture and parity tests,
// but it is not a transactional send: the recipient has no account, so
// sendInviteCodeEmail sends it directly rather than through the per-user log.

import {
  buttonRow,
  edgeRow,
  footerRows,
  headerRow,
  heading,
  lede,
  row,
} from '../atoms.js';
import {
  THEME,
  declStyle,
  escapeHtml,
  renderEmailShell,
  renderTextShell,
  themeRule,
  webOrigin,
  type ShellFooter,
  type ThemeRule,
} from '../layout.js';
import { EMAIL_FONT, EMAIL_MONO } from '../palette.js';
import type { EmailTemplateVars, TemplateRenderer } from '../types.js';

// Copy from COPY.md (`inv.*`), copy-reviewed in emails PR 2.
export const INVITE_COPY = {
  subject: 'You’re invited to Concert Crawl',
  preheader: 'Your invite code is inside. Help us test it before launch.',
  eyebrow: 'Invite',
  // The count is the live venue total at send time (lib/live-venue-count.ts).
  body: (venueCount: number): string =>
    `Every show at ${venueCount} Denver venues in one calendar, crawled fresh every morning. We’re invite-only while we test it, and this code gets you in.`,
  codeLabel: 'Your invite code',
  stubOne: 'Admits one',
  stubExpires: (date: string): string => `Good until ${date}`,
  stubNoExpiry: 'No expiry',
  cta: 'Accept your invite',
  // HTML: "Button not working? Go to {url} and type the code."
  fallbackLead: 'Button not working? Go to ',
  fallbackTail: ' and type the code.',
  // Plain text has no button to fail, so it reads as the second way in.
  textFallback: (url: string): string => `Or go to ${url} and type the code.`,
  textCodeLabel: 'YOUR INVITE CODE',
  nextTitle: 'What happens next',
  next: ['Enter the code', 'Make your account', 'Check your email'],
} as const;

const DENVER_TZ = 'America/Denver';
const expiryDate = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  timeZone: DENVER_TZ,
});

/** The stub's right side: "Good until Dec 1" in Denver time, or No expiry. */
export const inviteExpiryLabel = (expiresAt: Date | null): string =>
  expiresAt === null
    ? INVITE_COPY.stubNoExpiry
    : INVITE_COPY.stubExpires(expiryDate.format(expiresAt));

/** The page the code is typed on, and the button's prefilled link to it. */
export const inviteCodePageUrl = (): string => `${webOrigin()}/auth/code`;
export const inviteAcceptUrl = (code: string): string =>
  `${inviteCodePageUrl()}?code=${encodeURIComponent(code)}`;

// The typed fallback drops the scheme: "concertcrawl.app/auth/code".
const displayUrl = (url: string): string => url.replace(/^https?:\/\//, '');

// ── the invite's own theme rules ─────────────────────────────
const RULES = {
  ticket: themeRule('cc-ticket', (pal) => [
    ['background-color', pal.inset],
    ['border', `1px solid ${pal.border}`],
  ]),
  perforation: themeRule('cc-perf', (pal) => [
    ['border-top', `2px dashed ${pal.border}`],
  ]),
  step: themeRule('cc-step', (pal) => [
    ['background-color', pal.stepFill],
    ['color', pal.signal],
  ]),
} as const satisfies Record<string, ThemeRule>;

const INVITE_RULES: readonly ThemeRule[] = Object.values(RULES);

const styled = (rule: ThemeRule, extra: string): string =>
  `style="${extra}${declStyle(rule.light)}" class="${rule.cls}"`;

const MONO_LABEL = `font-family:${EMAIL_MONO};font-size:10px;text-transform:uppercase;font-weight:700;line-height:1.4;`;
const TABLE = `role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"`;

// A 12px circle in the card's color, pulled half over the ticket's edge.
const notch = (side: 'left' | 'right'): string =>
  `<td width="12" style="width:12px;padding:0"><div ${styled(THEME.card, `width:12px;height:12px;border-radius:6px;margin-${side}:-7px;`)}>&nbsp;</div></td>`;

const ticket = (code: string, expiryLabel: string): string =>
  `<table ${TABLE} ${styled(RULES.ticket, 'border-collapse:separate;border-radius:14px;')}>` +
  `<tr><td align="center" style="padding:24px 16px 20px">` +
  `<div ${styled(THEME.muted, `${MONO_LABEL}letter-spacing:0.2em;`)}>${escapeHtml(INVITE_COPY.codeLabel)}</div>` +
  `<div style="margin-top:10px;font-family:${EMAIL_MONO};font-size:30px;font-weight:700;letter-spacing:0.06em;word-break:break-all;${declStyle(THEME.fg.light)}" class="${THEME.fg.cls} cc-code">${escapeHtml(code)}</div>` +
  `</td></tr>` +
  `<tr><td style="padding:0"><table ${TABLE} style="border-collapse:collapse;"><tr>${notch('left')}<td style="padding:0 4px"><div ${styled(RULES.perforation, 'height:0;line-height:0;font-size:0;')}>&nbsp;</div></td>${notch('right')}</tr></table></td></tr>` +
  `<tr><td style="padding:14px 20px 16px"><table ${TABLE} style="border-collapse:collapse;"><tr>` +
  `<td><div ${styled(THEME.muted, `${MONO_LABEL}letter-spacing:0.18em;`)}>${escapeHtml(INVITE_COPY.stubOne)}</div></td>` +
  `<td align="right"><div ${styled(THEME.signal, `${MONO_LABEL}letter-spacing:0.12em;`)}>${escapeHtml(expiryLabel)}</div></td>` +
  `</tr></table></td></tr></table>`;

const fallback = (): string =>
  `<p ${styled(THEME.muted, `margin:0;font-family:${EMAIL_FONT};font-size:13px;line-height:1.55;`)}>${escapeHtml(INVITE_COPY.fallbackLead)}<span ${styled(THEME.fg, `font-family:${EMAIL_MONO};font-size:12.5px;`)}>${escapeHtml(displayUrl(inviteCodePageUrl()))}</span>${escapeHtml(INVITE_COPY.fallbackTail)}</p>`;

const steps = (): string =>
  `<div ${styled(THEME.subtle, `font-family:${EMAIL_MONO};font-size:10px;letter-spacing:0.18em;text-transform:uppercase;font-weight:700;line-height:1.4;margin-bottom:6px;`)}>${escapeHtml(INVITE_COPY.nextTitle)}</div>` +
  `<table ${TABLE} style="border-collapse:collapse;">` +
  INVITE_COPY.next
    .map(
      (label, index) =>
        `<tr><td width="28" style="width:28px;vertical-align:top;padding:5px 0"><div ${styled(RULES.step, `width:22px;height:22px;border-radius:11px;text-align:center;font-family:${EMAIL_MONO};font-size:11px;font-weight:700;line-height:22px;`)}>${index + 1}</div></td>` +
        `<td ${styled(THEME.fg, `vertical-align:top;padding:6px 0 6px 6px;font-family:${EMAIL_FONT};font-size:14px;line-height:1.5;font-weight:600;`)}>${escapeHtml(label)}</td></tr>`,
    )
    .join('') +
  `</table>`;

export const renderInviteCode: TemplateRenderer<
  EmailTemplateVars['invite_code']
> = ({ code, email, expiresAt, venueCount }) => {
  const body = INVITE_COPY.body(venueCount);
  const { subject, preheader } = INVITE_COPY;
  const expiryLabel = inviteExpiryLabel(expiresAt);
  const acceptUrl = inviteAcceptUrl(code);
  const footer: ShellFooter = { kind: 'invite', email };

  const bodyRows = [
    edgeRow(),
    headerRow(INVITE_COPY.eyebrow),
    row(
      '26px 36px 0 36px',
      `${heading(escapeHtml(INVITE_COPY.subject))}${lede(body, 12)}`,
    ),
    row('24px 36px 0 36px', ticket(code, expiryLabel)),
    buttonRow(INVITE_COPY.cta, acceptUrl, '22px 36px 0 36px'),
    row('14px 36px 0 36px', fallback()),
    row('26px 36px 26px 36px', steps()),
    footerRows(footer),
  ].join('\n');

  const text = [
    'CONCERT CRAWL',
    '',
    INVITE_COPY.subject,
    '',
    body,
    '',
    `${INVITE_COPY.textCodeLabel}: ${code}`,
    expiryLabel,
    '',
    `${INVITE_COPY.cta}:`,
    acceptUrl,
    '',
    INVITE_COPY.textFallback(inviteCodePageUrl()),
    '',
    `${INVITE_COPY.nextTitle}:`,
    ...INVITE_COPY.next.map((label, index) => `${index + 1}. ${label}`),
  ].join('\n');

  return {
    subject,
    preheader,
    html: renderEmailShell({
      title: subject,
      preheader,
      bodyRows,
      extraRules: INVITE_RULES,
    }),
    text: renderTextShell({ body: text, footer }),
  };
};
