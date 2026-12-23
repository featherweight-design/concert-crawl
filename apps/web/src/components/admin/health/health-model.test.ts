import { describe, expect, it } from 'vitest';
import {
  artistsTile,
  costTile,
  crawlTileState,
  formatUsd,
  gridVenuesInNeedsYou,
  groupVenues,
  healthVenueCount,
  lastNightWindow,
  missedCrawlAt,
  monthSeries,
  monthToDate,
  mtTodayWindow,
  newFailuresInNeedsYou,
  summarizeCrawl,
  windowNight,
  type CostTileState,
  type GridCell,
  type GridVenue,
  type HealthStatusRow,
} from './health-model';
import { parseNeedsYouVenueIds } from './health-reads';

describe('Missed (the nightly never started)', () => {
  // Nov 12 2026, 10:00 MT: last night is Nov 12.
  const lastNight = lastNightWindow(new Date('2026-11-12T17:00:00Z'));
  const empty = {
    ok: 0,
    total: 0,
    failed: 0,
    finishedAt: null,
    shows: 0,
    added: 0,
  };

  it('names the window’s Mountain Time night', () => {
    expect(windowNight(lastNight)).toBe('2026-11-12');
    // Before the cron hour, last night is yesterday.
    expect(windowNight(lastNightWindow(new Date('2026-11-12T08:00:00Z')))).toBe(
      '2026-11-11',
    );
  });

  it('is the night’s real scheduled minute when last night didn’t start', () => {
    expect(
      missedCrawlAt({ night: '2026-11-12', didntStart: true }, lastNight),
    ).toBe('2026-11-12T09:07:00.000Z');
  });

  it.each([
    ['a night that ran', { night: '2026-11-12', didntStart: false }],
    ['an older miss', { night: '2026-11-11', didntStart: true }],
    ['no night', { night: null, didntStart: true }],
    ['a failed read', null],
  ])('is null for %s', (_, batch) => {
    expect(missedCrawlAt(batch, lastNight)).toBeNull();
  });

  it('outranks every other crawl state', () => {
    const at = '2026-11-12T09:07:00.000Z';
    expect(crawlTileState(empty, at)).toBe('missed');
    expect(crawlTileState({ ...empty, total: 2, failed: 1 }, at)).toBe(
      'missed',
    );
    expect(crawlTileState(empty, null)).toBe('noRuns');
  });
});

describe('Needs you lines', () => {
  const cellOf = (id: string): GridCell => ({
    id,
    name: id[0]?.toUpperCase() + id.slice(1),
    failures: 1,
    autoPaused: false,
    blockStatus: null,
    blockedAt: null,
    pausedAt: null,
    pauseReason: null,
    pauseNote: null,
    resumeOn: null,
    robotsCheckedAt: null,
    hiddenReason: null,
    hiddenNote: null,
    hiddenAt: null,
    removedAt: null,
  });
  const groups = {
    failed: [cellOf('junkyard'), cellOf('ogden')],
    blocked: [cellOf('globe')],
    paused: [cellOf('levitt')],
    robots: [],
    quiet: [cellOf('summit')],
    ok: [cellOf('bluebird')],
    hidden: [],
  };

  it('counts only last night’s failures with an open Needs you item', () => {
    expect(
      newFailuresInNeedsYou(groups.failed, new Set(['junkyard', 'levitt'])),
    ).toBe(1);
    expect(newFailuresInNeedsYou(groups.failed, new Set())).toBe(0);
  });

  it('counts a blocked-only venue in the tile and the footer alike', () => {
    // Ogden failed with a 403: its item is venue-blocked, not venue-failing.
    const venueIds = parseNeedsYouVenueIds([
      { kind: 'venue-blocked', venueId: 'ogden' },
    ]);
    expect(venueIds).not.toBeNull();
    const ids = venueIds ?? new Set<string>();
    expect(newFailuresInNeedsYou(groups.failed, ids)).toBe(1);
    expect(gridVenuesInNeedsYou(groups, ids)).toEqual(['Ogden']);
  });

  it('names the Failed, Blocked and Paused venues in Needs you, worst first', () => {
    expect(
      gridVenuesInNeedsYou(
        groups,
        new Set(['levitt', 'ogden', 'summit', 'bluebird']),
      ),
    ).toEqual(['Ogden', 'Levitt']);
  });

  it('names a blocked venue in Needs you between Failed and Paused', () => {
    expect(
      gridVenuesInNeedsYou(groups, new Set(['levitt', 'globe', 'junkyard'])),
    ).toEqual(['Junkyard', 'Globe', 'Levitt']);
  });
});

