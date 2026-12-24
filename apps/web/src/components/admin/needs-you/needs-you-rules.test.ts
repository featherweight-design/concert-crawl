import { describe, expect, it } from 'vitest';
import type { CrawlRunReason } from '@concert-crawl/types';
import type { QueueRow } from './needs-you-api';
import {
  pageNameOf,
  panelTitleOf,
  metaOf,
  cardLabelOf,
  causeText,
  countAfterRemoval,
  defaultParams,
  eightAmMountain,
  evidenceText,
  impactOf,
  whenOfRow,
  lastRunsOf,
  latestRunWhen,
  leadFirst,
  metaTime,
  minutesSince,
  robotsText,
  mountainDay,
  mountainDayAhead,
  mountainStamp,
  nextCrawlWhen,
  pagePathOf,
  snoozeDayLabel,
  statusPhrase,
  todayStamp,
  whatOf,
  isUrgent,
  inFilter,
  emailNameOf,
  whenChipOf,
  noticeWhat,
  whoSeesNotice,
  quietBarsOf,
  quietCauseText,
} from './needs-you-rules';

describe('metaTime', () => {
  it('says a stored time the way the board does', () => {
    expect(metaTime('20:00:00')).toBe('8 PM');
    expect(metaTime('19:30:00')).toBe('7:30 PM');
    expect(metaTime('11:00:00')).toBe('11 AM');
  });

  it('handles midnight and noon', () => {
    expect(metaTime('00:00:00')).toBe('12 AM');
    expect(metaTime('12:15:00')).toBe('12:15 PM');
  });

  it('leaves the time out when there is none or it does not parse', () => {
    expect(metaTime(null)).toBeNull();
    expect(metaTime(undefined)).toBeNull();
    expect(metaTime('')).toBeNull();
    expect(metaTime('TBA')).toBeNull();
    expect(metaTime('25:00:00')).toBeNull();
  });
});

describe('snooze times', () => {
  it('returns at 8 AM Mountain, with the offset that day has', () => {
    expect(eightAmMountain('2026-11-14')).toBe('2026-11-14T08:00:00-07:00');
    expect(eightAmMountain('2026-07-01')).toBe('2026-07-01T08:00:00-06:00');
  });

  it('counts days from Mountain Time, not from UTC', () => {
    // 2026-11-13 03:00 UTC is still the evening of the 12th in Denver.
    const now = new Date('2026-11-13T03:00:00Z');
    expect(mountainDayAhead(now, 1)).toBe('2026-11-13');
    expect(mountainDayAhead(now, 7)).toBe('2026-11-19');
  });

  it('labels the return day', () => {
    expect(snoozeDayLabel('2026-11-18')).toBe('Wed, Nov 18');
  });
});

describe('evidenceText', () => {
  it('says an ISO date the way the rest of the app does', () => {
    expect(evidenceText('Next show', '2026-11-12')).toBe('Thu Nov 12');
    expect(evidenceText('Last seen', '2026-11-05T18:00:00Z')).toBe('Thu Nov 5');
  });

  it('puts an artist match status in words and passes the rest through', () => {
    expect(evidenceText('Match status', 'no_match')).toBe('No match found');
    expect(evidenceText('Match status', 'ambiguous')).toBe(
      'More than one artist fits',
    );
    expect(evidenceText('Match status', 'unmatched')).toBe('unmatched');
    expect(evidenceText('Page', '/events/abc')).toBe('/events/abc');
  });
});

