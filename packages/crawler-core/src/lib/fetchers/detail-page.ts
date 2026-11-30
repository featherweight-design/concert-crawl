// Detail-page-following platform adapter (#1295).
//
// Some venues publish a calendar index that carries no per-event structured
// data at all — the index is a wall of links, and the schema.org `Event`
// JSON-LD lives one hop away on each event's own detail page. The
// HTML → JSON-LD → LLM cascade never makes that hop: `crawlVenue()` fetches
// `venue.websiteUrl` once and extracts from that single document, so these
// venues look empty even though every field we need is published.
//
// The Black Box (Denver, ~250 cap) is the venue that motivated this. Its
// index at https://events.blackboxdenver.co/ emits only a `WebSite` JSON-LD
// block, while each /e/<slug> detail page emits exactly one `MusicEvent`
// with name, url, startDate (tz-offset-bearing), location and description.
//
// ⚠️ This adapter is deliberately a pure fetch + JSON-LD parse. It never
// calls the LLM extractor, and it must not be changed to. The Black Box's
// robots.txt names `ClaudeBot` / `Claude-Web` under a `Disallow: /` group
// and sets `DisallowAITraining: /`; it allows our own honest
// `ConcertCrawl/1.0` agent under `User-agent: *`. Routing these pages
// through Claude would put us on the wrong side of a rule the site states
// explicitly. Structured data, fetched as ourselves, is the only path here.

import type { Venue } from '@concert-crawl/db';
import { createLogger } from '@concert-crawl/logger';
import { CRAWLER_USER_AGENT } from '@concert-crawl/types';
import type { NormalizedEvent } from '../../types.js';
import type { FetchLog } from '../fetch-log.js';
import { extractJsonLd } from '../extractors/json-ld.js';
import { CrawlSkipError, isAllowed, isAllowedOrSkip } from '../robots.js';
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

const logger = createLogger('detail-page-fetcher');

/**
 * Ceiling on how many detail pages one run will visit.
 *
 * The Black Box lists 35 upcoming events today, and a ~250-cap club running
 * four nights a week is at the busy end of what this adapter is for. 60
 * leaves ample headroom for a venue that books further out or adds a second
 * room, while still bounding a runaway link-discovery result — the failure
 * mode we care about is a heuristic that starts claiming every page on a
 * site, and a hard cap is what keeps that from becoming a hammering.
 */
export const MAX_DETAIL_PAGES = 60;

/**
 * How many individual detail-page HTTP failures a run tolerates before it
 * gives up.
 *
 * Not zero: one 404 from a show pulled mid-crawl should not cost us the
 * other 34 events. Not unbounded either — crawl.ts's stale-event pass reads
 * a missing event as a show that was taken down, so a run that quietly
 * dropped half its pages would mark real upcoming shows missing. Three is
 * "a page or two moved", anything more is "the site changed or is sick".
 */
const MAX_DETAIL_FAILURES = 3;

// File extensions that are never an event detail page. Cheap pre-filter so
// a stylesheet or favicon link never costs a request against the budget.
const NON_PAGE_EXTENSION =
  /\.(?:css|js|mjs|json|xml|txt|ico|png|jpe?g|gif|svg|webp|avif|pdf|zip|mp3|mp4|woff2?|ttf|eot)$/i;

export class DetailPageFetchError extends Error {
  constructor(
    public readonly httpStatus: number,
    public readonly url: string,
    message: string,
  ) {
    super(message);
    this.name = 'DetailPageFetchError';
  }
}

async function fetchText(
  url: string,
  pacing: Pacing,
  timeoutMs?: number,
  budget?: ChainBudget,
  fetchLog?: FetchLog,
): Promise<string> {
  return (await fetchTextLanded(url, pacing, timeoutMs, budget, fetchLog)).html;
}