const iso = (ms: number) => new Date(ms).toISOString();
const windowOf = (now: string) => {
  const { start, end } = lastNightWindow(new Date(now));
  return [iso(start), iso(end)];
};

describe('lastNightWindow', () => {
  it('is today in MT once the daily crawl has started', () => {
    expect(windowOf('2026-11-12T17:00:00Z')).toEqual([
      '2026-11-12T07:00:00.000Z',
      '2026-11-13T07:00:00.000Z',
    ]);
  });

  it('is yesterday before the crawl cron (1:30 AM MST)', () => {
    expect(windowOf('2026-11-12T08:30:00Z')).toEqual([
      '2026-11-11T07:00:00.000Z',
      '2026-11-12T07:00:00.000Z',
    ]);
  });

  it('is today from 2 AM MST, when the 09:07Z cron fires in winter', () => {
    expect(windowOf('2026-11-12T09:30:00Z')).toEqual([
      '2026-11-12T07:00:00.000Z',
      '2026-11-13T07:00:00.000Z',
    ]);
  });

  it('is still yesterday at 2:30 AM MDT, before the cron fires in summer', () => {
    expect(windowOf('2026-07-15T08:30:00Z')).toEqual([
      '2026-07-14T06:00:00.000Z',
      '2026-07-15T06:00:00.000Z',
    ]);
  });

  it('spans 25 hours on the night the clocks fall back', () => {
    expect(windowOf('2026-11-01T15:00:00Z')).toEqual([
      '2026-11-01T06:00:00.000Z',
      '2026-11-02T07:00:00.000Z',
    ]);
  });

  it('spans 23 hours on the night the clocks spring forward', () => {
    expect(windowOf('2026-03-08T16:00:00Z')).toEqual([
      '2026-03-08T07:00:00.000Z',
      '2026-03-09T06:00:00.000Z',
    ]);
  });
});

// The Activity log's day: MT midnight to the next, with no cron hour.
describe('mtTodayWindow', () => {
  const todayOf = (now: string) => {
    const { start, end } = mtTodayWindow(new Date(now));
    return [iso(start), iso(end), (end - start) / 3_600_000];
  };

  it('spans 23 hours on the day the clocks spring forward', () => {
    expect(todayOf('2026-03-08T18:00:00Z')).toEqual([
      '2026-03-08T07:00:00.000Z',
      '2026-03-09T06:00:00.000Z',
      23,
    ]);
  });

  it('spans 25 hours on the day the clocks fall back', () => {
    expect(todayOf('2026-11-01T18:00:00Z')).toEqual([
      '2026-11-01T06:00:00.000Z',
      '2026-11-02T07:00:00.000Z',
      25,
    ]);
  });

  it('rolls over the end of the month', () => {
    expect(todayOf('2026-01-31T20:00:00Z')).toEqual([
      '2026-01-31T07:00:00.000Z',
      '2026-02-01T07:00:00.000Z',
      24,
    ]);
  });

  // Denver trails UTC, so the UTC date turns over before the MT one does:
  // 11:30 PM MST on the 13th is already the 14th in UTC.
  it('is still the MT day before midnight, though UTC has moved on', () => {
    expect(todayOf('2026-11-14T06:30:00Z')).toEqual([
      '2026-11-13T07:00:00.000Z',
      '2026-11-14T07:00:00.000Z',
      24,
    ]);
  });

  it('is the new MT day just after its midnight', () => {
    expect(todayOf('2026-11-14T07:01:00Z')).toEqual([
      '2026-11-14T07:00:00.000Z',
      '2026-11-15T07:00:00.000Z',
      24,
    ]);
  });
});

