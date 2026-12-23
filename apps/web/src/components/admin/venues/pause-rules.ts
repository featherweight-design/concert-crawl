import type {
  CrawlPauseReason,
  CrawlPauseRequest,
  CrawlPauseResume,
  Venue,
  VenueWithEventCount,
} from '@concert-crawl/types';
import { ADMIN_COPY } from '@/components/admin/definitions/copy';
import { deriveVenueStatusChips, isAutoPause } from '@/lib/admin/venue-status';
import { DENVER_TIME_ZONE, formatISODate } from '@/lib/time';

/**
 * The Pause panel's RESUME chips (`A3/03/pause-panel-d`). "In 2 weeks" is 14
 * days from today; "Pick a date" opens the month calendar in place.
 */
export type ResumeChoice = 'manual' | 'twoWeeks' | 'date';
export const RESUME_CHOICES: readonly ResumeChoice[] = [
  'manual',
  'twoWeeks',
  'date',
];
export const TWO_WEEKS = 14;
/** The API's limit on a resume date (`MAX_RESUME_DAYS`). */
export const MAX_RESUME_DAYS = 366;

/** The drawn WHY radios (`A3/03/pause-panel-d`), in their order. */
export const PAUSE_REASONS: readonly CrawlPauseReason[] = [
  'waiting_on_permission',
  'off_season',
  'site_broken_or_moved',
  'other',
];

/** `YYYY-MM-DD` plus whole days, on the calendar (no time zone involved). */
export const addDays = (date: string, days: number): string => {
  const at = new Date(`${date}T00:00:00Z`);
  at.setUTCDate(at.getUTCDate() + days);
  return at.toISOString().slice(0, 10);
};

/** A resume date the API takes: after today, within a year. */
export const isPickable = (date: string, today: string): boolean =>
  date > today && date <= addDays(today, MAX_RESUME_DAYS);

/** The date the venue resumes on, for the result line; null for "When I say". */
export const resumeDate = (
  choice: ResumeChoice,
  picked: string | null,
  today: string,
): string | null => {
  if (choice === 'twoWeeks') return addDays(today, TWO_WEEKS);
  if (choice === 'date') return picked;
  return null;
};

/**
 * The full pause body, or null while the form can't be sent: Other needs a
 * note, and Pick a date needs a date.
 */
export const buildPauseBody = (
  reason: CrawlPauseReason,
  note: string,
  choice: ResumeChoice,
  picked: string | null,
): CrawlPauseRequest | null => {
  let resume: CrawlPauseResume;
  if (choice === 'manual') resume = { mode: 'manual' };
  else if (choice === 'twoWeeks') resume = { mode: 'in_days', days: TWO_WEEKS };
  else if (picked === null) return null;
  else resume = { mode: 'on', date: picked };

  const trimmed = note.trim();
  if (reason === 'other') {
    return trimmed === '' ? null : { reason, note: trimmed, resume };
  }
  return { reason, resume };
};

/** One month of the calendar: null pads the days before the 1st (S first). */
export const monthGrid = (month: string): Array<string | null> => {
  const first = new Date(`${month}-01T00:00:00Z`);
  const lead: null[] = Array.from({ length: first.getUTCDay() }, () => null);
  const days: string[] = [];
  for (let day = first; day.getUTCMonth() === first.getUTCMonth();) {
    days.push(day.toISOString().slice(0, 10));
    day = new Date(day.getTime() + 86_400_000);
  }
  return [...lead, ...days];
};

/** `YYYY-MM` moved by whole months. */
export const shiftMonth = (month: string, by: number): string => {
  const at = new Date(`${month}-01T00:00:00Z`);
  at.setUTCMonth(at.getUTCMonth() + by);
  return at.toISOString().slice(0, 7);
};

const PAUSE_LINE = ADMIN_COPY.venueDetailsClient.dangerZone.crawlPause;

export type PausedVenue = Pick<
  Venue,
  | 'crawlPausedAt'
  | 'crawlPauseReason'
  | 'crawlPauseNote'
  | 'consecutiveFailures'
> & { crawlPausedByName?: string | null };

/** "Oct 28", in Mountain Time, as the paused and hidden lines date it. */
export const shortDate = (iso: string): string =>
  formatISODate(iso, DENVER_TIME_ZONE, { month: 'short', day: 'numeric' });