// Like fetchText, but also returns the URL the body actually came from after
// redirects, which is the page's provenance for the AI gate in crawl.ts.
// Redirects are followed hop by hop through `fetchFollowingRobots`: each hop
// must stay on the starting origin and clear robots.txt and its pacing
// before we request it, so no intermediate page is fetched unchecked.
async function fetchTextLanded(
  url: string,
  pacing: Pacing,
  timeoutMs?: number,
  budget?: ChainBudget,
  fetchLog?: FetchLog,
): Promise<{ html: string; landedUrl: string }> {
  const origin = new URL(url).origin;
  let fetched: RobotsFetchResult;
  try {
    fetched = await fetchFollowingRobots(url, {
      ...pacedChainOptions(pacing, timeoutMs, budget),
      onRedirect: (_from, to) => {
        if (new URL(to).origin !== origin) {
          throw new DetailPageFetchError(
            0,
            url,
            `Detail-page fetch for ${url} redirected off-origin to ${to}`,
          );
        }
      },
    });
  } catch (err) {
    // A request that threw before any response (a timeout, a reset) is the
    // page that explains the run. One robots.txt or our own origin rule
    // declined was never requested, so it is not a failed page, and a budget
    // that ran out (in a hop's pacing wait, say) is the deadline breach
    // `deadline.run` reports, not a failed page either.
    if (
      !(err instanceof RobotsDisallowedError) &&
      !(err instanceof CrawlSkipError) &&
      !(err instanceof DetailPageFetchError) &&
      !isBudgetBreach(err, budget)
    ) {
      fetchLog?.record({ url, mode: 'http' });
    }
    if (err instanceof RobotsDisallowedError) {
      throw new DetailPageFetchError(
        0,
        url,
        `Detail-page fetch for ${url} redirected to ${err.url}, which robots.txt disallows`,
      );
    }
    throw err;
  }
  const { response, finalUrl } = fetched;
  if (!response.ok) {
    fetchLog?.record({
      url,
      finalUrl,
      httpStatus: response.status,
      mode: 'http',
    });
    throw new DetailPageFetchError(
      response.status,
      url,
      // The admin probe surfaces err.message only, so name the URL that
      // failed — otherwise a bad detail page is indistinguishable from a
      // bad site.
      `Detail-page fetch failed: HTTP ${response.status} for ${url}`,
    );
  }
  const html = await response.text();
  fetchLog?.record({
    url,
    finalUrl,
    httpStatus: response.status,
    mode: 'http',
    body: html,
  });
  return { html, landedUrl: finalUrl };
}

// The listing page loaded but carries nothing to follow: the venue's calendar
// block is gone or moved. Its own class so the run records `calendar_not_found`.
export class CalendarNotFoundError extends DetailPageFetchError {
  constructor(url: string, message: string) {
    super(0, url, message);
    this.name = 'CalendarNotFoundError';
  }
}

/**
 * Canonicalize a candidate URL for comparison + fetching.
 *
 * - resolves relative hrefs against the listing page
 * - drops anything not same-origin with the listing (the Black Box index
 *   links out to eventbrite.com and a CDN; following either would take us
 *   off the venue's own site, which is the one thing this adapter is
 *   allowed to read)
 * - drops the fragment and any query string, so `/e/x?utm=1#top` and `/e/x`
 *   are one candidate rather than three requests
 * - strips a trailing `/tickets` segment. Venues on this shape link the
 *   BUY step from the calendar while publishing the JSON-LD one level up on
 *   the event page itself.
 * - strips a trailing slash so `/e/x/` and `/e/x` dedupe
 *
 * Returns null when the href is unusable (unparseable, cross-origin,
 * non-http scheme such as `mailto:`/`tel:`, or an asset URL).
 */
export function normalizeCandidateUrl(
  href: string,
  listingUrl: string,
): string | null {
  let resolved: URL;
  try {
    resolved = new URL(href, listingUrl);
  } catch (err) {
    logger.debug(
      { href, listingUrl, err },
      'detail-page: skipping an unparseable href',
    );
    return null;
  }
  const listingOrigin = new URL(listingUrl).origin;
  // Covers `mailto:`, `tel:`, `javascript:` and friends implicitly — none of
  // them produce an origin that can match the listing's.
  if (resolved.origin !== listingOrigin) return null;
  if (NON_PAGE_EXTENSION.test(resolved.pathname)) return null;

  let path = resolved.pathname.replace(/\/tickets\/?$/i, '');
  path = path.replace(/\/+$/, '');
  if (path === '') path = '/';
  return `${listingOrigin}${path}`;
}

