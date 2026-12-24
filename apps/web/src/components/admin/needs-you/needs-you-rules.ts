/**
 * The Needs you queue's pure rules: which pill a kind belongs to, the time word
 * on a card, and the card's lines. No React, so the rules are unit-tested.
 */
import type {
  CrawlStatus,
  NeedsYouCount,
  NeedsYouKind,
  NeedsYouQuiet,
} from '@concert-crawl/types';
import { ADMIN_COPY } from '@/components/admin/definitions/copy';
import type { Kind } from '@/components/admin/primitives/KindLabel';
import { RUN_STATUSES } from '@/components/admin/venues/overview/overview-data';
import {
  RUN_OUTCOME_TONE,
  runOutcome,
  runOutcomeKey,
} from '@/components/admin/venues/overview/overview-rules';
import { adminDollars, adminSubmittedRange } from '@/lib/admin/price-format';
import { runReader } from '@/components/admin/crawl-runs/runs-rules';
import type { AnswerParams, QueueRow, RunLine } from './needs-you-api';

const COPY = ADMIN_COPY.needsYou;

export type FilterKey =
  'all' | 'shows' | 'venues' | 'artists' | 'prices' | 'bugs';

export const FILTERS: readonly FilterKey[] = [
  'all',
  'shows',
  'venues',
  'artists',
  'prices',
  'bugs',
];

/** `07/kind-labels`: the pill a kind is counted under. */
/** Email failing has no chip: it shows under All only (addendum 7, item 4). */
const KIND_FILTER: Record<NeedsYouKind, Exclude<FilterKey, 'all'> | null> = {
  'show-dropped': 'shows',
  'show-moved': 'shows',
  'event-low-confidence': 'shows',
  'show-report': 'shows',
  'venue-failing': 'venues',
  'venue-blocked': 'venues',
  'venue-quiet': 'venues',
  'venue-no-reply': 'venues',
  'venue-notice': 'venues',
  artist: 'artists',
  'price-check': 'prices',
  'price-batch': 'prices',
  bug: 'bugs',
  'email-failing': null,
};

/** The small-caps label a kind wears (rule 8). */
const KIND_LABEL: Record<NeedsYouKind, Kind> = {
  'show-dropped': 'show',
  'show-moved': 'show',
  'event-low-confidence': 'event',
  'show-report': 'show',
  'venue-failing': 'venue',
  'venue-blocked': 'venue',
  'venue-quiet': 'venue',
  'venue-no-reply': 'venue',
  'venue-notice': 'venue',
  artist: 'artist',
  'price-check': 'priceCheck',
  'price-batch': 'prices',
  bug: 'bug',
  'email-failing': 'email',
};

export const kindLabelOf = (kind: NeedsYouKind): Kind => KIND_LABEL[kind];

/** A blocked venue and failing email are drawn urgent (red); every other kind keeps its tone. */
export const isUrgent = (kind: NeedsYouKind): boolean =>
  kind === 'venue-blocked' || kind === 'email-failing';

export const inFilter = (row: QueueRow, filter: FilterKey): boolean =>
  filter === 'all' || KIND_FILTER[row.kind] === filter;

/** The count on a pill. Server counts describe the whole queue, whatever the filter. */
export const filterCount = (
  count: NeedsYouCount,
  filter: FilterKey,
): number => {
  if (filter === 'all') return count.decisions;
  let total = 0;
  for (const kind of Object.keys(KIND_FILTER)) {
    if (isKind(kind) && KIND_FILTER[kind] === filter)
      total += count.byKind[kind];
  }
  return total;
};

const isKind = (value: string): value is NeedsYouKind =>
  Object.hasOwn(KIND_FILTER, value);

/** "9:14 AM", a send's time in Mountain Time. */
export const emailClock = (iso: string): string =>
  new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Denver',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(iso));

