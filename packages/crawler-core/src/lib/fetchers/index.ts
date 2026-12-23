// Per-platform fetcher dispatch (#623). The dispatcher routes a venue
// to a platform-specific adapter that returns NormalizedEvent[] directly,
// bypassing the HTML → JSON-LD → LLM cascade entirely.
//
// Spec: docs/superpowers/specs/2026-06-17-per-platform-fetcher-dispatch.md
// (Note: the spec's URL pattern was corrected during implementation —
// the real AEG endpoint is /json/events/<shardId>/events.json, not the
// /json/data/data_rv1/<id>/search_queries.json the spec originally
// described. See aeg.ts for details.)

import type { Venue } from '@concert-crawl/db';
import type { FetchLog } from '../fetch-log.js';
import type { RedirectGuard } from '../robots.js';
import type { NormalizedEvent } from '../../types.js';

export type { VenuePlatform } from '@concert-crawl/types';

/**
 * The union of platform-fetcher identifiers. Single source of truth: the
 * `PlatformFetcher.source` field and crawl.ts's `extraction_strategy_used`
 * strategy type both derive from this, so adding a fetcher is a compile
 * error until every consumer is updated.
 */
export type PlatformSource =
  'aeg' | 'venuepilot' | 'livenation' | 'detail-page' | 'plot' | 'ticketmaster';

export interface PlatformFetchResult {
  events: NormalizedEvent[];
  /**
   * The platform endpoint the adapter actually hit (e.g. the AEG events
   * blob URL). Used only in the crawler's structured logs for incident
   * triage. NOT written to any DB column — per-event sourceUrl on each
   * NormalizedEvent is the venue's canonical calendar URL, set by the
   * adapter when normalizing each event.
   */
  sourceUrl: string;
  /**
   * Every other URL whose body the adapter read, as it landed after any
   * redirect. Event text came from these, so crawl.ts requires robots.txt to
   * allow AI use on each before sending any event to the adjudicator.
   */
  readUrls?: string[];
  /** Platform-specific metadata logged with the crawl run (e.g. fetch
   * latency, JSON page count). */
  meta?: Record<string, unknown>;
}

/**
 * Told after each page a crawl fetches: `done` pages so far, out of `total`
 * when the crawl knows how many it will fetch (null until then). A triggered
 * re-crawl uses it to show the admin "Page 2 of 4". crawl.ts hands fetchers a
 * wrapper that returns at once and never rejects, so a fetcher may simply
 * await it: the report is fired and forgotten, never waited on.
 */
export type PageProgressCallback = (
  done: number,
  total: number | null,
) => void | Promise<void>;

export interface PlatformFetchOptions {
  /** Per-domain pacing between this adapter's sequential requests. */
  crawlDelayMs: number;
  /** Ceiling on any single HTTP request. */
  perRequestTimeoutMs?: number;
  /**
   * Ceiling on the whole fetch — every request plus the crawl delays
   * between them. Adapters make many sequential requests, so a per-request
   * value alone lets worst-case wall time reach N × the caller's budget.
   * A breach throws `PlatformFetchDeadlineError` rather than returning the
   * pages gathered so far (see deadline.ts for why partial is unsafe).
   */
  overallTimeoutMs?: number;
  /**
   * Whether `overallTimeoutMs` was sized from `crawlDelayMs`, so an adapter
   * that finds a longer Crawl-delay on another host should widen it to
   * match. crawl.ts sets this; a fixed ceiling such as the admin probe's
   * leaves it unset, and a long delay then breaches the deadline instead of
   * stretching it. Either way the delay itself is never shortened.
   */
  budgetFollowsCrawlDelay?: boolean;
  /**
   * Read only as much as proves the platform answers with events. The admin
   * probe sets this, so a probe stays inside its budget and never walks a
   * venue's whole calendar; the crawl never sets it. Per adapter:
   * - AEG: unchanged, its one blob is the whole listing.
   * - VenuePilot, Plot and Ticketmaster: page 1 only, no pagination.
   * - Live Nation: the sitemap, then one calendar month (the current one in
   *   Mountain Time, or the first after it).
   * - detail-page: the sitemap and the listing, then at most one detail page,
   *   the first link the sitemap vouches for or, with no sitemap match, the
   *   first detail-shaped one. No qualifying link means no detail fetch, and
   *   a failed detail page fails the probe.
   * robots.txt reads happen as usual and every request is paced.
   */
  firstPageOnly?: boolean;
  /**
   * The most redirect hops one request may follow before it fails with
   * "Too many redirects". Each hop waits a full pacing wait first, so the
   * cap bounds how long a redirect chain can hold the caller. Defaults to
   * `fetchFollowingRobots`'s MAX_REDIRECTS (fetch's own 20); the admin probe
   * sets a much lower one so its budget stays short. Only the adapters that
   * follow redirects read it (Live Nation, detail-page and Plot); AEG,
   * VenuePilot and Ticketmaster never follow one.
   */
  maxRedirects?: number;
  /**
   * For a venue whose URL came from an admin rather than the crawl's own
   * records (the admin probe): every page request, each redirect hop and the
   * robots.txt reads behind them pass it before they go out, and a throw
   * refuses the request. Only the adapters that request the venue's own site
   * read it (Live Nation, detail-page and Plot); AEG, VenuePilot and
   * Ticketmaster call fixed vendor hosts.
   */
  guard?: RedirectGuard;
  /** Collects a record of each page this fetch requests. */
  fetchLog?: FetchLog;
  /**
   * Told after each page the adapter fetches (see PageProgressCallback).
   * The crawl sets it; the admin probe never does.
   */
  onPageProgress?: PageProgressCallback;
}

