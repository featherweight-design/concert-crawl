// Ticketmaster Discovery API adapter.
//
// Marquis, Fillmore, Summit and The Junkyard have answered HTTP 429 to our
// robots.txt read every night since 2026-11-26, so their sites are not
// crawled. They sell through Ticketmaster, whose Discovery API lists the same
// shows under a key HughDawg registered. Hugh lifted the earlier rule against
// ticketing-vendor APIs for these venues on 2026-12-23.
//
// Ball Arena, whose site still answers us, was added on 2026-12-24.
//
// Terms this adapter keeps to (https://developer.ticketmaster.com/support/terms-of-use/):
//   - a few calls a night, against a quota of 5,000 a day;
//   - each show links to its Ticketmaster page;
//   - responses are not kept: the fetch log gets the status, never the body;
//   - the terms bar earning revenue from the API, so revisit this adapter
//     before the app charges for anything.
//
// The key travels in the query string, the only place the API reads it, so no
// URL that leaves this file carries it: logs, errors and run rows get
// `publicUrl`.
//
// API reference: https://developer.ticketmaster.com/products-and-docs/apis/discovery-api/v2/

import { z } from 'zod';
import type { Venue } from '@concert-crawl/db';
import { createLogger } from '@concert-crawl/logger';
import { CRAWLER_USER_AGENT } from '@concert-crawl/types';
import type { NormalizedEvent } from '../../types.js';
import type { FetchLog } from '../fetch-log.js';
import { CrawlFetchError } from '../fetcher.js';
import { isAllowedOrSkip } from '../robots.js';
import { createDeadline } from './deadline.js';
import { jitter } from './jitter.js';
import type {
  PlatformFetcher,
  PlatformFetchOptions,
  PlatformFetchResult,
  ProbeRequests,
} from './index.js';

const logger = createLogger('ticketmaster-fetcher');

const ENDPOINT = 'https://app.ticketmaster.com/discovery/v2/events.json';

/**
 * The Discovery venue ids behind each venue site, by host. The first id of
 * Marquis and Fillmore is also their stored `platformVenueId`; all are from
 * the venue links on livenation.com (read 2026-12-23). Summit's second id is
 * its smaller Moon Room, which its own site lists on the same calendar.
 */
const VENUE_IDS_BY_HOST: ReadonlyMap<string, readonly string[]> = new Map([
  ['marquisdenver.com', ['KovZpZAJeFkA']],
  ['fillmoredenver.com', ['KovZpZAE6eJA']],
  ['summitdenver.com', ['KovZpZAFFt1A', 'KovZ917AQXY']],
  ['thejunkyard.com', ['KovZ917AI2V']],
  // Hugh chose this on 2026-12-23, so the venue doesn't depend on its site.
  ['ballarena.com', ['KovZpZAFaJeA']],
]);

/** The API's largest page. */
const PAGE_SIZE = 200;

// The API refuses to page past 1,000 results.
const MAX_PAGES = 5;

const TicketmasterEventSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    url: z.string().optional(),
    images: z
      .array(
        z
          .object({
            url: z.string(),
            width: z.number().optional(),
            // A stock picture the API fills in when a show has none.
            fallback: z.boolean().optional(),
          })
          .passthrough(),
      )
      .optional(),
    dates: z
      .object({
        // The venue's local date and time, so no conversion is needed.
        start: z
          .object({
            localDate: z.string().optional(),
            localTime: z.string().optional(),
            dateTBD: z.boolean().optional(),
            dateTBA: z.boolean().optional(),
            timeTBA: z.boolean().optional(),
            noSpecificTime: z.boolean().optional(),
          })
          .passthrough(),
        status: z.object({ code: z.string() }).passthrough().optional(),
      })
      .passthrough(),
    classifications: z
      .array(
        z
          .object({
            primary: z.boolean().optional(),
            // Music, Sports, Arts & Theatre, Film, Miscellaneous, Undefined.
            segment: z
              .object({ name: z.string().optional() })
              .passthrough()
              .optional(),
          })
          .passthrough(),
      )
      .optional(),
    _embedded: z
      .object({
        venues: z
          .array(
            z
              .object({ id: z.string(), name: z.string().optional() })
              .passthrough(),
          )
          .optional(),
        // In billing order.
        attractions: z
          .array(z.object({ name: z.string().optional() }).passthrough())
          .optional(),
      })
      .passthrough()
      .optional(),
  })
  .passthrough();