/**
 * A pause or hide reason as its line says it: a listed reason's words, or an
 * Other note, which loses its own full stop. Null with no reason (or a blank
 * note).
 */
export const reasonText = (
  reason: string | null | undefined,
  note: string | null | undefined,
  labels: Readonly<Partial<Record<string, string>>>,
): string | null => {
  if (reason === null || reason === undefined) return null;
  if (reason === 'other') return note?.trim().replace(/\.+$/, '') || null;
  return labels[reason] ?? null;
};

/**
 * The paused state line, as the ⋯ menu draws it (`A3/03/venue-menu-states`):
 * "Paused by Hugh, Oct 28: waiting on permission." Null when not paused.
 *
 * An auto-pause is told by its missing reason, not its missing name: every
 * admin pause path requires a reason (`pauseBodySchema`), and the crawler's
 * auto-pause writes none (crawler-core `crawl.ts`), while a name goes missing
 * for other reasons (an admin keeping an auto-pause keeps the crawler as the
 * pauser). It reads "Auto-paused after 3 failures. Try a re-crawl first."
 * only when `offersTrial` (the ⋯ menu offers Try a re-crawl, `canTryRecrawl`);
 * otherwise it stops at the failures, so it never points at a missing row.
 * A reasonless pause under 3 failures is a hand pause from before reasons
 * existed.
 */
export const pausedStateLine = (
  venue: PausedVenue,
  offersTrial = false,
): string | null => {
  if (venue.crawlPausedAt === null) return null;
  // The chip's own rule, so the line and the crawling chip agree.
  if (isAutoPause(venue)) {
    return offersTrial
      ? PAUSE_LINE.autoPausedTryRecrawl
      : PAUSE_LINE.autoPaused;
  }
  const date = shortDate(venue.crawlPausedAt);
  const name = venue.crawlPausedByName ?? null;
  const why = pauseReasonText(venue);
  if (name !== null) return PAUSE_LINE.pausedBy(name, date, why);
  return why === null
    ? PAUSE_LINE.pausedSince(date)
    : PAUSE_LINE.pausedSinceBecause(date, why);
};

/**
 * The pause's reason as its paused line says it ("off-season" in "Paused by
 * @hugh, Oct 28: off-season."), so a line that repeats it reads the same.
 * Null with no reason: an auto-pause, or a pause from before reasons.
 */
export const pauseReasonText = (venue: PausedVenue): string | null =>
  reasonText(venue.crawlPauseReason, venue.crawlPauseNote, PAUSE_LINE.reasons);

/**
 * The form a body was sent from, to reopen the panel on a refused one. With
 * no body, the phone board's defaults (`01/pause-crawling`): Waiting on
 * permission, When I say.
 */
export const formFromBody = (
  body: CrawlPauseRequest | null,
): {
  reason: CrawlPauseReason;
  note: string;
  choice: ResumeChoice;
  picked: string | null;
} => {
  const resume = body?.resume;
  return {
    reason: body?.reason ?? 'waiting_on_permission',
    note: body?.note ?? '',
    choice:
      resume?.mode === 'on'
        ? 'date'
        : resume?.mode === 'in_days'
          ? 'twoWeeks'
          : 'manual',
    picked: resume?.mode === 'on' ? resume.date : null,
  };
};

/** What a pause attempt came back with (see `pauseCrawling`). */
export type PauseOutcome = { ok: true } | { ok: false; error: string | null };

/**
 * Re-crawl is for a live venue we're crawling. Paused and auto-paused venues
 * wait on Resume (orchestrator ruling, bulk too). The API refuses hidden and
 * unverified venues (400), paused ones (409) and robots-disallowed ones (409
 * `robots_disallowed`), so those would only come back as failures. Blocked
 * venues the API would take, but we leave them out on purpose: a blocked
 * site's 403 or 429 would come straight back (crawl rules).
 */
export type RecrawlFacts = Pick<
  VenueWithEventCount,
  | 'active'
  | 'verified'
  | 'crawlPausedAt'
  | 'blockedAt'
  | 'consecutiveFailures'
  | 'robotsTxtAllowed'
>;

export const canRecrawl = (venue: RecrawlFacts): boolean => {
  const { onSite, crawling } = deriveVenueStatusChips(venue);
  return onSite === 'live' && crawling === 'crawling' && venue.verified;
};