describe('panel helpers', () => {
  it('says an instant in Mountain Time', () => {
    expect(mountainDay('2026-11-11T12:00:00Z')).toBe('Nov 11');
    expect(mountainStamp('2026-11-09T10:00:00Z')).toBe('Nov 9, 3 AM');
    expect(mountainStamp('2026-11-11T10:02:00Z')).toBe('Nov 11, 3:02 AM');
    expect(mountainStamp('nope')).toBeNull();
  });

  it('says the next crawl as tonight, or today when it is still ahead today', () => {
    // 09:07 UTC is 2:07 AM Mountain in winter, 3:07 AM in summer.
    expect(
      nextCrawlWhen('2026-11-14T09:07:00Z', new Date('2026-11-13T20:00:00Z')),
    ).toBe('Tonight, 2:07 AM');
    expect(
      nextCrawlWhen('2026-07-14T09:07:00Z', new Date('2026-07-13T20:00:00Z')),
    ).toBe('Tonight, 3:07 AM');
    expect(
      nextCrawlWhen('2026-11-14T09:07:00Z', new Date('2026-11-14T07:00:00Z')),
    ).toBe('Today, 2:07 AM');
    expect(nextCrawlWhen('nope', new Date())).toBeNull();
  });

  it('builds the when chip', () => {
    expect(whenChipOf('2026-11-13', '2026-11-12')).toEqual({
      text: 'Tomorrow · Fri Nov 13',
      soon: true,
    });
    expect(whenChipOf('2026-11-15', '2026-11-12')?.text).toBe(
      'In 3 days · Sun Nov 15',
    );
    expect(whenChipOf('2026-12-30', '2026-11-12')?.text).toBe('Wed Dec 30');
    expect(whenChipOf(null, '2026-11-12')).toBeNull();
  });

  it('names an HTTP status, or falls back', () => {
    expect(statusPhrase('429')).toBe('429 Too Many Requests');
    expect(statusPhrase('418')).toBe('HTTP 418');
  });

  it('puts the suggested answer first and keeps the rest in order', () => {
    const base = { notifiesFans: false, undoable: false };
    const ordered = leadFirst({
      answers: [
        { ...base, slug: 'a', label: 'A', suggested: false },
        { ...base, slug: 'b', label: 'B', suggested: true },
        { ...base, slug: 'c', label: 'C', suggested: false },
      ],
    }).map((item) => item.slug);
    expect(ordered).toEqual(['b', 'a', 'c']);
  });

  it('quotes only the show name in an event title, not the headliner prefix', () => {
    const base = {
      kind: 'event-low-confidence',
      title: 'Michael Smoak: The Purpose Progression',
      eventFacts: { artist: 'Michael Smoak' },
    } as unknown as QueueRow;
    expect(panelTitleOf(base)).toBe('Is “The Purpose Progression” a concert?');
    expect(
      panelTitleOf({ ...base, title: 'Purpose Progression' } as QueueRow),
    ).toBe('Is “Purpose Progression” a concert?');
  });

  it('names the page a bug came from, and keeps the path for an unmapped one', () => {
    const at = (path: string) => pageNameOf(`https://concertcrawl.app${path}`);
    expect(at('/')).toBe('Home');
    expect(at('/events')).toBe('Browse');
    expect(at('/events/abc')).toBe('Event');
    expect(at('/e/abc123')).toBe('Event');
    expect(at('/venues')).toBe('Venues');
    expect(at('/venues/levitt')).toBe('Venue');
    expect(at('/history')).toBe('Concerts');
    expect(at('/something-new')).toBeNull();
    expect(pageNameOf('not a url')).toBeNull();
    expect(at('/constructor')).toBeNull();
  });

  it('keeps the fourteen newest runs and the status words', () => {
    const runs = ['01', '02', '03', '04', '05'].map((day) => ({
      at: `2026-11-${day}T12:00:00Z`,
      status: day === '05' ? 'success' : 'failed',
      errorMessage: null,
      eventsFound: day === '05' ? 14 : 0,
    }));
    const listed = lastRunsOf({ lastRuns: runs });
    expect(listed.map((run) => run.day)).toEqual([
      'Nov 5',
      'Nov 4',
      'Nov 3',
      'Nov 2',
      'Nov 1',
    ]);
    // Past fourteen, the oldest fall off.
    expect(
      lastRunsOf({
        lastRuns: Array.from({ length: 16 }, (_, index) => ({
          at: `2026-10-${String(index + 1).padStart(2, '0')}T12:00:00Z`,
          status: 'failed',
          errorMessage: null,
          eventsFound: 0,
        })),
      }),
    ).toHaveLength(14);
    expect(listed[0]?.status).toBe('OK');
    expect(listed[1]?.status).toBe('Failed');
    // An OK run says how many shows it found; a failed one has no detail.
    expect(listed[0]?.detail).toBe('14 shows');
    expect(listed[1]?.detail).toBeNull();
  });

  it('reads a run’s word reason-first, as the run chip does', () => {
    const listed = lastRunsOf({
      lastRuns: [
        {
          at: '2026-11-09T10:02:00Z',
          status: 'failed',
          reason: 'blocked_http',
          errorMessage: 'HTTP 403',
          eventsFound: 0,
        },
        {
          at: '2026-11-08T10:02:00Z',
          status: 'skipped',
          reason: 'llm_account',
          errorMessage: null,
          eventsFound: 0,
        },
      ],
    });
    expect(listed.map((run) => run.status)).toEqual(['Blocked', 'Not run']);
    expect(listed.map((run) => run.tone)).toEqual([
      'var(--danger)',
      'var(--fg-muted)',
    ]);
  });

  it('colours each run in its run chip’s tone, never red by default', () => {
    const run = (
      at: string,
      status: 'success' | 'failed' | 'skipped' | 'partial',
      reason: CrawlRunReason | null,
    ) => ({ at, status, reason, errorMessage: null, eventsFound: 0 });
    const listed = lastRunsOf({
      lastRuns: [
        run('2026-11-09T10:02:00Z', 'skipped', 'llm_account'),
        run('2026-11-08T10:02:00Z', 'failed', 'robots_disallowed'),
        run('2026-11-07T10:02:00Z', 'success', null),
        run('2026-11-06T10:02:00Z', 'failed', 'timeout'),
      ],
    });
    expect(listed.map((line) => [line.status, line.tone])).toEqual([
      ['Not run', 'var(--fg-muted)'],
      ['robots.txt', 'var(--warning)'],
      ['OK', 'var(--success)'],
      ['Failed', 'var(--danger)'],
    ]);
  });

  it('says when the newest run happened, in Mountain Time', () => {
    expect(
      latestRunWhen({
        lastRuns: [
          {
            at: '2026-11-10T12:00:00Z',
            status: 'failed',
            errorMessage: null,
            eventsFound: null,
          },
          {
            at: '2026-11-11T10:02:00Z',
            status: 'failed',
            errorMessage: null,
            eventsFound: null,
          },
        ],
      }),
    ).toBe('Nov 11 at 3:02 AM');
    expect(latestRunWhen({ lastRuns: [] })).toBeNull();
  });

  it('puts the recorded robots result in words, nothing for unchecked', () => {
    expect(robotsText('no')).toBe('Allows the crawler');
    expect(robotsText('yes')).toBe('Blocks the crawler');
    expect(robotsText('unchecked')).toBeNull();
    expect(robotsText(null)).toBeNull();
  });

  it('turns an error class into a sentence and passes an unknown one through', () => {
    expect(causeText('timeout')).toBe('The site is not answering in time.');
    expect(causeText('weird')).toBe('weird');
  });
});