/** "show_moved" as "Show moved": the send log keeps template keys, not names. */
export const emailNameOf = (templateKey: string): string => {
  const words = templateKey.replaceAll('_', ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

const DAY_MS = 86_400_000;

/** `YYYY-MM-DD` as a UTC day number, so date arithmetic ignores the clock. */
const dayNumber = (date: string): number =>
  Date.parse(`${date}T00:00:00Z`) / DAY_MS;

/** Today's date in Mountain Time, `YYYY-MM-DD`. */
export const mountainToday = (now: Date): string =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Denver',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);

/**
 * The time word on a card (addendum 3): Today, Tomorrow, "In N days" up to 13,
 * then the date ("Sat, Nov 28"). Soon means Today or Tomorrow, drawn pink. An
 * item with no date has no word.
 */
export const whenOf = (
  fanDate: string | null,
  today: string,
): { word: string; soon: boolean } | null => {
  if (!fanDate) return null;
  const days = Math.round(dayNumber(fanDate) - dayNumber(today));
  if (days <= 0) return { word: COPY.when.today, soon: true };
  if (days === 1) return { word: COPY.when.tomorrow, soon: true };
  if (days <= 13) return { word: COPY.when.inDays(days), soon: false };
  return {
    word: new Intl.DateTimeFormat('en-US', {
      timeZone: 'UTC',
      weekday: 'short',
      month: 'short',
      day: 'numeric',
    }).format(new Date(`${fanDate}T00:00:00Z`)),
    soon: false,
  };
};

/** "Thu Nov 12", the date in a card's meta line. */
export const metaDate = (fanDate: string): string =>
  new Intl.DateTimeFormat('en-US', {
    timeZone: 'UTC',
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  })
    .format(new Date(`${fanDate}T00:00:00Z`))
    .replace(',', '');

/**
 * "8 PM" or "7:30 PM" from a stored `HH:MM:SS` show time (venue-local, so no
 * zone to convert). Null for no time or one that does not parse.
 */
export const metaTime = (
  showTime: string | null | undefined,
): string | null => {
  const match = /^(\d{2}):(\d{2})/.exec(showTime ?? '');
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = match[2];
  if (hour > 23) return null;
  const clock = hour % 12 === 0 ? 12 : hour % 12;
  const suffix = hour < 12 ? 'AM' : 'PM';
  return minute === '00'
    ? `${clock} ${suffix}`
    : `${clock}:${minute} ${suffix}`;
};

/** The card's meta line: "Globe Hall · Thu Nov 12 · 8 PM". */
/** A price check's card meta ends with what is listed now: "listed $29–$64". */
const listedMetaOf = (row: QueueRow): string | null => {
  if (row.kind !== 'price-check' || !row.priceFacts) return null;
  const range = adminSubmittedRange(
    row.priceFacts.listed,
    row.priceFacts.listedMax,
  );
  return range === null ? null : COPY.listedMeta(range);
};

/** A venue notice's meta names its run: "Nov 11, 3 AM run · first show Thu Nov 12". */
const noticeMetaOf = (row: QueueRow): (string | null)[] => {
  const stamp = row.noticeFacts?.runAt
    ? mountainStamp(row.noticeFacts.runAt)
    : null;
  return [
    stamp ? COPY.noticeRun(stamp) : null,
    row.fanDate ? COPY.noticeFirst(metaDate(row.fanDate)) : null,
  ];
};

/** "Amphitheater · last 14 runs": the title already names the venue. */
const quietMetaOf = (row: QueueRow): (string | null)[] => [
  row.quiet?.venueType ?? null,
  row.lastRuns.length > 0
    ? COPY.lastRunsMeta(Math.min(row.lastRuns.length, 14))
    : null,
];

export const metaOf = (row: QueueRow): string =>
  (row.kind === 'venue-quiet'
    ? quietMetaOf(row)
    : [
        row.venueName,
        ...(row.kind === 'venue-notice'
          ? noticeMetaOf(row)
          : [
              row.fanDate ? metaDate(row.fanDate) : null,
              metaTime(row.showTime),
              listedMetaOf(row),
            ]),
      ]
  )
    .filter((part): part is string => part !== null)
    .join(' · ');

const ISO_DATE = /^(\d{4}-\d{2}-\d{2})(?:T|$)/;

/**
 * An evidence line's value as the queue says it: an ISO date as "Thu Nov 12",
 * an artist's match status in words, anything else as the API sent it.
 */
export const evidenceText = (label: string, value: string): string => {
  if (label === 'Match status') return COPY.matchStatus(value);
  const date = ISO_DATE.exec(value)?.[1];
  return date ? metaDate(date) : value;
};

export const evidenceValue = (row: QueueRow, label: string): string | null => {
  const value = row.evidence.find((line) => line.label === label)?.value;
  return value === undefined ? null : evidenceText(label, value);
};

/**
 * The word after the kind label: the fan date for most items, and "Batch" for
 * a price batch, whose shows span a range (`02/a-batch-of-prices`).
 */
export const whenOfRow = (
  row: QueueRow,
  today: string,
): { word: string; soon: boolean; danger?: boolean } | null => {
  if (row.kind === 'price-batch') return { word: COPY.batch, soon: false };
  // Failing email is happening now, drawn red (addendum 7, item 4).
  if (row.kind === 'email-failing')
    return { word: COPY.when.now, soon: false, danger: true };
  // The cause is asked, not told: "Off-season?" (`02/needs-you-desktop`).
  if (row.kind === 'venue-quiet')
    return row.quiet?.cause
      ? { word: COPY.quietWhen[row.quiet.cause], soon: false }
      : null;
  return whenOf(row.fanDate, today);
};

/**
 * The right-hand figure on a card's top line. A price batch names the window
 * its shows fall in ("Shows in 2–30 days"), or nothing when the API sends no
 * single window (a held price is in the batch).
 */
export const impactOf = (row: QueueRow): string => {
  if (row.kind === 'price-batch')
    return row.fanWindow
      ? COPY.batchWindow(row.fanWindow.minDays, row.fanWindow.maxDays)
      : '';
  if (row.kind === 'event-low-confidence') return COPY.hiddenUntilDecided;
  if (row.kind === 'email-failing') return COPY.everyEmail;
  if (row.kind === 'artist' && row.reportCount !== null && row.reportCount > 0)
    return COPY.reports(row.reportCount);
  if (row.watchers > 0) return COPY.watching(row.watchers);
  return COPY.noFanImpact;
};

/** "April": the month a date falls in. */
const monthName = (date: string): string =>
  new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'long' }).format(
    new Date(`${date}T00:00:00Z`),
  );

