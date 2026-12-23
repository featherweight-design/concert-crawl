import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { Venue } from '@concert-crawl/db';
import { CrawlFetchError } from '../fetcher.js';
import * as robots from '../robots.js';
import { jitter } from './jitter.js';
import {
  parsePlotDay,
  parsePlotTime,
  plotFetcher,
  type PlotListing,
} from './plot.js';

// jitter() floors every wait at 3 s, which would make each page sleep here.
vi.mock('./jitter.js', () => ({ jitter: vi.fn(() => 0) }));

function makeVenue(overrides: Partial<Venue> = {}): Venue {
  return {
    id: crypto.randomUUID(),
    name: 'Hi-Dive',
    slug: 'hi-dive',
    websiteUrl: 'https://hi-dive.com/events/',
    city: 'Denver',
    timezone: 'America/Denver',
    active: true,
    verified: true,
    verifiedBy: null,
    verifiedAt: null,
    lastCrawledAt: null,
    crawlNotes: null,
    crawlDelayMs: 0,
    robotsTxtAllowed: null,
    robotsTxtCheckedAt: null,
    consecutiveFailures: 0,
    blockedAt: null,
    lastEventCountAlertAt: null,
    platform: null,
    platformVenueId: null,
    extractionStrategy: null,
    crawlWaitUntil: 'networkidle',
    crawlWaitForSelector: null,
    crawlMode: 'browser',
    address: null,
    capacity: null,
    venueType: null,
    about: null,
    neighborhood: null,
    featured: false,
    lat: null,
    lng: null,
    contactEmail: null,
    priceUrl: null,
    ticketVendor: null,
    apiProvider: null,
    apiAccountId: null,
    debugCaptureHtml: false,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  } satisfies Venue;
}

// One entry, in the shape hi-dive.com returned on 2026-12-23.
function listing(overrides: Partial<PlotListing> = {}): PlotListing {
  return {
    id: 1,
    title: 'Fenne Lily &#038; Friends',
    day: '20270404',
    startTime: '7:30pm',
    doors: 'Doors: 7:30pm',
    doorsFormat: false,
    maxPages: 1,
    hasTickets: true,
    ticket: { type: 'link', link: 'https://link.dice.fm/abc', text: 'Tickets' },
    permalink: 'https://hi-dive.com/event/fenne-lily/',
    image: 'https://img.example.com/poster.jpg?Expires=1&Signature=x',
    description: '<p>An evening.</p>',
    lineup: {
      standard: [
        { title: 'Fenne Lily', time: '' },
        { title: 'Opener', time: '' },
      ],
    },
    ...overrides,
  };
}

describe('plot parsing', () => {
  it.each([
    ['20270404', '2027-04-04'],
    ['20270231', null],
    ['2027-04-04', null],
    ['', null],
  ])('reads the day %s as %s', (day, iso) => {
    expect(parsePlotDay(day)).toBe(iso);
  });

  it.each([
    ['7pm', '19:00'],
    ['7:30pm', '19:30'],
    ['12am', '00:00'],
    ['12pm', '12:00'],
    ['11:15 AM', '11:15'],
    ['13pm', undefined],
    ['TBA', undefined],
    [false, undefined],
    [null, undefined],
  ] as const)('reads the time %s as %s', (time, hhmm) => {
    expect(parsePlotTime(time)).toBe(hhmm);
  });
});