describe('countAfterRemoval', () => {
  const count = {
    decisions: 3,
    handledToday: 2,
    byKind: {
      'show-dropped': 2,
      'show-moved': 0,
      'venue-failing': 1,
      'venue-blocked': 0,
      'venue-quiet': 0,
      'venue-no-reply': 0,
      'venue-notice': 0,
      artist: 0,
      'event-low-confidence': 0,
      'show-report': 0,
      'price-check': 0,
      'price-batch': 0,
      bug: 0,
      'email-failing': 0,
    },
  };

  it('an answer is one fewer of its kind and one more handled', () => {
    const next = countAfterRemoval(count, 'show-dropped', true);
    expect(next.decisions).toBe(2);
    expect(next.handledToday).toBe(3);
    expect(next.byKind['show-dropped']).toBe(1);
  });

  it('a snooze leaves handled alone and never goes below zero', () => {
    const next = countAfterRemoval(count, 'bug', false);
    expect(next.handledToday).toBe(2);
    expect(next.byKind.bug).toBe(0);
  });
});

describe('price and bug helpers', () => {
  it('sends the fixed reason with a price answer only', () => {
    expect(defaultParams('use_checked_price')).toEqual({
      reason: 'Decided from Needs you',
    });
    expect(defaultParams('keep_listed_price')).toEqual({
      reason: 'Decided from Needs you',
    });
    expect(defaultParams('still_on')).toBeUndefined();
  });

  it('names the prices on a price check card and its buttons', () => {
    const base = {
      kind: 'price-check',
      priceFacts: {
        listed: '29.00',
        listedMax: '64.00',
        checked: '45.00',
        checkedMax: null,
      },
      evidence: [],
    } as unknown as QueueRow;
    expect(whatOf(base)).toBe('Listed $29–$64, a fan checked $45+.');
    // The card's meta ends with what is listed now (`price-check-m`).
    expect(
      metaOf({
        ...base,
        venueName: 'Red Rocks',
        fanDate: null,
        showTime: null,
      } as QueueRow),
    ).toBe('Red Rocks · listed $29–$64');
    expect(
      cardLabelOf(base, {
        slug: 'use_checked_price',
        label: 'Use checked price',
      }),
    ).toBe('Use $45');
    expect(
      cardLabelOf(base, {
        slug: 'keep_listed_price',
        label: 'Keep listed price',
      }),
    ).toBe('Keep $29');
    expect(cardLabelOf(base, { slug: 'snooze', label: 'Snooze' })).toBe(
      'Snooze',
    );
    expect(
      cardLabelOf({ ...base, kind: 'bug' }, { slug: 'x', label: 'Resolve' }),
    ).toBe('Resolve');
  });

  // `02/a-batch-of-prices`: "PRICES · Batch ... Shows in 2–30 days".
  it('draws the batch top line as Batch and the window, or no window', () => {
    const batch = (
      fanWindow: { minDays: number; maxDays: number } | null,
    ): QueueRow =>
      ({
        kind: 'price-batch',
        fanDate: '2026-11-20',
        fanWindow,
      }) as unknown as QueueRow;
    expect(whenOfRow(batch(null), '2026-11-14')).toEqual({
      word: 'Batch',
      soon: false,
    });
    expect(impactOf(batch({ minDays: 2, maxDays: 30 }))).toBe(
      'Shows in 2–30 days',
    );
    // A held price is in the batch: no range is true, so none is drawn.
    expect(impactOf(batch(null))).toBe('');
  });

  // `02/a-batch-of-prices`: "Approve all 8" and "Review".
  it('puts the count on the price batch card’s lead answer', () => {
    const batch = {
      kind: 'price-batch',
      submissionIds: ['a', 'b', 'c'],
    } as unknown as QueueRow;
    expect(
      cardLabelOf(batch, { slug: 'approve_all', label: 'Approve all' }),
    ).toBe('Approve all 3');
    expect(cardLabelOf(batch, { slug: 'review', label: 'Review' })).toBe(
      'Review',
    );
    // With no ids the API's own label stands.
    expect(
      cardLabelOf({ ...batch, submissionIds: [] } as unknown as QueueRow, {
        slug: 'approve_all',
        label: 'Approve all',
      }),
    ).toBe('Approve all');
  });

  it('words a price batch card in the singular at one and the plural at many', () => {
    const batch = (count: string): QueueRow =>
      ({
        kind: 'price-batch',
        evidence: [{ label: 'Prices', value: count }],
      }) as unknown as QueueRow;
    expect(whatOf(batch('1'))).toBe('1 new price, confirmed by a second fan.');
    expect(whatOf(batch('8'))).toBe(
      '8 new prices, each confirmed by a second fan.',
    );
    // An API that has not sent the count yet (a rollout window).
    expect(
      whatOf({ kind: 'price-batch', evidence: [] } as unknown as QueueRow),
    ).toBe('New prices, each confirmed by a second fan.');
  });

  it('counts minutes since, and null for a bad instant', () => {
    const now = Date.parse('2026-11-13T12:00:00Z');
    expect(minutesSince('2026-11-13T11:30:00Z', now)).toBe(30);
    expect(minutesSince('2026-11-13T13:00:00Z', now)).toBe(0);
    expect(minutesSince('nope', now)).toBeNull();
    expect(minutesSince(null, now)).toBeNull();
  });

  it('reduces a page URL to its path, or keeps what was sent', () => {
    expect(pagePathOf('https://concertcrawl.app/events/abc?x=1')).toBe(
      '/events/abc?x=1',
    );
    expect(pagePathOf('not a url')).toBe('not a url');
  });

  it('says Today for a stamp on today, a date otherwise', () => {
    expect(todayStamp('2026-11-12T16:14:00Z', '2026-11-12')).toMatch(/^Today,/);
    expect(todayStamp('2026-11-10T16:14:00Z', '2026-11-12')).not.toMatch(
      /^Today/,
    );
    expect(todayStamp(null, '2026-11-12')).toBeNull();
  });
});