/** The card's one line for a venue with fewer shows than usual. */
const quietWhat = (quiet: NeedsYouQuiet): string => {
  const what = COPY.what.venueQuiet;
  switch (quiet.cause) {
    case 'off_season':
      return quiet.monthsLastYear !== null && quiet.offSeasonUntil !== null
        ? what.offSeasonLastYear(monthName(quiet.offSeasonUntil))
        : what.offSeasonOutdoor;
    case 'page_change':
      return what.pageChange;
    case 'cap':
      return what.cap(quiet.eventsFound);
    case null:
      return what.unknown;
  }
};

/** LIKELY CAUSE on its panel: the guess and why, then what the page lists. */
export const quietCauseText = (quiet: NeedsYouQuiet, today: string): string => {
  const cause = PANEL.venue.quiet;
  const lists = cause.lists(quiet.eventsFound);
  switch (quiet.cause) {
    case 'off_season':
      return cause.sentences([
        quiet.monthsLastYear !== null && quiet.offSeasonUntil !== null
          ? cause.offSeasonLastYear(
              monthName(today),
              monthName(quiet.offSeasonUntil),
            )
          : cause.offSeasonOutdoor,
        lists,
      ]);
    case 'page_change': {
      const reader = runReader(quiet.reader);
      const usual = runReader(quiet.usualReader);
      return cause.sentences([
        reader !== null && usual !== null
          ? cause.pageChange(reader, usual)
          : cause.pageChangePlain,
        lists,
      ]);
    }
    case 'cap':
      return cause.cap(quiet.eventsFound);
    case null:
      return cause.sentences([cause.unknown, lists]);
  }
};

/** One bar of SHOWS FOUND PER RUN. */
export interface QuietBar {
  day: string;
  /** Null for a run that read nothing (failed, or skipped with no read before). */
  shows: number | null;
  low: boolean;
}

/**
 * The last fourteen runs, oldest first. A run that found the page unchanged
 * read no shows itself: the page still listed what the read before it found,
 * so its bar repeats that one.
 */