const TicketmasterPageSchema = z
  .object({
    // Absent when nothing matches.
    _embedded: z
      .object({ events: z.array(TicketmasterEventSchema).optional() })
      .passthrough()
      .optional(),
    page: z
      .object({ totalElements: z.number(), totalPages: z.number() })
      .passthrough(),
  })
  .passthrough();

export type TicketmasterEvent = z.infer<typeof TicketmasterEventSchema>;
type TicketmasterPage = z.infer<typeof TicketmasterPageSchema>;

// Extends CrawlFetchError so crawl.ts reads a 403 or 429 here as a block.
export class TicketmasterFetchError extends CrawlFetchError {
  constructor(httpStatus: number, message: string) {
    super(httpStatus, message);
    this.name = 'TicketmasterFetchError';
  }
}

const apiKey = (): string => process.env['TICKETMASTER_API_KEY']?.trim() ?? '';

const venueIdsFor = (venue: Venue): readonly string[] => {
  if (!URL.canParse(venue.websiteUrl)) return [];
  const { hostname } = new URL(venue.websiteUrl);
  return VENUE_IDS_BY_HOST.get(hostname.replace(/^www\./, '')) ?? [];
};

/** The request without its key: the only form that is logged or thrown. */
const publicUrl = (venueIds: readonly string[], page: number): string =>
  `${ENDPOINT}?${new URLSearchParams({
    venueId: venueIds.join(','),
    size: String(PAGE_SIZE),
    page: String(page),
    sort: 'date,asc',
    locale: '*',
  }).toString()}`;

// Off the calendar on its listed date. A rescheduled show keeps its new date.
const DROPPED_STATUS_CODES = new Set(['canceled', 'cancelled', 'postponed']);

const posterUrl = (images: TicketmasterEvent['images']): string | undefined => {
  let best: { url: string; width: number } | undefined;
  for (const { url, width = 0, fallback } of images ?? []) {
    if (fallback) continue;
    if (best === undefined || width > best.width) best = { url, width };
  }
  return best?.url;
};

// What Ticketmaster files the event under: its primary class, else the first.
function segmentOf(event: TicketmasterEvent): string | undefined {
  const all = event.classifications ?? [];
  return (all.find((item) => item.primary) ?? all[0])?.segment?.name;
}

// Games are never concerts. Comedy, theater and the rest mostly are not
// either, but an orchestra or a film score can be filed there, so those are
// hidden and an admin is asked. An unclassified event shows, and is asked too.
function concertFlags(
  segment: string | undefined,
): Pick<NormalizedEvent, 'isConcert' | 'reviewNeeded'> {
  if (segment === 'Music') return { isConcert: true };
  if (segment === 'Sports') return { isConcert: false };
  if (segment === undefined || segment === 'Undefined') {
    return { reviewNeeded: true };
  }
  return { isConcert: false, reviewNeeded: true };
}

function normalize(
  event: TicketmasterEvent,
  venueCalendarUrl: string,
): NormalizedEvent | null {
  const { start, status } = event.dates;
  if (status !== undefined && DROPPED_STATUS_CODES.has(status.code)) {
    return null;
  }
  const title = event.name.trim();
  const date = start.localDate;
  if (
    title === '' ||
    start.dateTBA ||
    start.dateTBD ||
    date === undefined ||
    !/^\d{4}-\d{2}-\d{2}$/.test(date)
  ) {
    logger.warn(
      { eventId: event.id, localDate: date },
      'ticketmaster: skipping an event with no title or no set date',
    );
    return null;
  }
  // The first act headlines and the rest open, as the Live Nation adapter
  // reads the same data. An event with no acts keeps its name for display,
  // which is not an observation of a performer.
  const acts = (event._embedded?.attractions ?? [])
    .map((act) => act.name?.trim() ?? '')
    .filter((name) => name !== '');
  const segment = segmentOf(event);
  // A team is not an act, so a game goes by its name ("Denver Nuggets vs.
  // Indiana Pacers"), as the rows Ball Arena's own site gave us do.
  const billed = segment === 'Sports' ? [] : acts;
  const showTime =
    start.timeTBA || start.noSpecificTime ? undefined : start.localTime;
  const imageUrl = posterUrl(event.images);
  return {
    title,
    rawTitle: title,
    artist: billed[0] ?? title,
    observedPerformers: billed.slice(0, 1),
    observedSupportingArtists: billed.slice(1),
    date,
    ...(showTime !== undefined && /^\d{2}:\d{2}(:\d{2})?$/.test(showTime)
      ? { showTime }
      : {}),
    ...(event.url !== undefined
      ? { ticketUrl: event.url, eventUrl: event.url }
      : {}),
    ...(imageUrl !== undefined ? { imageUrl } : {}),
    sourceUrl: venueCalendarUrl,
    confidence: 1.0,
    ...concertFlags(segment),
  };
}

