// Plot venue-site adapter.
//
// Hi-Dive's site is built with Plot (builtwithplot.com). Its /events/ page
// draws only the first 24 shows and puts the rest behind "Next", so reading
// the page stored every later show as missing and hid it. The page fills
// itself from the site's own listing endpoint, which this adapter reads page
// by page. It is on the venue's domain, so the venue's robots.txt covers it.
//
// Verified 2026-12-23 against hi-dive.com:
//   GET /api/plot/v1/listings?currentpage=1&listingsPerPage=24
// returns a bare array, and every entry repeats `maxPages`.
//
// Two fields need care. `image` is signed for a day, but the same file loads
// with no query string, so the signature is dropped before it is stored.
// `doors` repeats the start time and the site itself does not show it
// (`doorsFormat` is false), so it is not read.

import { z } from 'zod';
import type { Venue } from '@concert-crawl/db';
import { createLogger } from '@concert-crawl/logger';
import { CRAWLER_USER_AGENT } from '@concert-crawl/types';
import type { NormalizedEvent } from '../../types.js';
import type { FetchLog } from '../fetch-log.js';
import { CrawlFetchError } from '../fetcher.js';
import { stripDescriptionHtml } from '../strip-description-html.js';
import { CrawlSkipError, isAllowedOrSkip } from '../robots.js';
import {
  type ChainBudget,
  fetchFollowingRobots,
  RobotsDisallowedError,
  type RobotsFetchResult,
} from '../robots-fetch.js';
import { createDeadline } from './deadline.js';
import { jitter } from './jitter.js';
import {
  isBudgetBreach,
  type Pacing,
  pacedChainOptions,
} from './paced-fetch.js';
import type {
  PlatformFetcher,
  PlatformFetchOptions,
  PlatformFetchResult,
  ProbeRequests,
} from './index.js';

const logger = createLogger('plot-fetcher');

/**
 * The venue sites known to run on Plot. Keyed on the site rather than a
 * `venues.platform` value, because the endpoint is part of the site itself:
 * there is no account or venue id to configure.
 */
const PLOT_HOSTS: ReadonlySet<string> = new Set(['hi-dive.com']);

/** The page size the site itself asks for. */
const LISTINGS_PER_PAGE = 24;

// Guard against a runaway `maxPages`. 10 pages is 240 upcoming shows.
const MAX_PAGES = 10;

const PlotListingSchema = z
  .object({
    id: z.number(),
    title: z.string(),
    // "YYYYMMDD", the venue's local date.
    day: z.string(),
    // "7pm", "7:30pm".
    startTime: z.string().nullish().or(z.literal(false)),
    maxPages: z.number().int().positive(),
    permalink: z.string(),
    hasTickets: z.boolean().optional(),
    ticket: z
      .object({ link: z.string().nullish().or(z.literal(false)) })
      .passthrough()
      .nullish(),
    description: z.string().nullish(),
    image: z.string().nullish().or(z.literal(false)),
    lineup: z
      .object({
        standard: z
          .array(z.object({ title: z.string() }).passthrough())
          .optional(),
      })
      .passthrough()
      .nullish(),
  })
  .passthrough();

const PlotPageSchema = z.array(PlotListingSchema);

export type PlotListing = z.infer<typeof PlotListingSchema>;

// Extends CrawlFetchError so crawl.ts reads a 403 or 429 here as a block.
export class PlotFetchError extends CrawlFetchError {
  constructor(
    httpStatus: number,
    public readonly url: string,
    message: string,
  ) {
    super(httpStatus, message);
    this.name = 'PlotFetchError';
  }
}

/** "20270404" to "2027-04-04", or null when it is not a real date. */
export function parsePlotDay(day: string): string | null {
  const match = /^(\d{4})(\d{2})(\d{2})$/.exec(day);
  if (!match) return null;
  const iso = `${match[1]}-${match[2]}-${match[3]}`;
  const date = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(iso)
    ? iso
    : null;
}