export const quietBarsOf = (row: Pick<QueueRow, 'lastRuns'>): QuietBar[] => {
  let last: { shows: number; low: boolean } | null = null;
  return [...row.lastRuns]
    .sort((left, right) => Date.parse(right.at) - Date.parse(left.at))
    .slice(0, 14)
    .reverse()
    .map((run) => {
      const day = mountainDay(run.at) ?? '';
      if (run.status === 'success' && run.eventsFound !== null) {
        last = { shows: run.eventsFound, low: run.low === true };
        return { day, ...last };
      }
      // Read fine, and listed nothing: the lowest read there is.
      if (run.status === 'partial' && run.eventsFound === 0) {
        last = { shows: 0, low: true };
        return { day, ...last };
      }
      return run.reason === 'page_unchanged' && last !== null
        ? { day, ...last }
        : { day, shows: null, low: false };
    });
};

/** The card's "what happened" line, built from the item's evidence. */
export const whatOf = (row: QueueRow): string => {
  const what = COPY.what;
  switch (row.kind) {
    case 'show-dropped':
      return what.showDropped(row.venueName, evidenceValue(row, 'Last seen'));
    case 'show-moved':
      return what.showMoved(evidenceValue(row, 'At'));
    case 'venue-failing':
      return what.venueFailing(evidenceValue(row, 'Consecutive failures'));
    case 'venue-blocked':
      return what.venueBlocked(evidenceValue(row, 'HTTP status'));
    case 'venue-quiet':
      return row.quiet ? quietWhat(row.quiet) : '';
    case 'venue-no-reply':
      return what.venueNoReply;
    case 'venue-notice':
      return what.venueNotice(row.venueName, row.otherShowsCrawledFine);
    case 'artist':
      return what.artist(
        evidenceValue(row, 'Match status'),
        evidenceValue(row, 'Open reports'),
      );
    case 'event-low-confidence':
      return what.eventLowConfidence(evidenceValue(row, 'Confidence'));
    case 'show-report':
      return row.reportFacts
        ? what.showReport(
            PANEL.showReport.says[row.reportFacts.status],
            row.reportFacts.confirms,
          )
        : '';
    case 'price-check':
      return what.priceCheck(
        adminSubmittedRange(
          row.priceFacts?.listed ?? null,
          row.priceFacts?.listedMax ?? null,
        ) ?? evidenceValue(row, 'Listed price'),
        adminSubmittedRange(
          row.priceFacts?.checked ?? null,
          row.priceFacts?.checkedMax ?? null,
        ) ?? evidenceValue(row, 'Checked price'),
      );
    case 'price-batch':
      return what.priceBatch(evidenceValue(row, 'Prices'));
    case 'bug':
      return what.bug(evidenceValue(row, 'Page'));
    case 'email-failing':
      return what.emailFailing(
        row.emailFacts?.failedSends.length ?? 0,
        row.emailFacts?.failedSends[0]?.httpStatus ?? null,
        row.emailFacts?.failedSends[0]
          ? emailClock(row.emailFacts.failedSends[0].at)
          : null,
      );
  }
};

/**
 * The label a card draws on an answer. A price check's two buttons name the
 * price they pick ("Use $45", "Keep $29", as `needs-you-mobile` draws them);
 * every other answer keeps the API's own label.
 */
export const cardLabelOf = (
  row: QueueRow,
  answer: { slug: string; label: string },
): string => {
  // The batch card's lead answer carries the count of prices it approves.
  if (
    row.kind === 'price-batch' &&
    answer.slug === 'approve_all' &&
    row.submissionIds.length > 0
  )
    return COPY.approveAllCount(row.submissionIds.length);
  // The card has room for the short word (`02/needs-you-desktop`).
  if (row.kind === 'venue-quiet' && answer.slug === 're_crawl_now')
    return COPY.recrawlShort;
  if (row.kind !== 'price-check') return answer.label;
  const price = adminDollars(
    answer.slug === 'use_checked_price'
      ? (row.priceFacts?.checked ?? null)
      : answer.slug === 'keep_listed_price'
        ? (row.priceFacts?.listed ?? null)
        : null,
  );
  if (price === null) return answer.label;
  return answer.slug === 'use_checked_price'
    ? COPY.panel.priceCheck.use(price)
    : COPY.panel.priceCheck.keep(price);
};

/**
 * The answers a card offers: the suggested one first, at most three (addendum
 * 3). The panel offers them all. Navigation-only answers stay on the panel.
 */