/**
 * Pull candidate detail-page URLs out of the listing HTML.
 *
 * Deliberately generic — every same-origin anchor is a candidate, with no
 * per-venue path pattern. A `/e/` rule would fit The Black Box and nothing
 * else, and per-venue selectors are a standing non-goal for this crawler.
 * The listing URL itself is excluded (it is the page we just read), and the
 * sitemap intersection in `fetch` plus MAX_DETAIL_PAGES bound what the
 * looseness can cost.
 */
export function extractCandidateUrls(
  html: string,
  listingUrl: string,
): string[] {
  const self = normalizeCandidateUrl(listingUrl, listingUrl);
  const seen = new Set<string>();
  const pattern = /<a\b[^>]*\bhref\s*=\s*["']([^"']+)["']/gi;
  for (const match of html.matchAll(pattern)) {
    const url = normalizeCandidateUrl(match[1]!, listingUrl);
    if (url === null) continue;
    if (url === self) continue;
    seen.add(url);
  }
  return [...seen];
}

/**
 * Whether a normalized candidate looks like one event's own page rather than
 * a site page: at least two path segments (`/e/<slug>`, and `/e/<slug>` is
 * also where a `/tickets` link lands once normalized), where `/about`,
 * `/faq` and `/` have one or none. Only the probe uses it, and only when no
 * sitemap narrowed the listing's links; the full crawl follows every link
 * and lets a page with no Event JSON-LD count as one.
 */
export function isDetailShaped(url: string): boolean {
  return new URL(url).pathname.split('/').filter(Boolean).length >= 2;
}

/**
 * Read the same-origin URLs a sitemap advertises, normalized the same way
 * as listing anchors so the two sets can be intersected.
 */
export function parseSitemapUrls(
  sitemapXml: string,
  listingUrl: string,
): Set<string> {
  const seen = new Set<string>();
  for (const match of sitemapXml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)) {
    const url = normalizeCandidateUrl(match[1]!, listingUrl);
    if (url !== null) seen.add(url);
  }
  return seen;
}