describe('email failing', () => {
  const email = {
    kind: 'email-failing',
    fanDate: null,
    watchers: 0,
    emailFacts: {
      failedSends: [
        {
          at: '2026-11-29T16:14:00.000Z',
          templateKey: 'show_moved',
          httpStatus: 401,
        },
      ],
      lastGoodSendAt: null,
    },
  } as unknown as QueueRow;

  it('reads Now in red, Every email, and says what Resend said', () => {
    expect(whenOfRow(email, '2026-11-29')).toEqual({
      word: 'Now',
      soon: false,
      danger: true,
    });
    expect(impactOf(email)).toBe('Every email');
    expect(isUrgent('email-failing')).toBe(true);
    expect(whatOf(email)).toBe(
      'The last 1 send failed. Resend said 401 at 9:14 AM.',
    );
  });

  it('drops the code clause when there is no status', () => {
    const none = {
      ...email,
      emailFacts: {
        failedSends: [
          {
            at: '2026-11-29T16:14:00.000Z',
            templateKey: 'x',
            httpStatus: null,
          },
        ],
        lastGoodSendAt: null,
      },
    } as unknown as QueueRow;
    expect(whatOf(none)).toBe('The last 1 send failed.');
  });

  it('has no chip of its own: it shows under All only', () => {
    expect(inFilter(email, 'all')).toBe(true);
    expect(inFilter(email, 'venues')).toBe(false);
  });

  it('names a send from its template key', () => {
    expect(emailNameOf('show_moved')).toBe('Show moved');
  });
});

