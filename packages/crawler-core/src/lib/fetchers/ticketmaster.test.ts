import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { Venue } from '@concert-crawl/db';
import { CrawlFetchError } from '../fetcher.js';
import { FetchLog } from '../fetch-log.js';
import * as robots from '../robots.js';
import { jitter } from './jitter.js';
import { ticketmasterFetcher, type TicketmasterEvent } from './ticketmaster.js';

// jitter() floors every wait at 3 s, which would make each page sleep here.
vi.mock('./jitter.js', () => ({ jitter: vi.fn(() => 0) }));

const KEY = 'test-key-never-logged';
const SUMMIT = 'KovZpZAFFt1A';
const MOON_ROOM = 'KovZ917AQXY';

function makeVenue(overrides: Partial<Venue> = {}): Venue {
  return {
    id: crypto.randomUUID(),
    name: 'Summit',
    slug: 'summit',
    websiteUrl: 'https://www.summitdenver.com/shows',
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

function show(
  id: string,
  overrides: Partial<TicketmasterEvent> = {},
): TicketmasterEvent {
  return {
    id,
    name: 'Headliner: The Long Tour',
    url: `https://www.ticketmaster.com/event/${id}`,
    dates: {
      start: { localDate: '2027-03-05', localTime: '19:30:00' },
      status: { code: 'onsale' },
    },
    classifications: [{ primary: true, segment: { name: 'Music' } }],
    images: [
      { url: 'https://img.example.com/small.jpg', width: 100 },
      { url: 'https://img.example.com/large.jpg', width: 1024 },
      { url: 'https://img.example.com/stock.jpg', width: 2048, fallback: true },
    ],
    _embedded: {
      venues: [{ id: SUMMIT }],
      attractions: [{ name: 'Headliner' }, { name: 'Opener' }],
    },
    ...overrides,
  };
}

const page = (
  events: TicketmasterEvent[],
  { totalElements = events.length, totalPages = 1 } = {},
): Response =>
  Response.json({
    ...(events.length > 0 ? { _embedded: { events } } : {}),
    page: { size: 200, number: 0, totalElements, totalPages },
  });

describe('ticketmasterFetcher', () => {
  const fetchMock = vi.fn<typeof fetch>();
  const read = (
    opts: Partial<Parameters<typeof ticketmasterFetcher.fetch>[1]> = {},
  ) => ticketmasterFetcher.fetch(makeVenue(), { crawlDelayMs: 0, ...opts });
  const calledUrl = (call: number): URL =>
    new URL(String(fetchMock.mock.calls[call]?.[0]));

  beforeEach(() => {
    vi.stubEnv('TICKETMASTER_API_KEY', KEY);
    vi.stubGlobal('fetch', fetchMock);
    vi.spyOn(robots, 'isAllowedOrSkip').mockResolvedValue(true);
  });

  afterEach(() => {
    fetchMock.mockReset();
    vi.mocked(jitter).mockClear();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  describe('canHandle', () => {
    it.each([
      'https://www.marquisdenver.com/',
      'https://www.fillmoredenver.com/shows',
      'https://summitdenver.com',
      'https://www.thejunkyard.com/',
      'https://www.ballarena.com/misc/all-events/',
    ])('takes %s', (websiteUrl) => {
      expect(ticketmasterFetcher.canHandle(makeVenue({ websiteUrl }))).toBe(
        true,
      );
    });

    it('takes a Live Nation venue over from its own reader', () => {
      expect(
        ticketmasterFetcher.canHandle(makeVenue({ platform: 'livenation' })),
      ).toBe(true);
    });

    it.each<[string, Partial<Venue>]>([
      ['another host', { websiteUrl: 'https://hi-dive.com' }],
      ['an address that is not a URL', { websiteUrl: 'summit' }],
      ['another platform', { platform: 'aeg' }],
      ['another feed', { apiProvider: 'venuepilot' }],
      ['a forced reader', { extractionStrategy: 'llm' }],
    ])('leaves %s alone', (_label, overrides) => {
      expect(ticketmasterFetcher.canHandle(makeVenue(overrides))).toBe(false);
    });

    it.each(['', '  '])('takes nothing when the key is "%s"', (key) => {
      vi.stubEnv('TICKETMASTER_API_KEY', key);
      expect(ticketmasterFetcher.canHandle(makeVenue())).toBe(false);
    });
  });

  it('asks for every room of the venue and maps a show', async () => {
    fetchMock.mockResolvedValueOnce(page([show('a')]));

    const result = await read();

    expect(calledUrl(0).searchParams.get('venueId')).toBe(
      `${SUMMIT},${MOON_ROOM}`,
    );
    expect(calledUrl(0).searchParams.get('apikey')).toBe(KEY);
    expect(result.events).toEqual([
      {
        title: 'Headliner: The Long Tour',
        rawTitle: 'Headliner: The Long Tour',
        artist: 'Headliner',
        observedPerformers: ['Headliner'],
        observedSupportingArtists: ['Opener'],
        date: '2027-03-05',
        showTime: '19:30:00',
        ticketUrl: 'https://www.ticketmaster.com/event/a',
        eventUrl: 'https://www.ticketmaster.com/event/a',
        imageUrl: 'https://img.example.com/large.jpg',
        sourceUrl: 'https://www.summitdenver.com/shows',
        confidence: 1.0,
        isConcert: true,
      },
    ]);
  });

  it('observes no performer when the event names no act', async () => {
    fetchMock.mockResolvedValueOnce(
      page([show('a', { _embedded: { venues: [{ id: SUMMIT }] } })]),
    );

    const [event] = (await read()).events;

    expect(event?.artist).toBe('Headliner: The Long Tour');
    expect(event?.observedPerformers).toEqual([]);
  });

  it('hides a game and files it under its name, not a team', async () => {
    fetchMock.mockResolvedValueOnce(
      page([
        show('a', {
          classifications: [
            { primary: false, segment: { name: 'Music' } },
            { primary: true, segment: { name: 'Sports' } },
          ],
        }),
      ]),
    );

    const [event] = (await read()).events;

    expect(event).toMatchObject({
      artist: 'Headliner: The Long Tour',
      observedPerformers: [],
      observedSupportingArtists: [],
      isConcert: false,
    });
    expect(event).not.toHaveProperty('reviewNeeded');
  });

  it.each(['Arts & Theatre', 'Film', 'Miscellaneous'])(
    'hides a %s event and asks for a review',
    async (name) => {
      fetchMock.mockResolvedValueOnce(
        page([
          show('a', {
            classifications: [{ primary: true, segment: { name } }],
          }),
        ]),
      );

      const [event] = (await read()).events;

      expect(event).toMatchObject({
        artist: 'Headliner',
        isConcert: false,
        reviewNeeded: true,
      });
    },
  );

  it('leaves out club seating and building tours', async () => {
    const act = (...names: string[]) => ({
      _embedded: {
        venues: [{ id: SUMMIT }],
        attractions: names.map((name) => ({ name })),
      },
    });
    fetchMock.mockResolvedValueOnce(
      page([
        show('club', {
          name: 'Club Level Seating: Nickelback',
          ...act('Club Level Seating: Ball Arena', 'Nickelback'),
        }),
        show('night', {
          name: 'Nickelback: Everything Under The Sun Tour',
          ...act('Nickelback'),
        }),
        show('tour', { name: 'KSE Venue Ball Arena Tours', ...act() }),
      ]),
    );

    const { events } = await read();

    expect(events.map((event) => event.ticketUrl)).toEqual([
      'https://www.ticketmaster.com/event/night',
    ]);
  });

  it('lists a concert before a non-concert of the same act and night', async () => {
    const classed = (name: string) => ({
      // No `primary` flag: the first class stands.
      classifications: [{ segment: { name } }],
    });
    fetchMock.mockResolvedValueOnce(
      page([
        show('suite', classed('Miscellaneous')),
        show('b', classed('Music')),
      ]),
    );

    const { events } = await read();

    expect(events.map((event) => event.isConcert)).toEqual([true, false]);
  });

  it.each([
    ['none', undefined],
    ['Undefined', [{ segment: { name: 'Undefined' } }]],
  ])(
    'asks for a review when the class is %s',
    async (_label, classifications) => {
      fetchMock.mockResolvedValueOnce(page([show('a', { classifications })]));

      const [event] = (await read()).events;

      expect(event).toMatchObject({ artist: 'Headliner', reviewNeeded: true });
      expect(event).not.toHaveProperty('isConcert');
    },
  );

  it('leaves out shows that are off, and those with no set date', async () => {
    const start = { localDate: '2027-03-05', localTime: '19:30:00' };
    fetchMock.mockResolvedValueOnce(
      page([
        show('off', { dates: { start, status: { code: 'canceled' } } }),
        show('later', { dates: { start, status: { code: 'postponed' } } }),
        show('tba', { dates: { start: { ...start, dateTBA: true } } }),
        show('undated', { dates: { start: {} } }),
        show('moved', { dates: { start, status: { code: 'rescheduled' } } }),
        show('time-tba', { dates: { start: { ...start, timeTBA: true } } }),
      ]),
    );

    const { events } = await read();

    expect(events.map((event) => event.ticketUrl)).toEqual([
      'https://www.ticketmaster.com/event/moved',
      'https://www.ticketmaster.com/event/time-tba',
    ]);
    expect(events[1]).not.toHaveProperty('showTime');
  });

  it('leaves out a listing filed under another venue, or none', async () => {
    fetchMock.mockResolvedValueOnce(
      page([
        show('ours'),
        show('elsewhere', { _embedded: { venues: [{ id: 'other' }] } }),
        show('nowhere', { _embedded: {} }),
      ]),
    );
    expect((await read()).events.map((event) => event.ticketUrl)).toEqual([
      'https://www.ticketmaster.com/event/ours',
    ]);
  });

  it('leaves out drink deals, and a pass whose first night is listed', async () => {
    const act = (name: string) => ({
      _embedded: { venues: [{ id: SUMMIT }], attractions: [{ name }] },
    });
    fetchMock.mockResolvedValueOnce(
      page([
        show('night', act('Dark Star Orchestra')),
        show('pass', {
          name: 'Dark Star Orchestra: 2-DAY Ticket',
          ...act('Dark Star Orchestra'),
        }),
        show('soda', {
          name: 'Bottomless Soda - Midrift - Not a Concert Ticket',
          ...act('Live Nation Bottomless Soda'),
        }),
        show('other-weekend', {
          name: 'Dark Star Orchestra Weekend Passes',
          ...act('Dark Star Orchestra'),
          dates: { start: { localDate: '2027-06-04' } },
        }),
        show('canceled-night', {
          ...act('Fest'),
          dates: {
            start: { localDate: '2027-03-05' },
            status: { code: 'canceled' },
          },
        }),
        show('only-a-pass', { name: 'Some Fest 3 Day Pass', ...act('Fest') }),
      ]),
    );
    expect((await read()).events.map((event) => event.ticketUrl)).toEqual([
      'https://www.ticketmaster.com/event/night',
      'https://www.ticketmaster.com/event/other-weekend',
      'https://www.ticketmaster.com/event/only-a-pass',
    ]);
  });

  it('reads an empty calendar as no shows', async () => {
    fetchMock.mockResolvedValueOnce(page([], { totalPages: 0 }));
    expect((await read()).events).toEqual([]);
  });

  it('walks every page, pacing each, and keeps a repeated show once', async () => {
    const counts = { totalElements: 2, totalPages: 2 };
    fetchMock
      .mockResolvedValueOnce(page([show('a'), show('b')], counts))
      .mockResolvedValueOnce(page([show('b')], counts));

    const { events } = await read({ crawlDelayMs: 4000 });

    expect(events).toHaveLength(2);
    expect(calledUrl(1).searchParams.get('page')).toBe('1');
    expect(vi.mocked(jitter).mock.calls).toEqual([[4000], [4000]]);
  });

  it('reads one page for a probe', async () => {
    fetchMock.mockResolvedValueOnce(
      page([show('a')], { totalElements: 300, totalPages: 2 }),
    );
    expect((await read({ firstPageOnly: true })).events).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  describe('fails instead of returning a short or wrong list', () => {
    it.each<[string, () => Response, RegExp]>([
      [
        'fewer events than it counted',
        () => page([show('a')], { totalElements: 2 }),
        /listed 2 events but returned 1/,
      ],
      [
        'a changed shape',
        () => Response.json({ events: [] }),
        /expected shape/,
      ],
      ['a page that is not JSON', () => new Response('<html>'), /not JSON/],
    ])('on %s', async (_label, respond, message) => {
      fetchMock.mockResolvedValueOnce(respond());
      await expect(read()).rejects.toThrow(message);
    });

    it('on a repeat that hides a show between two pages', async () => {
      const counts = { totalElements: 3, totalPages: 2 };
      fetchMock
        .mockResolvedValueOnce(page([show('a'), show('b')], counts))
        .mockResolvedValueOnce(page([show('b')], counts));
      await expect(read()).rejects.toThrow(/listed 3 events but returned 2/);
    });

    it('on a calendar past the page cap', async () => {
      fetchMock.mockImplementation(async () =>
        page([show('a')], { totalElements: 1200, totalPages: 6 }),
      );
      await expect(read()).rejects.toThrow(/listed 1200 events/);
      expect(fetchMock).toHaveBeenCalledTimes(5);
    });
  });

  it.each([401, 403, 429, 500, 302])(
    'reports HTTP %i without the key',
    async (status) => {
      fetchMock.mockResolvedValueOnce(new Response(null, { status }));
      const fetchLog = new FetchLog();

      const error: unknown = await read({ fetchLog }).catch(
        (err: unknown) => err,
      );

      expect(error).toBeInstanceOf(CrawlFetchError);
      expect(error).toMatchObject({ httpStatus: status });
      expect(String(error)).not.toContain(KEY);
      expect(JSON.stringify(fetchLog)).toContain('app.ticketmaster.com');
      expect(JSON.stringify(fetchLog)).not.toContain(KEY);
    },
  );

  it('follows no redirect, which could carry the key elsewhere', async () => {
    fetchMock.mockResolvedValueOnce(page([]));
    await read();
    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({ redirect: 'manual' });
  });

  it('makes no call when robots.txt disallows the endpoint', async () => {
    vi.mocked(robots.isAllowedOrSkip).mockResolvedValue(false);
    await expect(read()).rejects.toThrow(/robots\.txt disallows/);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