async function detailPageFetch(
  venue: Venue,
  opts: PlatformFetchOptions,
): Promise<PlatformFetchResult> {
  const listingUrl = venue.websiteUrl;
  const origin = new URL(listingUrl).origin;
  const sitemapUrl = `${origin}/sitemap.xml`;
  const startedAt = Date.now();
  const deadline = createDeadline(opts);

  // crawl.ts gates on venue.websiteUrl only, and robots.txt rules are
  // per-path — a site can allow the calendar index and disallow /e/. Every
  // URL we fetch clears the gate on its own. isAllowed() caches robots.txt
  // per domain, so this is one extra request for the whole run.
  if (
    !(await isAllowedOrSkip(listingUrl, CRAWLER_USER_AGENT, {
      onRedirect: opts.guard,
    }))
  ) {
    throw new DetailPageFetchError(
      0,
      listingUrl,
      `robots.txt disallows ${listingUrl}`,
    );
  }

  // The sitemap is an allowlist, not the discovery source. Reading it as the
  // source of candidates looked right until the live data was checked: The
  // Black Box's sitemap carries 74 URLs, and roughly half are events that
  // have already happened — following all of them would spend most of the
  // request budget re-reading the past. Intersecting it with the calendar's
  // own links keeps discovery scoped to what the venue is currently
  // advertising while guaranteeing we only ever request pages the site
  // itself publishes as crawlable. The probe (firstPageOnly) reads it too:
  // it is what keeps the probe's one detail page off a nav link.
  let sitemapUrls = new Set<string>();
  if (
    await isAllowed(sitemapUrl, CRAWLER_USER_AGENT, { onRedirect: opts.guard })
  ) {
    // The sitemap is a request to the venue's own domain like the listing
    // and detail pages after it, so it is paced too. crawl.ts (and the
    // probe) read robots.txt from this origin just before dispatching here.
    // Outside the try: a wait that can't fit the budget is a breach, never
    // a missing sitemap.
    await deadline.wait(jitter(opts.crawlDelayMs));
    try {
      sitemapUrls = parseSitemapUrls(
        await deadline.run('sitemap', (timeoutMs, budget) =>
          fetchText(sitemapUrl, opts, timeoutMs, budget, opts.fetchLog),
        ),
        listingUrl,
      );
    } catch (err) {
      // Optional by design — plenty of venues publish no sitemap, and a
      // missing one must not fail a run that the listing page alone can
      // serve. A budget breach is not optional, though: it means the whole
      // fetch is out of time, so let it propagate. Nor is a skip: robots.txt
      // couldn't be read, so nothing more may be fetched this run.
      if (err instanceof CrawlSkipError) throw err;
      if (err instanceof Error && err.name === 'PlatformFetchDeadlineError') {
        logger.warn(
          { venueId: venue.id, sitemapUrl, err },
          'detail-page: budget exhausted while reading the sitemap',
        );
        throw err;
      }
      logger.debug(
        { venueId: venue.id, sitemapUrl, err },
        'detail-page: no usable sitemap, falling back to listing anchors',
      );
    }
  }

  await deadline.wait(jitter(opts.crawlDelayMs));
  const listingHtml = await deadline.run('listing', (timeoutMs, budget) =>
    fetchText(listingUrl, opts, timeoutMs, budget, opts.fetchLog),
  );
  // The listing is page 1. How many detail pages follow is known only once
  // its links have cleared robots.txt, so the total waits until then.
  await opts.onPageProgress?.(1, null);
  const candidates = extractCandidateUrls(listingHtml, listingUrl);
  if (candidates.length === 0) {
    throw new CalendarNotFoundError(
      listingUrl,
      `Detail-page listing ${listingUrl} contained no same-origin links to follow`,
    );
  }

  const inSitemap = candidates.filter((url) => sitemapUrls.has(url));
  // An empty intersection means the sitemap and the calendar disagree — a
  // stale or partial sitemap. Trusting it then would zero the run, so the
  // anchors win and the disagreement is logged.
  const allowlisted = inSitemap.length > 0 ? inSitemap : candidates;
  if (sitemapUrls.size > 0 && inSitemap.length === 0) {
    logger.warn(
      { venueId: venue.id, sitemapUrl, candidateCount: candidates.length },
      'detail-page: sitemap matched none of the listing links — ignoring it',
    );
  }

  // Checked one at a time and stopped at the cap: a link-heavy listing can
  // yield hundreds of candidates, and only MAX_DETAIL_PAGES of them will ever
  // be fetched. Resolving robots.txt for the rest is wasted work and noise.
  // The probe follows one: enough to show the events come through. With no
  // sitemap to vouch for its links it takes only a detail-shaped one, so it
  // never spends its one request on /about; none means no detail fetch.
  const detailCap = opts.firstPageOnly ? 1 : MAX_DETAIL_PAGES;
  const pool =
    opts.firstPageOnly && inSitemap.length === 0
      ? allowlisted.filter(isDetailShaped)
      : allowlisted;
  const detailUrls: string[] = [];
  let examinedCount = 0;
  let robotsSkippedCount = 0;
  for (const url of pool) {
    if (detailUrls.length >= detailCap) break;
    examinedCount++;
    if (await isAllowed(url, CRAWLER_USER_AGENT, { onRedirect: opts.guard })) {
      detailUrls.push(url);
    } else {
      robotsSkippedCount++;
    }
  }
  if (robotsSkippedCount > 0) {
    logger.warn(
      { venueId: venue.id, robotsSkippedCount, examinedCount, origin },
      'detail-page: robots.txt disallowed some detail pages — skipping them',
    );
  }

  // A probe stops after one page on purpose, which is not truncation.
  const truncatedCount = opts.firstPageOnly
    ? 0
    : allowlisted.length - examinedCount;
  if (truncatedCount > 0) {
    // Worth an alert rather than a debug line: past the cap we are certainly
    // missing events, and the cap is the thing to revisit.
    logger.warn(
      { venueId: venue.id, origin, truncatedCount, cap: MAX_DETAIL_PAGES },
      'detail-page: more candidate pages than the per-run cap — truncating',
    );
  }

  const events: NormalizedEvent[] = [];
  let pagesWithoutEvents = 0;
  let failedPageCount = 0;
  // Listing plus every detail page. A detail page that fails and is skipped
  // still counts as read, so the count reaches the total.
  const pagesTotal = 1 + detailUrls.length;
  let pagesDone = 1;
  // Now the total is known; with no detail page to read, this is the last.
  await opts.onPageProgress?.(pagesDone, pagesTotal);

  for (const detailUrl of detailUrls) {
    // Every detail page is a request to the venue's own domain, so the
    // venue's configured per-domain delay applies to each of them.
    await deadline.wait(jitter(opts.crawlDelayMs));
    let html: string;
    let landedUrl: string;
    try {
      ({ html, landedUrl } = await deadline.run(
        `detail ${detailUrl}`,
        (timeoutMs, budget) =>
          fetchTextLanded(detailUrl, opts, timeoutMs, budget, opts.fetchLog),
      ));
    } catch (err) {
      if (err instanceof Error && err.name === 'PlatformFetchDeadlineError') {
        logger.warn(
          { venueId: venue.id, detailUrl, eventCount: events.length, err },
          'detail-page: budget exhausted partway through the detail pages',
        );
        throw err;
      }
      // A skip means robots.txt couldn't be read: the run stops, unpenalized.
      if (err instanceof CrawlSkipError) throw err;
      // A block or a rate limit is never a per-page problem. Continuing would
      // keep hitting a site that just told us to stop, so it ends the run
      // immediately and surfaces as a blocked venue.
      if (
        err instanceof DetailPageFetchError &&
        (err.httpStatus === 403 || err.httpStatus === 429)
      ) {
        logger.warn(
          { venueId: venue.id, detailUrl, httpStatus: err.httpStatus, err },
          'detail-page: venue blocked or rate-limited us — aborting the run',
        );
        throw err;
      }
      // The probe reads one detail page, so its failure is the answer rather
      // than a page to skip: report it instead of an ok with no events.
      if (opts.firstPageOnly) throw err;
      failedPageCount++;
      if (failedPageCount > MAX_DETAIL_FAILURES) {
        throw new DetailPageFetchError(
          err instanceof DetailPageFetchError ? err.httpStatus : 0,
          detailUrl,
          `Detail-page fetch gave up after ${failedPageCount} failed pages (last: ${
            err instanceof Error ? err.message : String(err)
          })`,
        );
      }
      logger.warn(
        { venueId: venue.id, detailUrl, failedPageCount, err },
        'detail-page: skipping a detail page that failed to fetch',
      );
      pagesDone++;
      await opts.onPageProgress?.(pagesDone, pagesTotal);
      continue;
    }
    pagesDone++;
    await opts.onPageProgress?.(pagesDone, pagesTotal);

    // A page with no Event JSON-LD is simply not an event page. On a generic
    // link crawl that is expected (an about page, a FAQ), so it is counted,
    // not raised.
    // The landed URL, not the link we followed: after a same-origin redirect
    // it is where the text came from, so it is what the AI gate must judge.
    const pageEvents = extractJsonLd(html, landedUrl, venue.timezone);
    if (pageEvents.length === 0) {
      pagesWithoutEvents++;
      continue;
    }
    events.push(...pageEvents);
  }

  return {
    events,
    sourceUrl: listingUrl,
    meta: {
      fetchLatencyMs: Date.now() - startedAt,
      candidateCount: candidates.length,
      sitemapUrlCount: sitemapUrls.size,
      sitemapMatchedCount: inSitemap.length,
      robotsSkippedCount,
      truncatedCount,
      detailPagesFetched: detailUrls.length - failedPageCount,
      pagesWithoutEvents,
      failedPageCount,
      eventsAfterNormalization: events.length,
    },
  };
}

/**
 * A probe reads the sitemap, the listing and at most one detail page, each
 * paced, and any of them can follow redirects hop by hop.
 */
export const DETAIL_PAGE_PROBE_REQUESTS: ProbeRequests = {
  paced: 3,
  followsRedirects: true,
};

export const detailPageFetcher: PlatformFetcher = {
  source: 'detail-page',
  // One sitemap read + one listing read + up to MAX_DETAIL_PAGES detail
  // pages. Callers size overallTimeoutMs from this, so it has to cover the
  // worst case rather than the Black Box's current 35.
  maxRequests: MAX_DETAIL_PAGES + 2,
  canHandle(venue) {
    return Boolean(
      venue.platform === 'detail-page' &&
      venue.websiteUrl &&
      venue.websiteUrl.length > 0,
    );
  },
  fetch: detailPageFetch,
};
