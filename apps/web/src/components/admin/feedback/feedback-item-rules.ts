import {
  ADMIN_FEEDBACK_VIEW_STATUSES,
  feedbackScreenshotOf,
  type AdminFeedbackItem,
  type AdminMissingShow,
} from '@concert-crawl/types';
import { ADMIN_COPY } from '@/components/admin/definitions/copy';
import {
  pageNameOf,
  pagePathOf,
} from '@/components/admin/needs-you/needs-you-rules';
import { deviceSummary } from '@/components/consumer/error-report/lib/report-context';
import { formatISODate } from '@/lib/time';
import { firstLine, kindOf, shortDay } from './feedback-list-rules';
import { metaString } from './github-issue';

const COPY = ADMIN_COPY.feedback.item;
const ROW = ADMIN_COPY.feedback.row;
const MT = 'America/Denver';

/** A Done item: resolved, archived, or moved there by an opened issue. */
export const isDoneItem = (item: AdminFeedbackItem): boolean =>
  ADMIN_FEEDBACK_VIEW_STATUSES.done.some((status) => status === item.status);

/** "Nov 7 · 9:02 PM", in Mountain Time. */
export const whenLine = (iso: string): string =>
  COPY.when(
    shortDay(iso),
    formatISODate(iso, MT, { hour: 'numeric', minute: '2-digit' }),
  );

/** The page by the nav's name ("Event"), or its path when it has none. */
export const pageLabel = (pageUrl: string): string =>
  pageNameOf(pageUrl) ?? pagePathOf(pageUrl);

/**
 * The title and the quote under it. A bug or idea is titled by its first
 * line and quotes the rest (none when it was one line); an error report and a
 * venue suggestion carry a set title and quote the whole message (addendum 7).
 */
export const headOf = (
  item: AdminFeedbackItem,
): { title: string; quote: string | null } => {
  const kind = kindOf(item);
  if (kind === 'errorReport')
    return {
      title: COPY.errorTitle(pageLabel(item.pageUrl)),
      quote: item.message.trim() || null,
    };
  if (kind === 'venueSuggestion')
    return { title: COPY.venueTitle, quote: item.message.trim() || null };
  if (kind === 'missingShow' && item.missingShow)
    return {
      title: COPY.showTitle(
        item.missingShow.artist,
        item.missingShow.venueName,
      ),
      quote: item.message.trim() || null,
    };
  const title = firstLine(item.message);
  const lines = item.message.split(/\r?\n/);
  const at = lines.findIndex((line) => line.trim() !== '');
  const rest = lines
    .slice(at + 1)
    .join('\n')
    .trim();
  return { title, quote: rest || null };
};

/** Who sent it: the handle, Sentry for an error report with no user (4a's rule), else nothing. */
export const fromOf = (item: AdminFeedbackItem): string | null =>
  item.submittedBy
    ? ROW.handle(item.submittedBy)
    : item.category === 'error_report' && item.userId === null
      ? ROW.sentry
      : null;

/** What `deviceSummary` says of a user agent it can't read. */
const UNREAD_AGENT = deviceSummary('');

/**
 * The device the reporter's widget named, or one read from its user agent;
 * "Unknown device" when neither says (5d#14).
 */
export const deviceOf = (item: AdminFeedbackItem): string => {
  const named = metaString(item, 'device');
  if (named) return named;
  const agent = metaString(item, 'userAgent');
  const summary = agent ? deviceSummary(agent) : UNREAD_AGENT;
  return summary === UNREAD_AGENT ? COPY.unknownDevice : summary;
};

/**
 * Beside the Done pill: "by @hugh, Nov 3"; "The Dec 1 crawl listed it" when a
 * crawl moved a missing show there by itself (`04/admin-crawl-found-d`); or
 * nothing with no resolver.
 */
export const doneByOf = (item: AdminFeedbackItem): string | null => {
  if (item.resolvedBy) {
    return COPY.doneBy(
      item.resolvedBy,
      item.resolvedAt ? shortDay(item.resolvedAt) : null,
    );
  }
  const crawledAt = item.missingShow?.listedByCrawlAt;
  return crawledAt ? COPY.crawlListedIt(shortDay(crawledAt)) : null;
};

export type FieldKey = keyof typeof COPY.fields;

export interface Field {
  key: FieldKey;
  value: string;
  /** Page and Sent from link to the page; From to the person. */
  href?: string;
  /** Error ID and Sentry event: mono, with Copy. */
  mono?: boolean;
}

const hostOf = (link: string): string =>
  URL.canParse(link) ? new URL(link).host.replace(/^www\./, '') : link;

/**
 * A missing show's lines in `04/admin-missing-show-d`'s order. The link shows
 * its host and opens the fan's address in a new tab; nothing here fetches it.
 */
