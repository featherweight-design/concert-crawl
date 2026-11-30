// spotify_digest: the weekly digest (#763 spec §8.2), restyled for Emails v2
// (design/design_handoff_emails_v2, reference/weekly-digest*.html). The key
// keeps its Spotify name for the send-log history; the email is source-neutral.
//
// Up to 5 matched shows then "+N more this week". Zero-match weeks send the
// quiet variant: a calm note plus up to 2 taste picks, so the email always
// earns its open. Each row: photo with a 2px genre ring (or a genre tile with
// the artist's initial), the artist as a link, tour, date/time/venue in mono,
// price in mono, a View link, and optional Watching / Sold out chips. All
// colors come from the shell's theme rules; the genre ones are generated per
// bucket the email uses.

import {
  buttonRow,
  chip,
  edgeRow,
  footerRows,
  genreEdgeCell,
  genreThemeRules,
  headerRow,
  heading,
  highlight,
  kicker,
  lede,
  row,
  sectionLabel,
  thumb,
  viewLink,
} from '../atoms.js';
import {
  THEME,
  appUrl,
  declStyle,
  escapeHtml,
  renderEmailShell,
  renderTextShell,
  type ShellFooter,
  type ThemeRule,
} from '../layout.js';
import { EMAIL_FONT, EMAIL_MONO } from '../palette.js';
import type {
  DigestEmailShow,
  EmailTemplateVars,
  TemplateRenderer,
} from '../types.js';
import { sanitizeInlineText } from './format.js';

export const MAX_FEATURED_SHOWS = 5;
const MAX_TASTE_PICKS = 2;

// Copy from COPY.md (`dg.*`), copy-reviewed in emails PR 1a (zero-week subject
// and preheader tightened to the 45 and 90 character caps).
// Source-neutral by contract (native following PR 9): the digest goes to
// anyone who follows an artist, so naming Spotify would read as a lie to a
// follower who never connected it.
const COPY = {
  subject: (total: number): string =>
    `${total} shows this week by artists you follow`,
  subjectOne: '1 show this week by an artist you follow',
  subjectZero: 'Quiet week for your artists: two picks anyway',
  eyebrow: 'Weekly digest',
  kicker: (range: string): string => `This week in Denver · ${range}`,
  titleTail: 'by artists you follow.',
  titleOneTail: 'by an artist you follow.',
  sub: 'All of them playing Denver in the next 7 days.',
  zeroTitle: 'A quiet one for your artists.',
  zeroSub:
    'Nobody you follow is playing Denver this week. Two we think you’d click with anyway.',
  picks: 'Based on your taste',
  more: (total: number): string => `+${total} more this week`,
  cta: 'Open Concert Crawl',
  view: 'View',
  watching: 'Watching',
  soldOut: 'Sold out',
  note: 'You get this because you follow artists and turned on the weekly digest.',
} as const;

const count = (total: number): string =>
  `${total} ${total === 1 ? 'show' : 'shows'}`;

const FONT = EMAIL_FONT;
const MONO = EMAIL_MONO;

const themed = (rule: ThemeRule): string => declStyle(rule.light);

const metaLine = (show: DigestEmailShow): string => {
  const when = [show.dateLabel, show.timeLabel]
    .filter((part): part is string => part !== null)
    .join(' · ');
  const venue = sanitizeInlineText(show.venue);
  return `${escapeHtml(when)}<span class="cc-venue-sep"> · </span><span class="cc-venue">${escapeHtml(venue)}</span>`;
};

const showRow = (show: DigestEmailShow, last: boolean): string => {
  const artist = sanitizeInlineText(show.artist);
  const tour = show.tourName === null ? '' : sanitizeInlineText(show.tourName);
  const url = escapeHtml(show.url);
  const chips = [
    show.watching ? chip('signal', COPY.watching) : '',
    show.soldOut ? chip('accent', COPY.soldOut) : '',
  ].filter((part) => part !== '');
  return `<tr><td style="padding:0;${last ? '' : themed(THEME.ruleBottom)}" class="${last ? '' : THEME.ruleBottom.cls}"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;"><tr>${genreEdgeCell(show.genreBucket)}<td width="72" style="width:72px;padding:14px 0 14px 12px;vertical-align:top">${thumb(artist, show.imageUrl, show.genreBucket)}</td><td style="padding:14px 10px 14px 4px;vertical-align:top"><a href="${url}" style="font-family:${FONT};font-size:16px;font-weight:800;letter-spacing:-0.01em;line-height:1.25;${themed(THEME.fg)}text-decoration:none" class="${THEME.fg.cls}">${escapeHtml(artist)}</a>${tour === '' ? '' : `<div style="font-family:${FONT};font-size:13px;line-height:1.4;${themed(THEME.muted)}margin-top:2px" class="${THEME.muted.cls}">${escapeHtml(tour)}</div>`}<div style="font-family:${MONO};font-size:11.5px;line-height:1.55;${themed(THEME.muted)}margin-top:5px;letter-spacing:0.01em" class="${THEME.muted.cls}">${metaLine(show)}</div>${chips.length === 0 ? '' : `<div style="margin-top:7px">${chips.join(' ')}</div>`}</td><td width="64" align="right" style="width:64px;padding:14px 0;vertical-align:top">${show.priceLabel === null ? '' : `<div style="font-family:${MONO};font-size:13px;font-weight:700;${themed(THEME.fg)}white-space:nowrap" class="${THEME.fg.cls}">${escapeHtml(show.priceLabel)}</div>`}${viewLink(COPY.view, show.url)}</td></tr></table></td></tr>`;
};

