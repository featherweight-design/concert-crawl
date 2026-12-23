import { describe, expect, it } from 'vitest';
import type { VenueLatestRun } from '@concert-crawl/types';
import {
  crawlingLabel,
  foldOk,
  isOk,
  latestRunLine,
  matchesFilter,
  needsByVenue,
  parseNeedsYou,
  parseRunDates,
  sortWorstFirst,
  streakDates,
  worstRank,
  type VenueListRow,
} from './venue-list-rules';

const venue = (name: string, over: Partial<VenueListRow> = {}): VenueListRow =>
  ({
    id: name,
    name,
    slug: name.toLowerCase(),
    active: true,
    crawlPausedAt: null,
    crawlPauseReason: null,
    crawlPauseNote: null,
    blockedAt: null,
    consecutiveFailures: 0,
    robotsTxtAllowed: true,
    removedAt: null,
    neighborhood: null,
    eventCount: 0,
    lastRunStatus: 'success',
    latestRun: null,
    ...over,
  }) as VenueListRow; // fixture: the rules read only these fields

const PAUSED = '2026-11-10T00:00:00Z';

// 2:00 PM in Denver on Nov 12; the runs below are at 3:04 AM that morning.
const NOW = new Date('2026-11-12T21:00:00Z');
const run = (over: Partial<VenueLatestRun> = {}): VenueLatestRun => ({
  id: 'run-1',
  status: 'success',
  reason: null,
  at: '2026-11-12T10:04:00Z',
  eventsFound: 40,
  eventsInserted: 0,
  errorMessage: null,
  ...over,
});
const lineFor = (latestRun: VenueLatestRun, over: Partial<VenueListRow> = {}) =>
  latestRunLine(venue('V', { latestRun, ...over }), NOW);