export const cardAnswers = (row: QueueRow) =>
  [...row.answers]
    .sort((left, right) => Number(right.suggested) - Number(left.suggested))
    .slice(0, 3);

/**
 * Answers that open the item instead of writing: the API refuses them (400),
 * so the queue opens the item's panel for them (2c draws what they lead to).
 */
export const NAVIGATION_SLUGS: ReadonlySet<string> = new Set([
  'edit_then_list',
  'review',
]);

/** Splits a venue notice into its show cards: a view of the queue, not a decision. */
export const LOOK_AT_EACH_SLUG = 'look_at_each';

/** Email failing's two answers act in the browser; the API refuses both. */
export const EMAIL_SLUGS: ReadonlySet<string> = new Set([
  'send_test',
  'email_on_health',
]);

/** The venue answers that open the Pause panel before they go to the API. */
export const PAUSE_SLUGS: ReadonlySet<string> = new Set([
  'keep_paused',
  'pause_crawling',
]);

/**
 * The fields an answer always carries. A price check's two answers take a
 * reason the boards do not draw a field for, so the queue records where the
 * call was made; every other answer takes none by default.
 */
export const defaultParams = (slug: string): AnswerParams | undefined =>
  slug === 'use_checked_price' || slug === 'keep_listed_price'
    ? { reason: COPY.priceCheckReason }
    : undefined;

const SNOOZE_HOUR = 8;

/**
 * 8 AM Mountain on `date` (`YYYY-MM-DD`), as an ISO instant with the offset
 * Mountain Time has that day (-07:00 in winter, -06:00 in summer), so a snooze
 * returns at the drawn "tomorrow at 8 AM" whatever the viewer's own zone.
 */
export const eightAmMountain = (date: string): string => {
  const offsets = ['-07:00', '-06:00'];
  for (const offset of offsets) {
    const instant = `${date}T0${SNOOZE_HOUR}:00:00${offset}`;
    const hour = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Denver',
      hour: 'numeric',
      hourCycle: 'h23',
    }).format(new Date(instant));
    if (Number(hour) === SNOOZE_HOUR) return instant;
  }
  return `${date}T0${SNOOZE_HOUR}:00:00${offsets[0]}`;
};

/** `YYYY-MM-DD`, `days` after Mountain Time's today. */
export const mountainDayAhead = (now: Date, days: number): string => {
  const today = mountainToday(now);
  return new Date(dayNumber(today) * DAY_MS + days * DAY_MS)
    .toISOString()
    .slice(0, 10);
};

/** "Wed, Nov 18": a snooze's return day in the menu. */
export const snoozeDayLabel = (date: string): string =>
  new Intl.DateTimeFormat('en-US', {
    timeZone: 'UTC',
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  }).format(new Date(`${date}T00:00:00Z`));

/**
 * The counts after an answer: one fewer decision of its kind, one more handled
 * today. A snooze leaves `handledToday` alone (nothing was decided).
 */
export const countAfterRemoval = (
  count: NeedsYouCount,
  kind: NeedsYouKind,
  handled: boolean,
): NeedsYouCount => ({
  decisions: Math.max(0, count.decisions - 1),
  handledToday: count.handledToday + (handled ? 1 : 0),
  byKind: { ...count.byKind, [kind]: Math.max(0, count.byKind[kind] - 1) },
});

/** The card's headline name for an answered line: the title up to " w/ ". */
export const answeredName = (title: string): string =>
  title.split(' w/ ')[0] ?? title;

// ---------------------------------------------------------------------------
// The evidence panel's drawn layouts (02/show-dropped, show-moved, venue-*)
// ---------------------------------------------------------------------------

const PANEL = COPY.panel;

const mountainParts = (iso: string) => {
  const instant = new Date(iso);
  if (Number.isNaN(instant.getTime())) return null;
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Denver',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hourCycle: 'h12',
  }).formatToParts(instant);
  const pick = (type: string) =>
    parts.find((part) => part.type === type)?.value ?? '';
  return {
    month: pick('month'),
    day: pick('day'),
    hour: pick('hour'),
    minute: pick('minute'),
    period: pick('dayPeriod').toUpperCase(),
  };
};