/**
 * Bulk Pause is for venues we're crawling. Pausing one already paused keeps
 * its timestamp but overwrites its reason, note and resume date, which would
 * relabel an auto-pause and could schedule a resume nobody reviewed; blocked
 * and robots-disallowed venues aren't crawled either.
 */
export const canPause = (venue: RecrawlFacts): boolean =>
  deriveVenueStatusChips(venue).crawling === 'crawling';

/**
 * Whether the nightly crawl would pick a hidden venue up once it's shown,
 * leaving its pause aside: the crawler's own gates (`apps/crawler` run.ts:
 * verified, not blocked, not taken down) plus robots.txt, which skips a
 * disallowed venue. A hidden venue's menu only promises a crawl when this
 * holds (`A6/22/hidden-venue-menu`).
 */
export const crawlsOnceShown = (
  venue: Pick<
    Venue,
    | 'verified'
    | 'blockedAt'
    | 'robotsTxtAllowed'
    | 'removedAt'
    | 'consecutiveFailures'
  >,
): boolean => {
  const { crawling } = deriveVenueStatusChips({
    ...venue,
    active: true,
    crawlPausedAt: null,
  });
  return crawling === 'crawling' && venue.verified && venue.removedAt === null;
};

/**
 * Why some picked venues are left out of Re-crawl: `paused` when every one of
 * them is paused or auto-paused (the drawn "Resume crawling to re-crawl"),
 * `other` for any other mix, null when none are.
 */
export const recrawlExclusion = (
  picked: readonly RecrawlFacts[],
): 'paused' | 'other' | null => {
  const left = picked.filter((venue) => !canRecrawl(venue));
  if (left.length === 0) return null;
  const allPaused = left.every((venue) => {
    const { onSite, crawling } = deriveVenueStatusChips(venue);
    return (
      onSite === 'live' &&
      venue.verified &&
      (crawling === 'paused' || crawling === 'auto_paused')
    );
  });
  return allPaused ? 'paused' : 'other';
};

export interface FanOutResult {
  /** Ids whose action did not land, in the order they were sent. */
  failed: string[];
  /** The first refusal of the body itself (a 422 date error). */
  inlineError: string | null;
  /** Ids that failed with such a refusal, a subset of `failed`. */
  inlineFailed: string[];
}

/** At most this many bulk calls are out at once. */
export const FAN_OUT_LIMIT = 3;

/**
 * Bulk actions have no endpoint of their own, so each id is sent alone (rule
 * 10 then reports the ones that failed). A thrown call and a refused one both
 * count as failed. Calls run at most `FAN_OUT_LIMIT` at a time: each
 * re-crawl dispatches the crawler workflow, so N picks must not mean N
 * dispatches at once. The real fix is one batched wake on the API (a backend
 * item, reported); this only bounds the burst.
 */
export const fanOut = async (
  ids: readonly string[],
  send: (id: string) => Promise<PauseOutcome>,
  limit: number = FAN_OUT_LIMIT,
): Promise<FanOutResult> => {
  const settled: PromiseSettledResult<PauseOutcome>[] = new Array(ids.length);
  let next = 0;
  const worker = async () => {
    while (next < ids.length) {
      const index = next++;
      const id = ids[index];
      if (id === undefined) continue;
      settled[index] = await Promise.resolve()
        .then(() => send(id))
        .then(
          (value): PromiseFulfilledResult<PauseOutcome> => ({
            status: 'fulfilled',
            value,
          }),
          (reason: unknown): PromiseRejectedResult => {
            console.error('bulk venue action: call failed', { id, reason });
            return { status: 'rejected', reason };
          },
        );
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(limit, ids.length) }, () => worker()),
  );
  const failed: string[] = [];
  const inlineFailed: string[] = [];
  let inlineError: string | null = null;
  settled.forEach((result, index) => {
    const id = ids[index];
    if (id === undefined) return;
    if (result.status === 'rejected') {
      failed.push(id);
    } else if (!result.value.ok) {
      failed.push(id);
      if (result.value.error !== null) {
        inlineFailed.push(id);
        inlineError ??= result.value.error;
      }
    }
  });
  return { failed, inlineError, inlineFailed };
};