// The API's venue filter also returns some listings filed under another venue
// id (seen on Summit, 2026-12-23), so each one is checked. Were the filter
// ignored outright, the count would pass the page cap and fail the run.
function isAtVenue(
  event: TicketmasterEvent,
  venueIds: readonly string[],
): boolean {
  const places = event._embedded?.venues ?? [];
  if (places.some((place) => venueIds.includes(place.id))) return true;
  logger.warn(
    {
      eventId: event.id,
      name: event.name,
      localDate: event.dates.start.localDate,
      url: event.url,
      places: places.map(({ id, name }) => ({ id, name })),
    },
    'ticketmaster: skipping an event filed under another venue',
  );
  return false;
}

// Titles of things that are not a show at all: a drink deal ("Not a Concert
// Ticket"), better seats for a show with its own listing ("Club Level Seating:
// Nickelback"), and a walk around the building ("KSE Venue Ball Arena Tours").
const ADD_ON_TITLES = [
  /\bnot a concert ticket\b/i,
  /^club level seating\b/i,
  /^KSE venue\b.*\btours?$/i,
];

// Things sold beside a show, listed as events of their own: the titles above,
// and a pass covering several nights. A pass is left out only when its first
// night is listed too, so a run sold only as a pass still shows.
function isAddOn(
  event: TicketmasterEvent,
  kept: readonly TicketmasterEvent[],
): boolean {
  const title = event.name.trim();
  if (ADD_ON_TITLES.some((pattern) => pattern.test(title))) return true;
  if (!isPass(event)) return false;
  const act = event._embedded?.attractions?.[0]?.name;
  return (
    act !== undefined &&
    kept.some(
      (other) =>
        !isPass(other) &&
        other.dates.start.localDate === event.dates.start.localDate &&
        other._embedded?.attractions?.[0]?.name === act,
    )
  );
}

const isPass = (event: TicketmasterEvent): boolean =>
  /\bpass(es)?\b|\b\d+[- ]day tickets?\b/i.test(event.name);

async function fetchPage(
  url: string,
  key: string,
  timeoutMs: number | undefined,
  fetchLog: FetchLog | undefined,
): Promise<TicketmasterPage> {
  let response: Response;
  try {
    response = await fetch(`${url}&apikey=${encodeURIComponent(key)}`, {
      headers: { Accept: 'application/json', 'User-Agent': CRAWLER_USER_AGENT },
      // A redirect could carry the key to another host, so none is followed:
      // it surfaces as a non-OK response below.
      redirect: 'manual',
      ...(timeoutMs !== undefined
        ? { signal: AbortSignal.timeout(timeoutMs) }
        : {}),
    });
  } catch (err) {
    fetchLog?.record({ url, mode: 'api' });
    throw err;
  }
  fetchLog?.record({ url, httpStatus: response.status, mode: 'api' });
  if (!response.ok) {
    throw new TicketmasterFetchError(
      response.status,
      response.status === 401
        ? 'Ticketmaster refused the key: check TICKETMASTER_API_KEY'
        : `Ticketmaster fetch failed: HTTP ${response.status} for ${url}`,
    );
  }
  let raw: unknown;
  try {
    raw = await response.json();
  } catch (err) {
    logger.warn({ url, err }, 'ticketmaster: the response was not JSON');
    throw new TicketmasterFetchError(
      0,
      `Ticketmaster response was not JSON for ${url}`,
    );
  }
  const parsed = TicketmasterPageSchema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new TicketmasterFetchError(
      0,
      `Ticketmaster response did not match the expected shape for ${url}: ${issue?.path.join('.')} ${issue?.message}`,
    );
  }
  return parsed.data;
}