/** "Nov 11", an instant's Mountain Time day. Null when it does not parse. */
export const mountainDay = (iso: string): string | null => {
  const parts = mountainParts(iso);
  return parts ? `${parts.month} ${parts.day}` : null;
};

/** "3 AM" or "3:02 AM" from `mountainParts`' hour, minute and period. */
const clockOf = (
  parts: NonNullable<ReturnType<typeof mountainParts>>,
): string =>
  `${parts.minute === '00' ? parts.hour : `${parts.hour}:${parts.minute}`} ${parts.period}`;

/** "Nov 9, 3 AM" or "Nov 9, 3:02 AM", an instant in Mountain Time. */
export const mountainStamp = (iso: string): string | null => {
  const parts = mountainParts(iso);
  if (!parts) return null;
  return `${parts.month} ${parts.day}, ${clockOf(parts)}`;
};

/**
 * The All clear card's "Next crawl" value: "Tonight, 3:07 AM", or "Today, ..."
 * when the crawl is still ahead on today's Mountain Time date. Null when the
 * instant does not parse.
 */
export const nextCrawlWhen = (iso: string, now: Date): string | null => {
  const parts = mountainParts(iso);
  if (!parts) return null;
  const sameDay = mountainDay(iso) === mountainDay(now.toISOString());
  return `${sameDay ? 'Today' : 'Tonight'}, ${clockOf(parts)}`;
};

/** The days from `today` to `fanDate`, or null when there is no date. */
const daysUntil = (fanDate: string | null, today: string): number | null =>
  fanDate ? Math.round(dayNumber(fanDate) - dayNumber(today)) : null;

/** The chip under a show panel's title: "Tomorrow · Thu Nov 12". */
export const whenChipOf = (
  fanDate: string | null,
  today: string,
): { text: string; soon: boolean } | null => {
  const when = whenOf(fanDate, today);
  const days = daysUntil(fanDate, today);
  if (!when || !fanDate || days === null) return null;
  const date = metaDate(fanDate);
  return days > 13
    ? { text: date, soon: false }
    : { text: `${when.word} · ${date}`, soon: when.soon };
};

/** "tomorrow", "in 3 days" or "Sat Nov 28": how the sentence says the date. */
export const whenWord = (fanDate: string, today: string): string => {
  const days = daysUntil(fanDate, today) ?? 0;
  if (days <= 0) return COPY.when.today.toLowerCase();
  if (days === 1) return COPY.when.tomorrow.toLowerCase();
  if (days <= 13) return COPY.when.inDays(days).toLowerCase();
  return metaDate(fanDate);
};

/** WHO SEES IT on a dropped show. */
export const whoSeesDropped = (
  row: QueueRow,
  today: string,
  ranksFirst: boolean,
): string => {
  const watching = PANEL.showDropped.watchers(row.watchers);
  // The chip above already says when; the sentence earns its place only for
  // the show that ranks first.
  if (!row.fanDate || !ranksFirst) return watching;
  return `${watching} ${PANEL.showDropped.itsWhen(whenWord(row.fanDate, today))}`;
};

/** WHAT HAPPENED on a dropped show. */
export const droppedWhat = (row: QueueRow): string => {
  const seen = row.lastSeenAt
    ? mountainDay(row.lastSeenAt)
    : evidenceValue(row, 'Last seen');
  return PANEL.showDropped.wasOn(answeredName(row.title), row.venueName, seen);
};

/** WHAT HAPPENED on a venue notice. */
export const noticeWhat = (row: QueueRow): string => {
  const runAt = row.noticeFacts?.runAt ?? null;
  const what = PANEL.venueNotice.what(
    row.noticeFacts?.shows.length ?? 0,
    row.venueName,
    row.lastSeenAt ? mountainDay(row.lastSeenAt) : null,
    runAt ? mountainDay(runAt) : null,
  );
  return row.otherShowsCrawledFine === null
    ? what
    : `${what} ${PANEL.venueNotice.others(row.otherShowsCrawledFine)}`;
};

/** WHO SEES IT on a venue notice. */
export const whoSeesNotice = (row: QueueRow, today: string): string => {
  const watching = PANEL.venueNotice.watchers(row.watchers);
  return row.fanDate
    ? `${watching} ${PANEL.venueNotice.first(whenWord(row.fanDate, today))}`
    : watching;
};