describe('venue list rules', () => {
  it('sorts worst first, then OK by name', () => {
    const sorted = sortWorstFirst([
      venue('Zed'),
      venue('Paused', { crawlPausedAt: PAUSED }),
      venue('Hidden', { active: false }),
      venue('Failing', { lastRunStatus: 'failed', consecutiveFailures: 1 }),
      venue('Auto', { crawlPausedAt: PAUSED, consecutiveFailures: 3 }),
      venue('Blocked', { blockedAt: PAUSED }),
      venue('Abe'),
    ]);
    expect(sorted.map((row) => row.name)).toEqual([
      'Blocked',
      'Auto',
      'Failing',
      'Paused',
      'Hidden',
      'Abe',
      'Zed',
    ]);
  });

  it('ranks the Needs you dot after failing and before paused (ruling 19)', () => {
    const sorted = sortWorstFirst([
      venue('Ok'),
      venue('Paused', { crawlPausedAt: PAUSED }),
      venue('Dot', { needsLook: true }),
      venue('Failing', { lastRunStatus: 'failed', consecutiveFailures: 1 }),
      venue('Paused dot', { crawlPausedAt: PAUSED, needsLook: true }),
    ]);
    expect(sorted.map((row) => row.name)).toEqual([
      'Failing',
      'Dot',
      'Paused dot',
      'Paused',
      'Ok',
    ]);
    // A dot is not OK, so it never folds away.
    expect(foldOk(sorted).shown.map((row) => row.name)).toContain('Dot');
  });

  it('ranks a hidden venue with a dot as the dot, not as hidden', () => {
    const sorted = sortWorstFirst([
      venue('Hidden', { active: false }),
      venue('Paused', { crawlPausedAt: PAUSED }),
      venue('Hidden dot', { active: false, needsLook: true }),
    ]);
    expect(sorted.map((row) => row.name)).toEqual([
      'Hidden dot',
      'Paused',
      'Hidden',
    ]);
  });

  it('accepts a Needs you reply only when each item has a venueId', () => {
    expect(
      parseNeedsYou([{ venueId: 'a', kind: 'bug' }, { venueId: null }]),
    ).toEqual([{ venueId: 'a' }, { venueId: null }]);
    expect(parseNeedsYou([])).toEqual([]);
    expect(parseNeedsYou({ data: [] })).toBeNull();
    expect(parseNeedsYou(null)).toBeNull();
    expect(parseNeedsYou([{ venueId: 42 }])).toBeNull();
    expect(parseNeedsYou([{ kind: 'bug' }])).toBeNull();
    expect(parseNeedsYou(['a'])).toBeNull();
  });

  it('counts every Needs you item with a venue, of any kind, per venue', () => {
    const counts = needsByVenue([
      { venueId: 'a' },
      { venueId: 'a' },
      { venueId: 'b' },
      { venueId: null },
    ]);
    expect([...counts.entries()]).toEqual([
      ['a', 2],
      ['b', 1],
    ]);
  });

  it('gives drafts their own filter and sorts them last, after OK', () => {
    const draft = venue('Draft', { active: false, wentLiveAt: null });
    const gone = venue('Gone', { active: false });
    expect(matchesFilter(draft, 'hidden')).toBe(false);
    expect(matchesFilter(gone, 'hidden')).toBe(true);
    expect(matchesFilter(draft, 'drafts')).toBe(true);
    expect(matchesFilter(gone, 'drafts')).toBe(false);
    expect(matchesFilter(venue('Live'), 'drafts')).toBe(false);
    expect(
      sortWorstFirst([draft, venue('Ok'), gone]).map((row) => row.name),
    ).toEqual(['Gone', 'Ok', 'Draft']);
    // A draft waiting in Needs you still rises with the dot.
    expect(worstRank({ ...draft, needsLook: true })).toBe(3);
  });

  it('never folds a draft away with the OK venues', () => {
    const many = Array.from({ length: 21 }, (_, i) =>
      venue(`V${String(i).padStart(2, '0')}`),
    );
    const draft = venue('Draft', { active: false, wentLiveAt: null });
    const { shown, folded } = foldOk(sortWorstFirst([...many, draft]));
    expect(folded).toHaveLength(11);
    expect(folded.map((row) => row.name)).not.toContain('Draft');
    expect(shown.at(-1)?.name).toBe('Draft');
  });

  it('filters Needs a look to the venues with a dot', () => {
    expect(matchesFilter(venue('A', { needsLook: true }), 'needsLook')).toBe(
      true,
    );
    expect(matchesFilter(venue('B', { needsLook: false }), 'needsLook')).toBe(
      false,
    );
    expect(matchesFilter(venue('C'), 'needsLook')).toBe(false);
  });

  it('folds OK venues past ten rows, never a single one', () => {
    const many = Array.from({ length: 21 }, (_, i) =>
      venue(`V${String(i).padStart(2, '0')}`),
    );
    expect(foldOk(many).folded).toHaveLength(11);
    expect(foldOk(many.slice(0, 11)).folded).toHaveLength(0);
  });

  it('names the pause reason, and the note for Other', () => {
    expect(
      crawlingLabel(
        venue('A', {
          crawlPausedAt: PAUSED,
          crawlPauseReason: 'waiting_on_permission',
        }),
      ),
    ).toBe('Paused: awaiting reply');
    expect(
      crawlingLabel(
        venue('B', {
          crawlPausedAt: PAUSED,
          crawlPauseReason: 'other',
          crawlPauseNote: 'Ticketmaster migration',
        }),
      ),
    ).toBe('Paused: Ticketmaster migration');
    expect(crawlingLabel(venue('C', { crawlPausedAt: PAUSED }))).toBe(
      undefined,
    );
  });

  it('names a hidden venue’s pause too (A6/22/hidden-venue-menu)', () => {
    expect(
      crawlingLabel(
        venue('H', {
          active: false,
          crawlPausedAt: PAUSED,
          crawlPauseReason: 'other',
          crawlPauseNote: 'off-season',
        }),
      ),
    ).toBe('Paused: off-season');
    expect(crawlingLabel(venue('I', { active: false }))).toBe(undefined);
    // Blocked wins over the pause, as the chip says it.
    expect(
      crawlingLabel(
        venue('J', {
          active: false,
          crawlPausedAt: PAUSED,
          blockedAt: PAUSED,
        }),
      ),
    ).toBe(undefined);
  });

  it('filters paused, hidden and disallowed apart', () => {
    const hiddenPaused = venue('H', { active: false, crawlPausedAt: PAUSED });
    expect(matchesFilter(hiddenPaused, 'paused')).toBe(false);
    expect(matchesFilter(hiddenPaused, 'hidden')).toBe(true);
    expect(
      matchesFilter(venue('R', { robotsTxtAllowed: false }), 'disallowed'),
    ).toBe(true);
  });

  it('reads a low run as Low, and never as OK in the order', () => {
    const latestRun = run({ low: true, usual: 104 });
    expect(lineFor(latestRun)).toBe('Low · 3:04 AM');
    const low = venue('Zed', { latestRun });
    expect(isOk(low)).toBe(false);
    expect(sortWorstFirst([venue('Abe'), low])[0]?.name).toBe('Zed');
  });

  it('reads an OK run with its time and new shows', () => {
    expect(lineFor(run({ eventsInserted: 2 }))).toBe('OK · 3:04 AM · 2 new');
    expect(lineFor(run())).toBe('OK · 3:04 AM');
    expect(lineFor(run({ at: '2026-11-10T10:04:00Z' }))).toBe('OK · Nov 10');
  });

  it('reads a failure with its reason, or the error line', () => {
    expect(
      lineFor(run({ status: 'failed', reason: 'calendar_not_found' })),
    ).toBe('Failed: calendar block not found');
    expect(
      lineFor(
        run({ status: 'failed', reason: 'error', errorMessage: 'boom\nstack' }),
      ),
    ).toBe('Failed: boom');
    expect(lineFor(run({ status: 'failed', reason: null }))).toBe('Failed');
  });

  it('reads skips by their outcome', () => {
    expect(lineFor(run({ status: 'skipped', reason: 'page_unchanged' }))).toBe(
      'Unchanged · 3:04 AM',
    );
    expect(
      lineFor(run({ status: 'skipped', reason: 'robots_disallowed' })),
    ).toBe('robots.txt: disallowed');
  });

  it('reads a hand-paused venue as its pause, and auto-paused as its run', () => {
    expect(
      lineFor(run({ status: 'skipped', reason: 'crawl_paused' }), {
        crawlPausedAt: '2026-10-28T18:00:00Z',
      }),
    ).toBe('Paused · Oct 28');
    expect(
      lineFor(run({ status: 'failed', reason: 'calendar_not_found' }), {
        crawlPausedAt: PAUSED,
        consecutiveFailures: 3,
      }),
    ).toBe('Failed: calendar block not found');
    expect(
      lineFor(run({ status: 'skipped', reason: 'crawl_paused' }), {
        crawlPausedAt: '2026-10-28T18:00:00Z',
        consecutiveFailures: 3,
      }),
    ).toBe('Paused · Oct 28');
  });

  it('names who paused it when someone did', () => {
    expect(
      lineFor(run({ status: 'skipped', reason: 'crawl_paused' }), {
        crawlPausedAt: '2026-10-28T18:00:00Z',
        crawlPausedByName: 'Hugh',
      }),
    ).toBe('Paused by Hugh · Oct 28');
  });

  it('reads a partial run as partial, whatever its reason', () => {
    expect(
      lineFor(
        run({
          status: 'partial',
          reason: 'no_events_found',
          eventsInserted: 1,
        }),
      ),
    ).toBe('Partial · 3:04 AM · 1 new');
  });

  it('says No runs yet for a venue that never crawled', () => {
    expect(latestRunLine(venue('A'), NOW)).toBe('No runs yet');
  });

  it('reads an off-season pause by the date it ends, when it has one', () => {
    const row = venue('Fiddler’s Green', {
      crawlPausedAt: PAUSED,
      crawlPauseReason: 'off_season',
      crawlResumeOn: '2027-04-01',
    });
    expect(latestRunLine(row, NOW)).toBe('Off-season until Apr 1');
    expect(crawlingLabel(row)).toBe('Paused: off-season');
    expect(latestRunLine({ ...row, crawlResumeOn: null }, NOW)).toContain(
      'Paused',
    );
  });

  it('reads Unchanged with the date of the last full run, in Mountain Time', () => {
    expect(
      lineFor(run({ status: 'skipped', reason: 'page_unchanged' }), {
        // 1:30 AM on Nov 10 in Denver, still Nov 10 there.
        lastFullRunAt: '2026-11-10T08:30:00Z',
      }),
    ).toBe('Unchanged since Nov 10');
    expect(
      lineFor(run({ status: 'skipped', reason: 'page_unchanged' }), {
        lastFullRunAt: null,
      }),
    ).toBe('Unchanged · 3:04 AM');
  });
});