describe('a venue notice', () => {
  // 3 AM Mountain on Nov 11: the run on the board.
  const notice = {
    kind: 'venue-notice',
    venueName: 'Globe Hall',
    fanDate: '2026-11-12',
    watchers: 46,
    lastSeenAt: '2026-11-10T10:00:00.000Z',
    otherShowsCrawledFine: 32,
    noticeFacts: {
      runAt: '2026-11-11T10:00:00.000Z',
      shows: Array.from({ length: 10 }, (_, index) => ({
        eventId: `e${index}`,
        title: 'Olive Jones',
        date: '2026-11-12',
        watchers: 1,
      })),
    },
  } as unknown as QueueRow;

  it('reads as the board draws it', () => {
    expect(metaOf(notice)).toBe(
      'Globe Hall · Nov 11, 3 AM run · first show Thu Nov 12',
    );
    expect(whatOf(notice)).toBe(
      'The other 32 Globe Hall shows are still there, so it’s probably the venue, not us.',
    );
    expect(noticeWhat(notice)).toBe(
      '10 shows were on Globe Hall’s calendar on Nov 10 and gone on Nov 11. The page loaded fine and 32 other shows are still on it.',
    );
    expect(whoSeesNotice(notice, '2026-11-11')).toBe(
      '46 people are Watching one of them. The first is tomorrow.',
    );
    expect(inFilter(notice, 'venues')).toBe(true);
    expect(inFilter(notice, 'shows')).toBe(false);
  });

  it('blames nobody when it has no count, or nothing is left', () => {
    expect(whatOf({ ...notice, otherShowsCrawledFine: null })).not.toMatch(
      /not us/,
    );
    expect(whatOf({ ...notice, otherShowsCrawledFine: 0 })).not.toMatch(
      /not us/,
    );
    expect(noticeWhat({ ...notice, otherShowsCrawledFine: null })).toBe(
      '10 shows were on Globe Hall’s calendar on Nov 10 and gone on Nov 11.',
    );
  });
});