/** "7pm" or "7:30pm" to "19:00" or "19:30", or undefined. */
export function parsePlotTime(
  time: string | false | null | undefined,
): string | undefined {
  const match = /^(\d{1,2})(?::([0-5]\d))?\s*(am|pm)$/i.exec(
    (time || '').trim(),
  );
  if (!match) return undefined;
  const hour = Number(match[1]);
  if (hour < 1 || hour > 12) return undefined;
  const evening = match[3]?.toLowerCase() === 'pm' ? 12 : 0;
  return `${String((hour % 12) + evening).padStart(2, '0')}:${match[2] ?? '00'}`;
}

/** The poster without its expiring signature, or undefined. */
function posterUrl(
  image: string | false | null | undefined,
): string | undefined {
  if (!image || !URL.canParse(image)) return undefined;
  const { protocol, origin, pathname } = new URL(image);
  return protocol === 'https:' ? `${origin}${pathname}` : undefined;
}

function httpUrl(link: string | false | null | undefined): string | undefined {
  return link && /^https?:\/\//i.test(link) ? link : undefined;
}

function normalize(
  listing: PlotListing,
  venueCalendarUrl: string,
): NormalizedEvent | null {
  const title = stripDescriptionHtml(listing.title).trim();
  const date = parsePlotDay(listing.day);
  if (!title || date === null) {
    logger.warn(
      { listingId: listing.id, day: listing.day, venueCalendarUrl },
      'plot: skipping a listing with no title or an invalid date',
    );
    return null;
  }
  // The venue's own billing order: the first act headlines, the rest open.
  const acts = (listing.lineup?.standard ?? [])
    .map((act) => stripDescriptionHtml(act.title).trim())
    .filter((name) => name.length > 0);
  const showTime = parsePlotTime(listing.startTime);
  const ticketUrl = listing.hasTickets
    ? httpUrl(listing.ticket?.link)
    : undefined;
  const imageUrl = posterUrl(listing.image);
  const description = stripDescriptionHtml(listing.description ?? '').trim();
  return {
    title,
    rawTitle: title,
    artist: acts[0] ?? title,
    observedPerformers: acts.slice(0, 1),
    observedSupportingArtists: acts.slice(1),
    date,
    ...(showTime !== undefined ? { showTime } : {}),
    ...(ticketUrl !== undefined ? { ticketUrl } : {}),
    ...(imageUrl !== undefined ? { imageUrl } : {}),
    ...(description ? { description } : {}),
    eventUrl: listing.permalink,
    sourceUrl: venueCalendarUrl,
    confidence: 1.0,
  };
}

async function fetchListings(
  url: string,
  pacing: Pacing,
  timeoutMs: number | undefined,
  budget: ChainBudget | undefined,
  landed: string[],
  fetchLog: FetchLog | undefined,
): Promise<PlotListing[]> {
  let fetched: RobotsFetchResult;
  try {
    fetched = await fetchFollowingRobots(url, {
      ...pacedChainOptions(pacing, timeoutMs, budget),
      headers: { Accept: 'application/json' },
    });
  } catch (err) {
    if (err instanceof RobotsDisallowedError) {
      throw new PlotFetchError(
        0,
        url,
        `Plot fetch for ${url} redirected to ${err.url}, which robots.txt disallows`,
      );
    }
    if (!(err instanceof CrawlSkipError) && !isBudgetBreach(err, budget)) {
      fetchLog?.record({ url, mode: 'api' });
    }
    throw err;
  }
  const { response, finalUrl } = fetched;
  const seen = { url, finalUrl, httpStatus: response.status } as const;
  if (!response.ok) {
    fetchLog?.record({ ...seen, mode: 'api' });
    throw new PlotFetchError(
      response.status,
      url,
      `Plot fetch failed: HTTP ${response.status} for ${url}`,
    );
  }
  landed.push(finalUrl);
  const body = await response.text();
  fetchLog?.record({ ...seen, mode: 'api', body });

  let raw: unknown;
  try {
    raw = JSON.parse(body);
  } catch (err) {
    logger.warn({ url, err }, 'plot: the listing response was not JSON');
    throw new PlotFetchError(0, url, `Plot response was not JSON for ${url}`);
  }
  const parsed = PlotPageSchema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new PlotFetchError(
      0,
      url,
      `Plot response did not match the expected shape for ${url}: ${issue?.path.join('.')} ${issue?.message}`,
    );
  }
  return parsed.data;
}