/**
 * What one `firstPageOnly` fetch (the admin probe) asks of a venue, so the
 * probe can size its budget from the adapter rather than a hand-kept copy.
 * Each adapter declares its own next to the code that makes the requests,
 * and each adapter's tests pin it to what a `firstPageOnly` run really does.
 */
export interface ProbeRequests {
  /** Requests that each take a pacing wait before they go out. */
  readonly paced: number;
  /**
   * Whether each of those requests follows redirects hop by hop, taking a
   * pacing wait and a request of its own per hop (up to `maxRedirects`).
   */
  readonly followsRedirects: boolean;
}

export interface PlatformFetcher {
  /**
   * Identifies the fetcher for logging + the crawl_runs
   * `extraction_strategy_used` string (`platform:${source}`). VenuePilot
   * is an apiProvider, not a venues.platform value, so this is a
   * fetcher-local union rather than `VenuePlatform`.
   */
  readonly source: PlatformSource;
  /**
   * Upper bound on the deadline-wrapped request stages one `fetch` can issue.
   *
   * Counts only what runs inside `deadline.run()`. Ancillary network IO an
   * adapter performs outside that path — Live Nation's robots.txt check, for
   * one — is bounded by its own timeout and does not count here.
   *
   * Callers size `overallTimeoutMs` from this rather than a flat constant,
   * so a legitimately paginated venue isn't punished for being slow: a
   * 50-page VenuePilot account against a 3s crawl delay spends 150s on
   * deliberate pacing alone, and a budget tight enough for AEG's single
   * request would fail it every night.
   *
   * Adapters whose request count is decided upstream (Live Nation reads
   * however many months its sitemap advertises) declare a ceiling well
   * above what the site has ever served.
   */
  readonly maxRequests: number;
  /**
   * Set by an adapter whose data comes from a licensed API and that never
   * requests the venue's own site: the endpoint it calls instead. The crawl
   * then checks robots.txt and Crawl-delay there, since a rule on a site we do
   * not request says nothing about this one, and leaves the adapter's acts as
   * given instead of asking the model to settle them.
   */
  readonly requestsOnly?: string;
  /** Returns false if this fetcher can't handle the venue
   * (e.g. missing platformVenueId / apiAccountId). */
  canHandle(venue: Venue): boolean;
  fetch(venue: Venue, opts: PlatformFetchOptions): Promise<PlatformFetchResult>;
}

export { PlatformFetchDeadlineError, createDeadline } from './deadline.js';
export { aegFetcher } from './aeg.js';
export { detailPageFetcher, CalendarNotFoundError } from './detail-page.js';
export { liveNationFetcher } from './livenation.js';
export { plotFetcher } from './plot.js';
export { ticketmasterFetcher } from './ticketmaster.js';
export { venuePilotFetcher } from './venuepilot.js';
export { dispatch } from './dispatch.js';
export { PROBE_REQUESTS } from './probe-requests.js';