/** The date in a moved show's "Looks like" line ("<title> on 2026-11-14"). */
export const lookalikeDate = (row: QueueRow): string | null => {
  const value = row.evidence.find((line) => line.label === 'Looks like')?.value;
  const date = value ? /\son (\d{4}-\d{2}-\d{2})$/.exec(value)?.[1] : undefined;
  return date ? metaDate(date) : null;
};

/** The failed-crawl count on a failing venue, or null. */
export const failuresOf = (row: QueueRow): number | null => {
  const count = Number(
    row.evidence.find((line) => line.label === 'Consecutive failures')?.value,
  );
  return Number.isInteger(count) && count > 0 ? count : null;
};

/** "Nov 11 at 3:02 AM": when a venue's newest run happened, or null. */
export const latestRunWhen = (
  row: Pick<QueueRow, 'lastRuns'>,
): string | null => {
  const [latest] = [...row.lastRuns].sort(
    (left, right) => Date.parse(right.at) - Date.parse(left.at),
  );
  return latest
    ? (mountainStamp(latest.at)?.replace(', ', ' at ') ?? null)
    : null;
};

/** The recorded robots.txt result in words, or null when none or unchecked. */
export const robotsText = (robots: string | null): string | null => {
  if (robots === 'yes') return PANEL.venue.robotsResult.yes;
  if (robots === 'no') return PANEL.venue.robotsResult.no;
  return null;
};

/** The HTTP status on a blocked venue ("429"), or null. */
export const httpStatusOf = (row: QueueRow): string | null =>
  row.evidence.find((line) => line.label === 'HTTP status')?.value ?? null;

const STATUS_NAMES: Record<string, string> = {
  '403': '403 Forbidden',
  '429': '429 Too Many Requests',
};

/** "429 Too Many Requests", or "HTTP 418" for a status with no name here. */
export const statusPhrase = (status: string): string =>
  STATUS_NAMES[status] ?? `HTTP ${status}`;

/** A ticket tier as the board writes it: "GA", "VIP". */
export const tierWord = (tier: string | null): string | null =>
  tier ? tier.replace(/_/g, ' ').toUpperCase() : null;

/** "Sep 18" for a submission instant, in Mountain Time. */
export const priceDay = (iso: string | null): string | null =>
  iso ? mountainDay(iso) : null;

/** "Today, 9:14 AM" for an instant on `today`, else "Nov 12, 9:14 AM". */
export const todayStamp = (
  iso: string | null,
  today: string,
): string | null => {
  if (!iso) return null;
  const stamp = mountainStamp(iso);
  if (!stamp) return null;
  const day = mountainDay(iso);
  const sameDay = day !== null && day === mountainDay(`${today}T18:00:00Z`);
  return sameDay
    ? stamp.replace(`${day},`, `${PANEL.priceCheck.today},`)
    : stamp;
};

/** Minutes since `iso`, or null when it does not parse. */
export const minutesSince = (
  iso: string | null,
  nowMs: number,
): number | null => {
  const then = iso ? Date.parse(iso) : Number.NaN;
  return Number.isFinite(then)
    ? Math.max(0, Math.round((nowMs - then) / 60000))
    : null;
};

/** A path from a page URL ("/events/abc"), or what was sent when it is not one. */
export const pagePathOf = (pageUrl: string): string => {
  try {
    const url = new URL(pageUrl);
    return `${url.pathname}${url.search}`;
  } catch {
    return pageUrl;
  }
};

/**
 * A report's page by name ("Event", "Browse"), from the first part of its
 * path; null when the app has no name for it, so the caller keeps the path.
 */
export const pageNameOf = (pageUrl: string): string | null => {
  let pathname: string;
  try {
    pathname = new URL(pageUrl).pathname;
  } catch {
    return null;
  }
  const [first = '', second] = pathname
    .split('/')
    .filter((part) => part !== '');
  const name = PANEL.bug.pageNames.find(([segment]) => segment === first)?.[1];
  if (name === undefined) return null;
  const detail = PANEL.bug.pageNamesDetail;
  return second !== undefined && Object.hasOwn(detail, first)
    ? (detail[first] ?? name)
    : name;
};