async function plotFetch(
  venue: Venue,
  opts: PlatformFetchOptions,
): Promise<PlatformFetchResult> {
  const { origin } = new URL(venue.websiteUrl);
  const pageUrl = (page: number): string =>
    `${origin}/api/plot/v1/listings?currentpage=${page}&listingsPerPage=${LISTINGS_PER_PAGE}`;
  const sourceUrl = pageUrl(1);
  const startedAt = Date.now();
  const deadline = createDeadline(opts);

  const pageCap = opts.firstPageOnly ? 1 : MAX_PAGES;
  const readUrls: string[] = [];
  // Keyed by id: a show added between two page reads pushes one onto both.
  const byId = new Map<number, PlotListing>();
  let totalPages = 1;
  let pagesFetched = 0;

  // A partial list would mark every show we did not reach as missing, so a
  // walk that cannot be completed fails the run instead of returning.
  for (let page = 1; page <= Math.min(totalPages, pageCap); page += 1) {
    const url = pageUrl(page);
    // crawl.ts gates on venue.websiteUrl, which is a different path, and
    // robots.txt rules can match a query string, so every page is checked.
    // robots.txt is cached per host: this is one extra request for the run.
    if (
      !(await isAllowedOrSkip(url, CRAWLER_USER_AGENT, {
        onRedirect: opts.guard,
      }))
    ) {
      throw new PlotFetchError(0, url, `robots.txt disallows ${url}`);
    }
    await deadline.wait(jitter(opts.crawlDelayMs));
    const listings = await deadline.run(`page-${page}`, (timeoutMs, budget) =>
      fetchListings(url, opts, timeoutMs, budget, readUrls, opts.fetchLog),
    );
    const knownBefore = byId.size;
    for (const listing of listings) byId.set(listing.id, listing);
    if (page > 1 && byId.size === knownBefore) {
      throw new PlotFetchError(
        0,
        url,
        `Plot page ${page} of ${totalPages} had no new shows for ${url}`,
      );
    }
    pagesFetched += 1;
    totalPages = Math.max(totalPages, listings[0]?.maxPages ?? 1);
    if (!opts.firstPageOnly && totalPages > MAX_PAGES) {
      throw new PlotFetchError(
        0,
        url,
        `Plot lists ${totalPages} pages, more than the ${MAX_PAGES} we read, for ${url}`,
      );
    }
    await opts.onPageProgress?.(pagesFetched, Math.min(totalPages, pageCap));
  }

  const events: NormalizedEvent[] = [];
  for (const listing of byId.values()) {
    const normalized = normalize(listing, venue.websiteUrl);
    if (normalized) events.push(normalized);
  }

  return {
    events,
    sourceUrl,
    readUrls,
    meta: {
      fetchLatencyMs: Date.now() - startedAt,
      totalPages,
      pagesFetched,
      listingsRead: byId.size,
      eventsAfterNormalization: events.length,
    },
  };
}

/** A probe reads page 1 only, and that request may follow redirects. */
export const PLOT_PROBE_REQUESTS: ProbeRequests = {
  paced: 1,
  followsRedirects: true,
};

export const plotFetcher: PlatformFetcher = {
  source: 'plot',
  maxRequests: MAX_PAGES,
  canHandle(venue) {
    // A venue an admin pointed at a feed, or set to a fixed reader, keeps it.
    if (venue.platform || venue.apiProvider || venue.extractionStrategy) {
      return false;
    }
    if (!URL.canParse(venue.websiteUrl)) return false;
    const { hostname } = new URL(venue.websiteUrl);
    return PLOT_HOSTS.has(hostname.replace(/^www\./, ''));
  },
  fetch: plotFetch,
};