const lastNight = lastNightWindow(new Date('2026-11-12T17:00:00Z'));
const run = (
  status: 'success' | 'failed' | 'skipped' | 'in_progress',
  createdAt = '2026-11-12T10:41:00Z',
  reason: NonNullable<HealthStatusRow['lastRun']>['reason'] = null,
) => ({
  status,
  reason,
  createdAt,
  eventsFound: 10,
  eventsInserted: 2,
  httpStatusCode: null,
});
const row = (
  id: string,
  lastRun: HealthStatusRow['lastRun'],
): HealthStatusRow => ({ id, name: id, lastRun });

describe('summarizeCrawl and crawlTileState', () => {
  it('counts only last night’s finished runs', () => {
    const summary = summarizeCrawl(
      [
        row('a', run('success')),
        row('b', run('skipped', '2026-11-12T10:20:00Z')),
        row('c', run('failed')),
        row('d', run('success', '2026-11-10T10:00:00Z')),
        row('e', run('in_progress')),
        row('f', null),
      ],
      lastNight,
      [],
    );
    expect(summary).toEqual({
      ok: 2,
      total: 3,
      failed: 1,
      finishedAt: '2026-11-12T10:41:00Z',
      shows: 30,
      added: 6,
    });
    expect(crawlTileState(summary)).toBe('failed');
  });

  it('never counts a run that stopped at robots.txt as OK', () => {
    const summary = summarizeCrawl(
      [
        row('a', run('success')),
        row('b', run('skipped', undefined, 'robots_unreachable')),
        row('c', run('skipped', undefined, 'robots_crawl_delay')),
      ],
      lastNight,
      [],
    );
    expect(summary).toMatchObject({ ok: 1, total: 3, failed: 0 });
  });

  it('leaves a hidden venue out of the total and the failures (G6)', () => {
    const hidden: GridVenue = {
      id: 'h',
      active: false,
      crawlPausedAt: null,
      blockedAt: null,
      consecutiveFailures: 0,
      robotsTxtAllowed: true,
      robotsTxtCheckedAt: null,
      wentLiveAt: '2026-06-01T00:00:00Z',
      crawlPauseReason: null,
      crawlPauseNote: null,
      crawlResumeOn: null,
    };
    const summary = summarizeCrawl(
      [row('h', run('failed')), row('a', run('success'))],
      lastNight,
      [hidden],
    );
    expect(summary).toMatchObject({ total: 1, ok: 1, failed: 0 });
  });

  it('is On time with no failures, and noRuns with no runs', () => {
    const ok = summarizeCrawl([row('a', run('success'))], lastNight, []);
    expect(crawlTileState(ok)).toBe('onTime');
    expect(crawlTileState(summarizeCrawl([], lastNight, []))).toBe('noRuns');
  });
});

describe('costTile', () => {
  const month = monthToDate(new Date('2026-11-12T17:00:00Z'));

  it('knows the MT month', () => {
    expect(month).toEqual({
      year: 2026,
      month: 11,
      dayOfMonth: 12,
      daysInMonth: 30,
    });
  });

  it('paces the month to date across the whole month', () => {
    expect(costTile(4, 15, month).paceUsd).toBe(10);
  });

  const cases: Array<[number, number | null, CostTileState]> = [
    [4, 15, 'under'],
    [12, 15, 'willGoOver'],
    [16, 15, 'over'],
    [4, null, 'noBudget'],
  ];
  it.each(cases)('$%s against %s is %s', (mtd, budget, state) => {
    expect(costTile(mtd, budget, month).state).toBe(state);
  });

  it('fills the month, leaving days to come empty', () => {
    const series = monthSeries([{ date: '2026-11-03', costUsd: 0.4 }], month);
    expect(series).toHaveLength(30);
    expect(series[2]).toEqual({ date: '2026-11-03', costUsd: 0.4 });
    expect(series[0]?.costUsd).toBe(0);
    expect(series[12]?.costUsd).toBeNull();
  });
});

describe('artistsTile', () => {
  const base = {
    matched: 1800,
    auto_matched: 42,
    unmatched: 5,
    ambiguous: 4,
    to_check_later: 14,
    to_check_none: 0,
    no_match: 177,
  };

  it('reads matched, no match and the soon count from the counts', () => {
    expect(artistsTile({ ...base, to_check: 23, to_check_soon: 9 })).toEqual({
      matched: 1842,
      noMatch: 177,
      soon: 9,
    });
  });

  it('drops the soon count when nothing unsure has a show soon', () => {
    expect(
      artistsTile({ ...base, to_check: 23, to_check_soon: 0 }).soon,
    ).toBeNull();
  });
});