describe('the failure streak', () => {
  // 3 AM nightly runs in Denver.
  const NIGHTS = [
    '2026-11-11T10:02:00Z',
    '2026-11-10T10:01:00Z',
    '2026-11-09T10:02:00Z',
  ];
  const autoPaused = (over: Partial<VenueListRow> = {}) =>
    latestRunLine(
      venue('Junkyard', {
        crawlPausedAt: PAUSED,
        consecutiveFailures: 3,
        failureStreak: NIGHTS,
        latestRun: run({ status: 'skipped', reason: 'crawl_paused' }),
        ...over,
      }),
      NOW,
    );

  it('reads an auto-paused row as its failures by date, oldest first', () => {
    expect(autoPaused()).toBe('Failed Nov 9, 10, 11');
    expect(
      autoPaused({
        latestRun: run({ status: 'failed', reason: 'calendar_not_found' }),
      }),
    ).toBe('Failed Nov 9, 10, 11');
  });

  it('says how many when failures share a day', () => {
    // Three retries on Nov 12: one date, three failures.
    expect(
      autoPaused({
        failureStreak: [
          '2026-11-12T10:02:00Z',
          '2026-11-12T14:00:00Z',
          '2026-11-12T20:00:00Z',
        ],
      }),
    ).toBe('Failed 3 times on Nov 12');
    // Some days repeat, some do not: the count covers every failure.
    expect(
      autoPaused({
        consecutiveFailures: 4,
        failureStreak: [...NIGHTS, '2026-11-11T20:00:00Z'],
      }),
    ).toBe('Failed 4 times on Nov 9, 10, 11');
  });

  it('groups the failures by Mountain Time day, not UTC day', () => {
    // 5:00, 6:00 and 6:30 AM UTC on Nov 13 are 10:00, 11:00 and 11:30 PM on
    // Nov 12 in Denver: one Mountain Time day, so three failures on Nov 12.
    expect(
      autoPaused({
        failureStreak: [
          '2026-11-13T05:00:00Z',
          '2026-11-13T06:00:00Z',
          '2026-11-13T06:30:00Z',
        ],
      }),
    ).toBe('Failed 3 times on Nov 12');
    // 5 AM and 10 AM UTC on Nov 13 are Nov 12 and Nov 13 in Denver: two days,
    // so the dates are fewer than the failures and the count is said.
    expect(
      autoPaused({
        failureStreak: [
          '2026-11-13T05:00:00Z',
          '2026-11-13T10:00:00Z',
          '2026-11-13T11:00:00Z',
        ],
      }),
    ).toBe('Failed 3 times on Nov 12, 13');
  });

  it('says the month once per month, and a day once', () => {
    expect(
      streakDates([
        '2026-11-02T10:00:00Z',
        '2026-11-01T10:00:00Z',
        '2026-10-31T10:00:00Z',
        '2026-11-02T20:00:00Z',
      ]),
    ).toBe('Oct 31, Nov 1, 2');
  });

  it('reads the date in Mountain Time, not UTC', () => {
    // 1 AM UTC on Nov 10 is 6 PM on Nov 9 in Denver.
    expect(streakDates(['2026-11-10T01:00:00Z'])).toBe('Nov 9');
  });

  it('falls back when the dates don’t cover every failure', () => {
    expect(autoPaused({ failureStreak: NIGHTS.slice(0, 2) })).toBe(
      'Paused · Nov 9',
    );
    expect(autoPaused({ failureStreak: [] })).toBe('Paused · Nov 9');
  });

  it('is only an auto-paused row’s line', () => {
    expect(autoPaused({ crawlPauseReason: 'waiting_on_permission' })).toBe(
      'Paused · Nov 9',
    );
    expect(
      autoPaused({
        crawlPausedAt: null,
        latestRun: run({ status: 'failed', reason: 'timeout' }),
      }),
    ).toBe('Failed: timed out');
  });
});

describe('parseRunDates', () => {
  it('keeps well-formed run dates', () => {
    expect(
      parseRunDates({
        lastFullRunAt: '2026-11-10T10:01:00.000Z',
        failureStreak: ['2026-11-11T10:02:00.000Z'],
      }),
    ).toEqual({
      lastFullRunAt: '2026-11-10T10:01:00.000Z',
      failureStreak: ['2026-11-11T10:02:00.000Z'],
    });
  });

  it('reads missing or bad dates as absent', () => {
    const empty = { lastFullRunAt: null, failureStreak: [] };
    expect(parseRunDates({})).toEqual(empty);
    expect(
      parseRunDates({ lastFullRunAt: 'Nov 10', failureStreak: ['soon'] }),
    ).toEqual(empty);
    expect(parseRunDates(null)).toEqual(empty);
  });
});