/** The panel's title, as the board draws it for each of the four kinds. */
export const panelTitleOf = (row: QueueRow): string => {
  switch (row.kind) {
    case 'artist': {
      const reasons = row.artistFacts?.reportReasons ?? [];
      return row.reportCount &&
        reasons.length === 1 &&
        reasons[0] === 'wrong_photo'
        ? PANEL.artist.title(row.reportCount, row.title)
        : row.title;
    }
    case 'event-low-confidence': {
      // The board quotes the show's own name ("The Purpose Progression"), not
      // the whole listing title with the headliner in front of it.
      const artist = row.eventFacts?.artist?.trim();
      const prefix = artist ? `${artist}: ` : null;
      return PANEL.event.title(
        prefix && row.title.startsWith(prefix)
          ? row.title.slice(prefix.length)
          : row.title,
      );
    }
    case 'price-check': {
      const facts = row.priceFacts;
      const price = facts
        ? adminSubmittedRange(facts.checked, facts.checkedMax)
        : null;
      if (!facts || price === null) return row.title;
      return facts.checkedMax === null
        ? PANEL.priceCheck.titleStarts(row.title, tierWord(facts.tier), price)
        : PANEL.priceCheck.titleIs(row.title, tierWord(facts.tier), price);
    }
    case 'show-report':
      return row.reportFacts
        ? PANEL.showReport.title[row.reportFacts.status](
            answeredName(row.title),
          )
        : row.title;
    case 'bug':
      return `“${row.title}”`;
    case 'show-dropped':
      return PANEL.showDropped.title(answeredName(row.title), row.venueName);
    case 'show-moved':
      return row.moveTo?.venueName
        ? PANEL.showMoved.title(answeredName(row.title), row.moveTo.venueName)
        : row.title;
    case 'venue-failing':
      return PANEL.venue.failingTitle(row.venueName, failuresOf(row));
    case 'venue-blocked':
      return PANEL.venue.blockedTitle(row.venueName);
    default:
      return row.title;
  }
};

/** LIKELY CAUSE: a sentence for the error class, or what the API sent. */
export const causeText = (cause: string): string => {
  const known = Object.entries(PANEL.venue.cause).find(
    ([key]) => key === cause,
  );
  return known ? known[1] : cause;
};

const isRunStatus = (status: string): status is CrawlStatus =>
  RUN_STATUSES.some((known) => known === status);

/**
 * The word a run wears, through the one reason-first mapping the run chips
 * use (`runOutcomeKey`), so a 403 reads Blocked here as it does on the chip,
 * in the chip's tone (`RUN_OUTCOME_TONE`): Not run grey, robots.txt amber.
 * A grey word reads in the muted ink, as the chip's does. A status this
 * build doesn't know shows as sent, in danger.
 */
const runWord = (run: RunLine): { word: string; tone: string } => {
  if (!isRunStatus(run.status)) {
    return { word: run.status, tone: RUN_OUTCOME_TONE.failed };
  }
  const outcome = {
    status: run.status,
    reason: run.reason ?? null,
    low: run.low === true,
  };
  const tone = RUN_OUTCOME_TONE[runOutcomeKey(outcome)];
  return {
    word: runOutcome(outcome),
    tone: tone === 'var(--fg-subtle)' ? 'var(--fg-muted)' : tone,
  };
};

/** The last fourteen runs, newest first, each with its Mountain Time day. */
export const lastRunsOf = (
  row: Pick<QueueRow, 'lastRuns'>,
): { day: string; status: string; tone: string; detail: string | null }[] =>
  [...row.lastRuns]
    .sort((left, right) => Date.parse(right.at) - Date.parse(left.at))
    .slice(0, 14)
    .flatMap((run) => {
      const day = mountainDay(run.at);
      const { word, tone } = runWord(run);
      return day
        ? [
            {
              day,
              status: word,
              tone,
              // A failed run says why; an OK one says how many shows it found.
              detail:
                run.errorMessage ??
                (run.status === 'success' && run.eventsFound !== null
                  ? PANEL.venue.runShows(run.eventsFound)
                  : null),
            },
          ]
        : [];
    });

/** The suggested answer first, the others in the API's order. */
export const leadFirst = (row: Pick<QueueRow, 'answers'>) =>
  [...row.answers].sort(
    (left, right) => Number(right.suggested) - Number(left.suggested),
  );