describe('groupVenues', () => {
  const venue = (id: string, patch: Partial<GridVenue> = {}): GridVenue => ({
    id,
    active: true,
    crawlPausedAt: null,
    blockedAt: null,
    consecutiveFailures: 0,
    robotsTxtAllowed: true,
    robotsTxtCheckedAt: null,
    wentLiveAt: '2026-06-01T00:00:00Z',
    crawlPauseReason: null,
    crawlPauseNote: null,
    crawlResumeOn: null,
    ...patch,
  });

  it('puts a run that stopped at robots.txt under robots, not OK', () => {
    const groups = groupVenues(
      [
        row('Marquis', run('skipped', undefined, 'robots_unreachable')),
        row('Summit', run('skipped', undefined, 'robots_crawl_delay')),
      ],
      [venue('Marquis'), venue('Summit')],
      lastNight,
    );
    expect(groups.ok).toEqual([]);
    expect(groups.robots.map((each) => [each.name, each.robotsUnread])).toEqual(
      [
        ['Marquis', true],
        ['Summit', false],
      ],
    );
  });

  it('groups worst first, by name, and leaves out what has no group', () => {
    const groups = groupVenues(
      [
        row('Zed', run('success')),
        row('Junkyard', run('failed')),
        row('Levitt', run('skipped', undefined, null)),
        row('Ball Arena', run('skipped', undefined, 'page_unchanged')),
        row('Alpha', run('success')),
        row('Hidden', run('success')),
        row('Draft', run('success')),
        row('Blocked', run('failed')),
        row('Globe Hall', run('skipped', undefined, null)),
        row('Robots', run('success')),
        row('Never', null),
        row('Stale', run('success', '2026-11-01T10:00:00Z')),
      ],
      [
        venue('Zed'),
        venue('Junkyard', {
          crawlPausedAt: '2026-11-12T10:41:00Z',
          consecutiveFailures: 3,
        }),
        venue('Levitt', { crawlPausedAt: '2026-11-01T00:00:00Z' }),
        venue('Ball Arena'),
        venue('Alpha'),
        venue('Hidden', { active: false }),
        venue('Draft', { active: false, wentLiveAt: null }),
        venue('Blocked', { blockedAt: '2026-11-12T10:00:00Z' }),
        venue('Globe Hall', { blockedAt: '2026-11-10T10:00:00Z' }),
        venue('Robots', { robotsTxtAllowed: false }),
        venue('Never'),
        venue('Stale'),
      ],
      lastNight,
    );
    const names = (key: keyof typeof groups) =>
      groups[key].map((cell) => cell.name);
    // A failed run outranks a block, so the Failed group agrees with the Crawl
    // tile's count; a block with no failed run last night is Blocked.
    expect(names('failed')).toEqual(['Blocked', 'Junkyard']);
    expect(names('blocked')).toEqual(['Globe Hall']);
    expect(names('robots')).toEqual(['Robots']);
    expect(names('hidden')).toEqual(['Hidden']);
    expect(groups.failed[0]).toMatchObject({ failures: 1 });
    expect(groups.failed[1]).toMatchObject({ failures: 3, autoPaused: true });
    expect(names('paused')).toEqual(['Levitt']);
    expect(names('quiet')).toEqual(['Ball Arena']);
    expect(names('ok')).toEqual(['Alpha', 'Zed']);
  });

  it('carries a paused venue’s stored reason, note and resume date', () => {
    const groups = groupVenues(
      [row('Levitt', null), row('Fiddler', null)],
      [
        venue('Levitt', {
          crawlPausedAt: '2026-11-18T10:00:00Z',
          crawlPauseReason: 'waiting_on_permission',
        }),
        venue('Fiddler', {
          crawlPausedAt: '2026-11-01T10:00:00Z',
          crawlPauseReason: 'other',
          crawlPauseNote: 'Off-season',
          crawlResumeOn: '2027-04-01',
        }),
      ],
      lastNight,
    );
    expect(groups.paused).toMatchObject([
      { name: 'Fiddler', pauseReason: 'other', resumeOn: '2027-04-01' },
      { name: 'Levitt', pauseReason: 'waiting_on_permission' },
    ]);
  });

  it('keeps the block run’s code, for a 403 or 429 only, whatever last night ran', () => {
    const blocked = (code: number | null | undefined) =>
      groupVenues(
        // Skipped last night, so its newest run carries no code of its own.
        [
          {
            ...row('Globe', { ...run('skipped'), httpStatusCode: null }),
            ...(code === undefined ? {} : { blockStatusCode: code }),
          },
        ],
        [venue('Globe', { blockedAt: '2026-11-10T10:00:00Z' })],
        lastNight,
      ).blocked[0]?.blockStatus;
    expect(blocked(403)).toBe(403);
    expect(blocked(429)).toBe(429);
    expect(blocked(500)).toBeNull();
    expect(blocked(null)).toBeNull();
    expect(blocked(undefined)).toBeNull();
  });

  it('carries a hidden venue’s reason and dates for its line', () => {
    const groups = groupVenues(
      [row('Herman', null)],
      [
        venue('Herman', {
          active: false,
          hiddenReason: 'venue_closed',
          hiddenAt: '2026-11-02T18:00:00Z',
          removedAt: null,
        }),
      ],
      lastNight,
    );
    expect(groups.hidden).toMatchObject([
      { hiddenReason: 'venue_closed', hiddenAt: '2026-11-02T18:00:00Z' },
    ]);
  });
});