async function ticketmasterFetch(
  venue: Venue,
  opts: PlatformFetchOptions,
): Promise<PlatformFetchResult> {
  const venueIds = venueIdsFor(venue);
  const key = apiKey();
  if (venueIds.length === 0 || key === '') {
    // canHandle() should have caught this; be defensive.
    throw new TicketmasterFetchError(
      0,
      `Venue ${venue.id} has no Ticketmaster venue id, or no key is set`,
    );
  }
  const startedAt = Date.now();
  const deadline = createDeadline(opts);
  if (!(await isAllowedOrSkip(ENDPOINT, CRAWLER_USER_AGENT))) {
    throw new TicketmasterFetchError(0, `robots.txt disallows ${ENDPOINT}`);
  }

  const pageCap = opts.firstPageOnly ? 1 : MAX_PAGES;
  // Keyed by id: a show added between two page reads pushes one onto both.
  const byId = new Map<string, TicketmasterEvent>();
  let totalPages = 1;
  let totalElements = 0;
  let pagesFetched = 0;

  for (let page = 0; page < Math.min(totalPages, pageCap); page += 1) {
    const url = publicUrl(venueIds, page);
    await deadline.wait(jitter(opts.crawlDelayMs));
    const result = await deadline.run(`page-${page + 1}`, (timeoutMs) =>
      fetchPage(url, key, timeoutMs, opts.fetchLog),
    );
    const events = result._embedded?.events ?? [];
    for (const event of events) byId.set(event.id, event);
    pagesFetched += 1;
    totalElements = result.page.totalElements;
    totalPages = Math.max(totalPages, result.page.totalPages);
    await opts.onPageProgress?.(pagesFetched, Math.min(totalPages, pageCap));
  }

  // A short list would mark every show it lacks as missing, so it fails the
  // run instead. Distinct shows are counted: a repeat across two pages can
  // hide one that slipped between them.
  if (!opts.firstPageOnly && byId.size < totalElements) {
    throw new TicketmasterFetchError(
      0,
      `Ticketmaster listed ${totalElements} events but returned ${byId.size} for ${publicUrl(venueIds, 0)}`,
    );
  }

  const shows: { event: TicketmasterEvent; normalized: NormalizedEvent }[] = [];
  for (const event of byId.values()) {
    if (!isAtVenue(event, venueIds)) continue;
    const normalized = normalize(event, venue.websiteUrl);
    if (normalized) shows.push({ event, normalized });
  }
  // Against the shows that are kept, so a pass outlives a canceled first night.
  const kept = shows.map(({ event }) => event);
  // Two listings for one night become one show, and the first one wins. A
  // concert goes before a suite or parking listed under the same act, which
  // would hide it.
  const events = shows
    .filter(({ event }) => !isAddOn(event, kept))
    .map(({ normalized }) => normalized)
    .sort(
      (left, right) =>
        Number(left.isConcert === false) - Number(right.isConcert === false),
    );

  return {
    events,
    sourceUrl: ENDPOINT,
    meta: {
      fetchLatencyMs: Date.now() - startedAt,
      totalElements,
      totalPages,
      pagesFetched,
      eventsAfterNormalization: events.length,
    },
  };
}

/** A probe reads the first page only, and no redirect is followed. */
export const TICKETMASTER_PROBE_REQUESTS: ProbeRequests = {
  paced: 1,
  followsRedirects: false,
};

export const ticketmasterFetcher: PlatformFetcher = {
  source: 'ticketmaster',
  maxRequests: MAX_PAGES,
  requestsOnly: ENDPOINT,
  canHandle(venue) {
    // Without a key the venue keeps its old reader. A reader forced by hand,
    // or another seller's feed, also wins.
    if (apiKey() === '' || venue.extractionStrategy || venue.apiProvider) {
      return false;
    }
    if (venue.platform && venue.platform !== 'livenation') return false;
    return venueIdsFor(venue).length > 0;
  },
  fetch: ticketmasterFetch,
};