describe('fewer shows than usual', () => {
  const quiet: NonNullable<QueueRow['quiet']> = {
    cause: 'off_season',
    eventsFound: 3,
    usual: 28,
    venueType: 'Amphitheater',
    outdoor: true,
    monthsLastYear: null,
    offSeasonUntil: '2027-04-01',
    reader: null,
    usualReader: null,
  };
  const run = (
    at: string,
    eventsFound: number,
    over: Partial<QueueRow['lastRuns'][number]> = {},
  ): QueueRow['lastRuns'][number] => ({
    at,
    status: 'success',
    eventsFound,
    reason: null,
    errorMessage: null,
    ...over,
  });

  it('names the season from last year only when we have last year', () => {
    expect(quietCauseText(quiet, '2026-12-23')).toBe(
      'Off-season. It’s an outdoor venue, and those go quiet for the winter. The page loads fine and lists 3 shows.',
    );
    expect(
      quietCauseText(
        { ...quiet, monthsLastYear: [0, 0, 0, 2, 9, 9, 9, 9, 5, 1, 0, 0] },
        '2026-12-23',
      ),
    ).toBe(
      'Off-season. Last year it had no shows in December, and its calendar filled again in April. The page loads fine and lists 3 shows.',
    );
  });

  it('says a round count may be a cap, and admits when it can’t tell', () => {
    expect(
      quietCauseText({ ...quiet, cause: 'cap', eventsFound: 20 }, '2026-12-23'),
    ).toContain('exactly 20');
    expect(
      quietCauseText({ ...quiet, cause: null, eventsFound: 1 }, '2026-12-23'),
    ).toBe('The run doesn’t say why. The page loads fine and lists 1 show.');
  });

  it('draws the runs oldest first, and an unchanged page keeps its last count', () => {
    const bars = quietBarsOf({
      lastRuns: [
        run('2026-12-23T16:00:00Z', 0, {
          status: 'skipped',
          reason: 'page_unchanged',
        }),
        run('2026-12-22T17:00:00Z', 0, {
          status: 'partial',
          reason: 'no_events_found',
        }),
        run('2026-12-22T16:00:00Z', 3, { low: true }),
        run('2026-12-21T16:00:00Z', 0, { status: 'failed', reason: 'error' }),
        run('2026-12-20T16:00:00Z', 28),
      ],
    });
    expect(bars.map((bar) => bar.shows)).toEqual([28, null, 3, 0, 0]);
    expect(bars.map((bar) => bar.low)).toEqual([
      false,
      false,
      true,
      true,
      true,
    ]);
  });
});