describe('formatUsd', () => {
  it('draws board money to the cent', () => {
    expect(formatUsd(15)).toBe('$15');
    expect(formatUsd(4.123)).toBe('$4.12');
    expect(formatUsd(0.37)).toBe('$0.37');
  });

  it('never hides real spend under a cent as $0.00 (#874)', () => {
    expect(formatUsd(0.0042)).toBe('$0.0042');
  });
});

describe('healthVenueCount', () => {
  const venue = (id: string, patch: Partial<GridVenue> = {}): GridVenue => ({
    id,
    active: true,
    crawlPausedAt: null,
    blockedAt: null,
    consecutiveFailures: 0,
    robotsTxtAllowed: true,
    robotsTxtCheckedAt: null,
    wentLiveAt: '2026-06-01T00:00:00Z',
    crawlPauseReason: null,
    crawlPauseNote: null,
    crawlResumeOn: null,
    ...patch,
  });
  const count = (rows: HealthStatusRow[], venues: GridVenue[]) =>
    healthVenueCount(groupVenues(rows, venues, lastNight));

  it('is zero when every venue is fine', () => {
    expect(count([row('Zed', run('success'))], [venue('Zed')])).toBe(0);
  });

  it('counts Failed, Blocked and crawler-paused venues', () => {
    expect(
      count(
        [
          row('Failed', run('failed')),
          row('Blocked', null),
          row('Auto', null),
          row('Fine', run('success')),
        ],
        [
          venue('Failed'),
          venue('Blocked', { blockedAt: '2026-11-10T10:00:00Z' }),
          venue('Auto', {
            crawlPausedAt: '2026-11-12T10:41:00Z',
            consecutiveFailures: 3,
          }),
          venue('Fine'),
        ],
      ),
    ).toBe(3);
  });

  it('leaves out hand pauses, hidden and draft venues, Robots.txt says no and Quiet', () => {
    expect(
      count(
        [
          row('Hand', null),
          row('Hidden', run('failed')),
          row('Draft', run('failed')),
          row('Robots', run('success')),
          row('Quiet', run('skipped', undefined, 'page_unchanged')),
        ],
        [
          venue('Hand', {
            crawlPausedAt: '2026-11-01T00:00:00Z',
            crawlPauseReason: 'waiting_on_permission',
          }),
          venue('Hidden', { active: false }),
          venue('Draft', { active: false, wentLiveAt: null }),
          venue('Robots', { robotsTxtAllowed: false }),
          venue('Quiet'),
        ],
      ),
    ).toBe(0);
  });
});