const missingShowFields = (
  show: AdminMissingShow,
  from: Field[],
  page: Field,
): Field[] => {
  const named = show.alsoToldUs.flatMap((other) =>
    other.handle ? [other.handle] : [],
  );
  const also = COPY.alsoToldUsList(
    named,
    show.alsoToldUs.length - named.length,
  );
  return [
    ...from,
    ...(also ? [{ key: 'alsoToldUs' as const, value: also }] : []),
    ...(show.venueName
      ? [{ key: 'venue' as const, value: show.venueName }]
      : []),
    {
      key: 'date',
      value: COPY.showDate(
        formatISODate(`${show.eventDate}T12:00:00-07:00`, MT, {
          weekday: 'short',
          month: 'short',
          day: 'numeric',
        }),
      ),
    },
    ...(show.link
      ? [{ key: 'link' as const, value: hostOf(show.link), href: show.link }]
      : []),
    {
      key: 'lastCrawl',
      // Done by itself names the crawl that listed it, not the venue's
      // latest one, so the line agrees with "The {date} crawl listed it".
      value: show.listedByCrawlAt
        ? COPY.lastCrawlListedIt(whenLine(show.listedByCrawlAt))
        : show.lastCrawledAt
          ? COPY.lastCrawl(
              whenLine(show.lastCrawledAt),
              show.upcomingCount,
              show.listed,
            )
          : COPY.neverCrawled,
    },
    {
      key: 'listedThatNight',
      value: show.listedThatNight.length
        ? show.listedThatNight.join(', ')
        : COPY.nothingThatNight,
    },
    { ...page, key: 'sentFrom' },
  ];
};

/**
 * The item's field lines, in each board's order; a line with no value is
 * left out (addendum 7). `personHref` is the From line's link, when the
 * reporter is still a person the admin can open.
 */
export const fieldsOf = (
  item: AdminFeedbackItem,
  personHref: string | null,
): Field[] => {
  const kind = kindOf(item);
  const from = fromOf(item);
  const fromField: Field[] = from
    ? [
        {
          key: 'from',
          value: from,
          ...(item.submittedBy && personHref ? { href: personHref } : {}),
        },
      ]
    : [];
  const page: Field = {
    key: 'page',
    value: pageLabel(item.pageUrl),
    href: item.pageUrl,
  };
  const optional = (
    key: FieldKey,
    value: string | undefined,
    mono = false,
  ): Field[] => (value ? [{ key, value, ...(mono ? { mono } : {}) }] : []);

  const device: Field = { key: 'device', value: deviceOf(item) };

  if (kind === 'venueSuggestion')
    return [...fromField, { ...page, key: 'sentFrom' }];
  if (kind === 'missingShow' && item.missingShow)
    return missingShowFields(item.missingShow, fromField, page);
  // `12/feedback-reopen-d`: a Done item leads with From, then Page and Device.
  if (isDoneItem(item))
    return [
      ...fromField,
      page,
      device,
      ...optional('doing', metaString(item, 'doing')),
      ...optional('build', metaString(item, 'build')),
      ...optional('errorId', metaString(item, 'digest'), true),
      ...optional('sentryEvent', metaString(item, 'sentryEventId'), true),
    ];
  if (kind === 'errorReport')
    return [
      page,
      ...optional('doing', metaString(item, 'doing')),
      ...optional('build', metaString(item, 'build')),
      device,
      ...optional('errorId', metaString(item, 'digest'), true),
      ...optional('sentryEvent', metaString(item, 'sentryEventId'), true),
      ...fromField,
    ];
  return [
    page,
    device,
    ...optional('build', metaString(item, 'build')),
    ...fromField,
  ];
};

/**
 * The screenshot sent with a bug, when one was and it is an image we accept
 * (`feedbackScreenshotOf`: an inline raster data URL, never a URL to fetch).
 */
export const screenshotOf = (item: AdminFeedbackItem): string | undefined =>
  feedbackScreenshotOf(item.metadata) ?? undefined;

/**
 * Reply is drawn for a bug or an idea still to read, with a person behind it
 * and no reply yet: one was sent means Reply stays off, reopened or not.
 */
export const showsReply = (item: AdminFeedbackItem): boolean => {
  const kind = kindOf(item);
  return (
    !isDoneItem(item) &&
    item.reply === null &&
    item.userId !== null &&
    (kind === 'bug' || kind === 'idea')
  );
};

const JUST_NOW_MS = 5 * 60_000;

/** Beside the Done pill once replied: "Replied just now", then "by @hugh, Nov 3 · replied". */
export const repliedLineOf = (
  item: AdminFeedbackItem,
  now: Date = new Date(),
): string | null => {
  const doneBy = doneByOf(item);
  if (!item.reply) return doneBy;
  if (now.getTime() - Date.parse(item.reply.sentAt) < JUST_NOW_MS)
    return COPY.repliedJustNow;
  return doneBy ? COPY.repliedSuffix(doneBy) : null;
};

const dayWithYear = (iso: string): string =>
  formatISODate(iso, MT, { year: 'numeric', month: 'short', day: 'numeric' });

/** "Your reply · sent today, 2:14 PM", or the day it went, in Mountain Time. */
export const replyLabelOf = (
  sentAt: string,
  now: Date = new Date(),
): string => {
  const time = formatISODate(sentAt, MT, {
    hour: 'numeric',
    minute: '2-digit',
  });
  const day = shortDay(sentAt);
  return COPY.yourReply(
    dayWithYear(sentAt) === dayWithYear(now.toISOString())
      ? COPY.sentToday(time)
      : COPY.sentOn(day, time),
  );
};