describe('plotFetcher.fetch', () => {
  const fetchSpy = vi.spyOn(globalThis, 'fetch');
  const isAllowedSpy = vi.spyOn(robots, 'isAllowedOrSkip');
  const crawlDelaySpy = vi.spyOn(robots, 'getCrawlDelayMs');

  beforeEach(() => {
    isAllowedSpy.mockResolvedValue(true);
    crawlDelaySpy.mockResolvedValue(null);
  });
  afterEach(() => {
    fetchSpy.mockReset();
    isAllowedSpy.mockReset();
    crawlDelaySpy.mockReset();
  });

  /** Answers each request with the next body in turn. */
  function pages(...bodies: unknown[]): void {
    for (const body of bodies) {
      fetchSpy.mockResolvedValueOnce(new Response(JSON.stringify(body)));
    }
  }
  const run = (opts = {}) =>
    plotFetcher.fetch(makeVenue(), { crawlDelayMs: 0, ...opts });

  it('reads every page the listing says it has', async () => {
    pages(
      [listing({ id: 1, maxPages: 2 }), listing({ id: 2, maxPages: 2 })],
      // Show 2 moved onto the next page between the two reads.
      [listing({ id: 2, maxPages: 2 }), listing({ id: 3, maxPages: 2 })],
    );
    const onPageProgress = vi.fn();
    const result = await run({ onPageProgress });

    expect(fetchSpy.mock.calls.map(([url]) => String(url))).toEqual([
      'https://hi-dive.com/api/plot/v1/listings?currentpage=1&listingsPerPage=24',
      'https://hi-dive.com/api/plot/v1/listings?currentpage=2&listingsPerPage=24',
    ]);
    expect(result.events).toHaveLength(3);
    expect(result.readUrls).toHaveLength(2);
    expect(result.meta).toMatchObject({ pagesFetched: 2, totalPages: 2 });
    expect(onPageProgress.mock.calls).toEqual([
      [1, 2],
      [2, 2],
    ]);
  });

  it('normalizes a listing', async () => {
    pages([listing()]);
    expect((await run()).events).toEqual([
      {
        title: 'Fenne Lily & Friends',
        rawTitle: 'Fenne Lily & Friends',
        artist: 'Fenne Lily',
        observedPerformers: ['Fenne Lily'],
        observedSupportingArtists: ['Opener'],
        date: '2027-04-04',
        showTime: '19:30',
        ticketUrl: 'https://link.dice.fm/abc',
        imageUrl: 'https://img.example.com/poster.jpg',
        description: 'An evening.',
        eventUrl: 'https://hi-dive.com/event/fenne-lily/',
        sourceUrl: 'https://hi-dive.com/events/',
        confidence: 1,
      },
    ]);
  });

  it('keeps a free show that has no lineup, ticket or description', async () => {
    pages([
      listing({
        title: 'Karaoke',
        hasTickets: false,
        ticket: { type: 'free', link: null },
        lineup: null,
        description: undefined,
        image: false,
      }),
    ]);
    const [event] = (await run()).events;
    expect(event).toMatchObject({
      artist: 'Karaoke',
      observedPerformers: [],
      observedSupportingArtists: [],
    });
    expect(event).not.toHaveProperty('ticketUrl');
    expect(event).not.toHaveProperty('imageUrl');
  });

  it('skips a listing with an invalid date', async () => {
    pages([listing({ day: 'soon' }), listing({ id: 2 })]);
    expect((await run()).events).toHaveLength(1);
  });

  it('accepts an empty calendar', async () => {
    pages([]);
    expect((await run()).events).toEqual([]);
  });

  it('reads page 1 only for a probe', async () => {
    pages([listing({ maxPages: 3 })]);
    const result = await run({ firstPageOnly: true });
    expect(fetchSpy).toHaveBeenCalledOnce();
    expect(result.events).toHaveLength(1);
  });

  // A partial result would mark every show on the lost page as missing.
  it.each([
    ['is empty', new Response('[]')],
    [
      'repeats the one before',
      new Response(JSON.stringify([listing({ maxPages: 2 })])),
    ],
    ['fails', new Response('', { status: 500 })],
    ['is not JSON', new Response('<html>')],
    ['changes shape', new Response('[{"id":"x"}]')],
  ])('fails the run when a later page %s', async (_case, second) => {
    pages([listing({ maxPages: 2 })]);
    fetchSpy.mockResolvedValueOnce(second);
    await expect(run()).rejects.toBeInstanceOf(CrawlFetchError);
  });

  it('fails the run when the calendar is longer than it reads', async () => {
    pages([listing({ maxPages: 11 })]);
    await expect(run()).rejects.toThrow('more than the 10 we read');
  });

  it('waits before every page and holds each one to robots.txt and the guard', async () => {
    vi.mocked(jitter).mockClear();
    pages([listing({ maxPages: 2 })], [listing({ id: 2, maxPages: 2 })]);
    const guard = vi.fn(async (_url: string) => undefined);
    await run({ crawlDelayMs: 3000, guard });

    expect(vi.mocked(jitter).mock.calls).toEqual([[3000], [3000]]);
    const requested = fetchSpy.mock.calls.map(([url]) => String(url));
    expect(isAllowedSpy.mock.calls.map(([url]) => url)).toEqual(requested);
    for (const call of isAllowedSpy.mock.calls) {
      expect(call[2]).toEqual({ onRedirect: guard });
    }
    const guarded = guard.mock.calls.map(([url]) => String(url));
    for (const url of requested) expect(guarded).toContain(url);
  });

  it('reports a refusal with its status, so the venue is flagged', async () => {
    fetchSpy.mockResolvedValueOnce(new Response('', { status: 429 }));
    await expect(run()).rejects.toMatchObject({ httpStatus: 429 });
  });

  it('refuses to read the listing when robots.txt disallows it', async () => {
    isAllowedSpy.mockResolvedValueOnce(false);
    await expect(run()).rejects.toThrow('robots.txt disallows');
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