const showList = (shows: DigestEmailShow[]): string =>
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">${shows
    .map((show, index) => showRow(show, index === shows.length - 1))
    .join('')}</table>`;

const showTextLines = (show: DigestEmailShow): string[] => {
  const artist = sanitizeInlineText(show.artist);
  const tour = show.tourName === null ? '' : sanitizeInlineText(show.tourName);
  const tags = [
    show.watching ? `[${COPY.watching}]` : '',
    show.soldOut ? `[${COPY.soldOut}]` : '',
  ].filter((tag) => tag !== '');
  const head = `${artist}${tour === '' ? '' : `: ${tour}`}`;
  const meta = [
    show.dateLabel,
    show.timeLabel,
    sanitizeInlineText(show.venue),
    show.priceLabel,
  ]
    .filter((part): part is string => part !== null && part !== '')
    .join(' · ');
  return [`- ${[head, ...tags].join(' ')}`, `  ${meta}`, `  ${show.url}`, ''];
};

export const renderSpotifyDigest: TemplateRenderer<
  EmailTemplateVars['spotify_digest']
> = ({ shows, tastePicks, unsubscribeUrl, weekLabel }) => {
  const zero = shows.length === 0;
  const featured = shows.slice(0, MAX_FEATURED_SHOWS);
  const moreCount = shows.length - featured.length;
  const picks = tastePicks.slice(0, MAX_TASTE_PICKS);
  const listed = zero ? picks : featured;
  const one = shows.length === 1;

  const subject = zero
    ? COPY.subjectZero
    : one
      ? COPY.subjectOne
      : COPY.subject(shows.length);
  const preheader = zero ? COPY.zeroSub : COPY.sub;
  const kickerText = COPY.kicker(weekLabel);

  const titleHtml = zero
    ? escapeHtml(COPY.zeroTitle)
    : `${highlight(count(shows.length))} ${escapeHtml(one ? COPY.titleOneTail : COPY.titleTail)}`;
  const subText = zero ? COPY.zeroSub : COPY.sub;

  const footer: ShellFooter = {
    kind: 'digest',
    note: COPY.note,
    ...(unsubscribeUrl === null ? {} : { unsubscribeUrl }),
  };

  const bodyRows = [
    edgeRow(),
    headerRow(COPY.eyebrow),
    row(
      '26px 36px 0 36px',
      `${kicker(kickerText)}${heading(titleHtml)}${lede(subText)}`,
    ),
    row(
      '18px 36px 0 36px',
      `${zero ? sectionLabel(COPY.picks) : ''}${showList(listed)}`,
    ),
    ...(!zero && moreCount > 0
      ? [
          row(
            '0 36px',
            // Centered under its own rule, underlined, with the arrow: as
            // reference/weekly-digest-more.html draws it.
            `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" style="padding:16px 0 0;${themed(THEME.ruleTop)}" class="${THEME.ruleTop.cls}"><a href="${escapeHtml(appUrl())}" style="font-family:${FONT};font-size:14px;font-weight:700;${themed(THEME.signal)}text-decoration:underline;text-underline-offset:2px" class="${THEME.signal.cls}">${escapeHtml(COPY.more(moreCount))} &rarr;</a></td></tr></table>`,
          ),
        ]
      : []),
    buttonRow(COPY.cta, appUrl()),
    footerRows(footer),
  ].join('\n');

  const textIntro = [
    `CONCERT CRAWL: ${kickerText}`,
    '',
    ...(zero
      ? [COPY.zeroTitle, COPY.zeroSub, '', COPY.picks.toUpperCase(), '']
      : [
          `${count(shows.length)} ${one ? COPY.titleOneTail : COPY.titleTail}`,
          COPY.sub,
          '',
        ]),
  ];
  const textMore =
    !zero && moreCount > 0 ? [`${COPY.more(moreCount)}: ${appUrl()}`, ''] : [];
  const text = [
    ...textIntro,
    ...listed.flatMap(showTextLines),
    ...textMore,
    `${COPY.cta}: ${appUrl()}`,
  ].join('\n');

  return {
    subject,
    preheader,
    html: renderEmailShell({
      title: subject,
      preheader,
      bodyRows,
      extraRules: genreThemeRules(listed.map((show) => show.genreBucket)),
    }),
    text: renderTextShell({ body: text, footer }),
  };
};
