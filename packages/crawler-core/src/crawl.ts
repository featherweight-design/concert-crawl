import type { Browser } from 'playwright';
import {
  and,
  asc,
  desc,
  eq,
  gte,
  inArray,
  isNull,
  lt,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import {
  clearEventArtists,
  db,
  plannedLineup,
  syncEventArtists,
  venues,
  crawlRuns,
  eventRedirects,
  events,
  notifications,
  costTracking,
} from '@concert-crawl/db';
import type {
  CrawlRun,
  CrawlRunReason,
  TestCrawlResult,
  TicketLink,
} from '@concert-crawl/db';
// The pure bill union on its own subpath, which a mock of the db barrel does
// not replace.
import { withMergedNames } from '@concert-crawl/db/union-bill';
import { reportFailure } from '@concert-crawl/logger';
import { CRAWLER_USER_AGENT, showTimeKey } from '@concert-crawl/types';
import {
  CRAWL_DELAY_CAP_MS,
  CrawlSkipError,
  checkRobots,
  getCrawlDelayMs,
  isAiUseAllowed,
  resolveCrawlDelayMs,
} from './lib/robots.js';
import { alignToNights } from './lib/align-nights.js';
import { crawledLineupAction } from './lib/crawled-lineup-action.js';
import { sendCrawlFailureEmail } from './lib/email.js';
import { checkEventCountDrop } from './lib/event-count-alert.js';
import { checkEventCeiling } from './lib/event-ceiling-alert.js';
import { checkUrlCoverage } from './lib/url-coverage-alert.js';
import { checkRobotsSkipStreak } from './lib/robots-skip-alert.js';
import { reconcileDriftDuplicates } from './reconcile-drift-duplicates.js';
import { recordSystemAction } from './lib/system-audit.js';
import { resolveMissingShows } from './lib/missing-show-resolve.js';
import {
  fetchPage,
  fetchPageHttp,
  CrawlFetchError,
  CrawlSelectorTimeoutError,
  type FetchResult,
} from './lib/fetcher.js';
import { RobotsDisallowedError } from './lib/robots-fetch.js';
import { extractJsonLd } from './lib/extractors/json-ld.js';
import { extractTicketure } from './lib/extractors/ticketure.js';
import { extractWithLlm } from './lib/extractors/llm.js';
import { createAdjudicationCost } from './lib/adjudication-cost.js';
import { LLM_EXTRACTION_MODEL } from './lib/llm-models.js';
import {
  LlmBudgetSpentError,
  llmBudgetVerdict,
  type LlmBudgetStatus,
} from './lib/llm-budget.js';
import {
  classifyCrawlError,
  isAccountWideKind,
} from './lib/crawl-error-class.js';
import {
  deriveArtists,
  isUnruledFlattening,
  mergeObservedSupporting,
  withBillingApplied,
  wouldAdjudicate,
  type Adjudicator,
} from './lib/derive-artists.js';
import { calculateCost } from './lib/cost.js';
import { buildFailedTestResult, buildTestResult } from './lib/test-result.js';
import { dispatch } from './lib/fetchers/index.js';
import { CalendarNotFoundError } from './lib/fetchers/detail-page.js';
import { TicketmasterFetchError } from './lib/fetchers/ticketmaster.js';
import { VenuePilotFetchError } from './lib/fetchers/venuepilot.js';
import { PlatformFetchDeadlineError } from './lib/fetchers/deadline.js';
import { FetchLog } from './lib/fetch-log.js';
import { insertCrawlRun, type CrawlRunValues } from './lib/record-run.js';
import type {
  PageProgressCallback,
  PlatformFetcher,
  PlatformSource,
} from './lib/fetchers/index.js';
import {
  detectCrossVenuePresale,
  type CrossVenueCandidate,
} from './lib/cross-venue-filter.js';
import {
  canonicalizeArtist,
  canonicalizeSupporting,
} from './lib/canonical-artist.js';
import { canonicalizeTitle } from './lib/canonical-title.js';
import { decodeHtmlEntities } from './lib/strip-description-html.js';
import { projectArtists } from './lib/artist-projection.js';
import { hashPage, hashEvent } from './lib/hash.js';
import { shouldSkipUnchangedPage } from './lib/skip-guard.js';
import { deriveTicketLinks } from './lib/ticket-links/index.js';
import { isListingPageUrl } from './lib/listing-url.js';
import type { NormalizedEvent, TokenUsage } from './types.js';

/** The confidence an extracted event needs to be listed without an admin. */
export const AUTO_APPROVE_THRESHOLD = 0.7;

// Ceiling on any single platform HTTP request (#1199). Without this the
// adapters omit the AbortSignal entirely, so a hung connection on the
// nightly cron hangs until something upstream gives up.
const PLATFORM_PER_REQUEST_TIMEOUT_MS = 20_000;

// Multiplier over the analytical worst case, absorbing DNS, TLS, and the
// jitter the adapters add to each crawl delay.
const PLATFORM_DEADLINE_HEADROOM = 1.25;

/**
 * Wall-clock budget for a whole platform fetch, derived from the adapter's
 * declared request count and the venue's own pacing.
 *
 * A flat constant can't work across the fetchers: AEG makes one request
 * while VenuePilot can make 50, and at a 3s crawl delay that's 150s of
 * deliberate pacing before a single response counts against the budget. A
 * budget that fits AEG would fail VenuePilot nightly — and a breach records
 * the run as failed, which feeds consecutiveFailures and the 3-strikes
 * auto-pause, so a tight budget wouldn't just lose one night's data, it
 * would take the venue offline.
 *
 * Sized to fire only when a fetch is genuinely stuck rather than merely
 * slow: the per-request timeout is what bounds a single hung connection.
 */
function platformOverallTimeoutMs(
  fetcher: PlatformFetcher,
  venue: { crawlDelayMs: number },
): number {
  const worstCasePerRequest =
    venue.crawlDelayMs + PLATFORM_PER_REQUEST_TIMEOUT_MS;
  return Math.ceil(
    fetcher.maxRequests * worstCasePerRequest * PLATFORM_DEADLINE_HEADROOM,
  );
}

// showTimeKey (shared with the night matcher) normalizes a show_time string
// to the Postgres `time` output form (HH:MM:SS) for the in-memory dedup key.
// Null/empty/unparseable → '' — which groups with the DB's NULL under NULLS
// NOT DISTINCT. DB rows return 'HH:MM:SS' already, so it is idempotent on the
// existingMap side.
function dedupKey(
  canonicalArtist: string,
  date: string,
  showTime: string | null | undefined,
): string {
  return `${canonicalArtist}|${date}|${showTimeKey(showTime)}`;
}

/**
 * Dedup keys of this venue's upcoming events that are hidden from consumers,
 * whatever hid them — the extractor's original verdict or an admin's later
 * override.
 *
 * Restricted to `upcoming` because the upsert's UNIQUE index is partial on
 * exactly that (migration 0044). A cancelled row therefore sits outside it and
 * can share a key with a live relist at the same venue, date and show time —
 * so without this clause a hidden cancellation would suppress the projection
 * of the legitimate event that replaced it.
 *
 * Read after the event writes and swallowing its own failures, on the same
 * reasoning as `projectArtists` itself: the crawl's job is done by this point
 * and a projection-shaped problem must never mark a successful run failed.
 * Failing open re-admits the bug this closes for one crawl, which is strictly
 * better than losing the run.
 */
async function hiddenEventKeys(venueId: string): Promise<Set<string>> {
  try {
    const rows = await db
      .select({
        canonicalArtist: events.canonicalArtist,
        date: events.date,
        showTime: events.showTime,
      })
      .from(events)
      .where(
        and(
          eq(events.venueId, venueId),
          eq(events.hiddenFromConsumer, true),
          eq(events.status, 'upcoming'),
        ),
      );
    return new Set(
      rows.map((row) => dedupKey(row.canonicalArtist, row.date, row.showTime)),
    );
  } catch (err) {
    reportFailure({
      event: 'crawl.hidden_event_lookup_failed',
      severity: 'warn',
      venueId,
      error: err instanceof Error ? err.message : String(err),
    });
    return new Set();
  }
}

/**
 * Admin 4a-2: rebuild `event_artists` for `syncIds` and clear it for
 * `clearIds`. Swallows its own failures on the same reasoning as
 * `projectArtists`: the table is a projection the backfill can always rebuild,
 * and it must never cost a crawl its events.
 */
async function syncCrawledLineups(
  venueId: string,
  syncIds: string[],
  clearIds: string[],
): Promise<void> {
  if (syncIds.length === 0 && clearIds.length === 0) return;
  try {
    if (syncIds.length > 0) await syncEventArtists(db, syncIds);
    if (clearIds.length > 0) await clearEventArtists(db, clearIds);
  } catch (err) {
    reportFailure({
      event: 'crawl.event_artists_sync_failed',
      severity: 'warn',
      venueId,
      eventCount: syncIds.length + clearIds.length,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

// Chunk size for HTML capture. Render's log pipeline silently drops stdout
// lines beyond ~16KB *bytes*. JS String.length is UTF-16 code units, but
// when a code unit encodes to UTF-8 it can take up to 4 bytes (emoji,
// supplementary plane chars). Capping at 2000 chars gives a worst-case
// line size of ~8KB even with all-4-byte content — comfortable headroom
// under Render's limit without needing TextEncoder-based byte arithmetic.
// Exported so tests can derive their expectations from this constant
// rather than hardcoding chunk counts.
export const DEBUG_CAPTURE_CHUNK_CHARS = 2000;

// Total chars to capture (head only — Squarespace and similar SPAs render
// the calendar markup near the top; the bot-served sparse page is
// usually small anyway). 80K covers most full pages we'd realistically
// want to inspect.
export const DEBUG_CAPTURE_MAX_CHARS = 80_000;

// Normalize an extractor-provided URL (both ticketUrl and eventUrl route
// through here). Empty or whitespace-only strings become null so
// events.ticket_url / events.event_url and events.ticket_links agree on "no
// URL available" — deriveTicketLinks already treats '' as missing, but the
// column would otherwise persist as a non-null blank string.
function normalizeTicketUrl(url: string | null | undefined): string | null {
  const trimmed = url?.trim();
  return trimmed ? trimmed : null;
}

interface DebugCaptureContext {
  venueId: string;
  venueSlug: string;
  crawlRunId: string;
  mode: 'http' | 'browser';
  finalUrl: string;
  httpStatus: number;
}

// Removes inline <style> blocks before capture. Style-heavy templates
// (Squarespace, AEG's template12) inline tens of KB of CSS in <head>, which
// on one real Bluebird capture pushed body markup past byte ~30,833 and ate
// all but ~2.4KB of the 80K budget. CSS bytes are noise for a diagnostic
// that exists to inspect content semantics.
//
// <script> is deliberately NOT stripped: inline scripts carry payloads we
// actively depend on (window.__NEXT_DATA__ is how the Ticketure extractor
// gets its data, and AEG inlines hydration JSON), so stripping them would
// blind exactly the diagnostic we most need.
export function stripStyleBlocks(html: string): string {
  return html.replace(
    /<style\b[^>]*>[\s\S]*?<\/style\s*>/gi,
    '<!-- style stripped -->',
  );
}

// Logs the fetched HTML to stdout, split into multiple lines so each line
// stays under the host log-aggregator's per-line limit (Render drops lines
// >~16KB). Caller reassembles by filtering on captureId and sorting by
// chunkIdx. A header line (debug.html_capture) precedes the chunk lines
// (debug.html_capture.chunk) so the metadata is preserved even if a chunk
// is dropped.
//
// Three distinct length fields: totalLength is the original page, so the
// header still tells the truth about page size; strippedLength is that page
// with its <style> blocks removed; capturedLength is what the chunks actually
// carry, which is strippedLength capped at DEBUG_CAPTURE_MAX_CHARS.
function logDebugHtmlCapture(html: string, ctx: DebugCaptureContext): void {
  const stripped = stripStyleBlocks(html);
  const captured = stripped.slice(0, DEBUG_CAPTURE_MAX_CHARS);
  const truncated = stripped.length > DEBUG_CAPTURE_MAX_CHARS;
  const totalChunks = Math.ceil(captured.length / DEBUG_CAPTURE_CHUNK_CHARS);
  const captureId = crypto.randomUUID();

  console.log(
    JSON.stringify({
      event: 'debug.html_capture',
      captureId,
      venueId: ctx.venueId,
      venueSlug: ctx.venueSlug,
      crawlRunId: ctx.crawlRunId,
      mode: ctx.mode,
      finalUrl: ctx.finalUrl,
      httpStatus: ctx.httpStatus,
      totalLength: html.length,
      strippedLength: stripped.length,
      capturedLength: captured.length,
      totalChunks,
      truncated,
    }),
  );

  for (let chunkIdx = 0; chunkIdx < totalChunks; chunkIdx++) {
    const start = chunkIdx * DEBUG_CAPTURE_CHUNK_CHARS;
    const chunk = captured.slice(start, start + DEBUG_CAPTURE_CHUNK_CHARS);
    console.log(
      JSON.stringify({
        event: 'debug.html_capture.chunk',
        captureId,
        chunkIdx,
        totalChunks,
        chunk,
      }),
    );
  }
}

async function runExtraction(
  html: string,
  finalUrl: string,
  timeZone: string,
  aiUseAllowed: boolean,
  llmBudget: LlmBudgetStatus | null,
  venueId: string,
): Promise<{
  normalizedEvents: NormalizedEvent[];
  strategy: 'structured_data' | 'llm';
  tokenUsage: TokenUsage | undefined;
}> {
  let normalizedEvents: NormalizedEvent[] = extractJsonLd(
    html,
    finalUrl,
    timeZone,
  );
  let strategy: 'structured_data' | 'llm' = 'structured_data';
  let tokenUsage: TokenUsage | undefined;
  // Ticketure venues serve an empty body and hydrate from `__NEXT_DATA__`, so
  // they carry no JSON-LD and the LLM sees a page with no listings — it
  // honestly reports zero (#1340). Read the hydration payload before paying
  // for an LLM call that cannot succeed. A no-op on every other venue.
  if (normalizedEvents.length === 0) {
    normalizedEvents = extractTicketure(html, finalUrl, timeZone);
  }
  if (normalizedEvents.length === 0) {
    // A site that closes its pages to Anthropic's crawlers, or signals
    // `ai-input=no`, has said no to exactly what the LLM fallback does. Fail
    // the run loudly so the venue is moved to structured data, a platform
    // adapter or manual entry, rather than quietly reporting zero shows.
    if (!aiUseAllowed) {
      throw new Error(
        `No structured data at ${finalUrl}, and robots.txt does not allow AI extraction`,
      );
    }
    // The admin's monthly LLM budget (lib/llm-budget.ts). Spent with "If it
    // runs out" on: skip the LLM, which fails this run as account-wide (never
    // a strike). Spent with it off, the default: extract anyway, and warn.
    const verdict = llmBudgetVerdict(llmBudget);
    if (verdict !== 'under' && llmBudget !== null) {
      console.warn(
        JSON.stringify({
          event: 'llm.budget_spent',
          action: verdict === 'over_stop' ? 'skipped' : 'continued',
          venueId,
          spentUsd: llmBudget.spentUsd,
          budgetUsd: llmBudget.budgetUsd,
        }),
      );
      if (verdict === 'over_stop') {
        throw new LlmBudgetSpentError(llmBudget, finalUrl);
      }
    }
    strategy = 'llm';
    const llmResult = await extractWithLlm(html, finalUrl);
    normalizedEvents = llmResult.events;
    tokenUsage = llmResult.usage;
  }
  return { normalizedEvents, strategy, tokenUsage };
}

// "Today" in the venue's reference timezone (Mountain Time). The admin
// stale-event surface filters with the same Denver-tz date — using Postgres
// CURRENT_DATE here would silently diverge around midnight (Render's UTC
// "today" can be ahead of Denver's, marking rows missing that the admin
// surface still considers upcoming, or vice versa).
const DENVER_TODAY = sql`(NOW() AT TIME ZONE 'America/Denver')::date`;

// Refreshes last_seen_at + clears first_missing_at for every upcoming event
// at this venue (date >= today). Used by the page-hash skip path in
// crawlVenue: when the venue's page is byte-identical to the prior successful
// run, every event we'd have extracted is identical too — so by definition
// nothing is missing. Past events are intentionally excluded because the
// stale-detection surface only queries date >= today (Denver tz).
async function markEventsSeenForVenue(
  venueId: string,
  seenAt: Date,
): Promise<void> {
  await db
    .update(events)
    .set({ lastSeenAt: seenAt, firstMissingAt: null })
    .where(
      and(
        eq(events.venueId, venueId),
        eq(events.status, 'upcoming'),
        gte(events.date, DENVER_TODAY),
      ),
    );
}

/**
 * Admin 4a (READINESS A1): a listing whose crawl key belongs to an event an
 * admin merged away updates the merge target instead of inserting the
 * duplicate again. It writes crawl-owned fields only: the ticket links (a
 * manual target takes them; a crawled target, which has its own listing, only
 * fills ones it lacks) and the seen marks, so Pass 2 never counts the target
 * missing while this listing is still up. Title, lineup, date and times stay
 * as the target has them.
 *
 * A listing is routed only when its key has no live row of its own: none in
 * `existingIdFor`, or the one there is the merged-away source (an admin merged
 * it while this crawl was extracting), or the one there is the target itself
 * and it is now at another venue (an admin moved the show, admin E2-C, after
 * this crawl loaded `existingIdFor`; upserting would insert it at this venue
 * again). A target no longer upcoming takes nothing, and the listing is
 * upserted as any relisted show is. A target at another venue (merged into a
 * show elsewhere, or moved) takes nothing either, and the listing is dropped:
 * its fields and seen marks belong to this venue's page.
 *
 * Returns the listings left to upsert and the keys it consumed.
 */
async function routeMergedListings<
  T extends {
    canonicalArtist: string;
    date: string;
    showTime: string | null;
    ticketUrl: string | null;
    ticketLinks: TicketLink[] | null;
    eventUrl: string | null;
  },
>(
  venueId: string,
  listings: T[],
  existingIdFor: (listing: T) => string | undefined,
  seenAt: Date,
): Promise<{ remaining: T[]; routedKeys: Set<string> }> {
  const routedKeys = new Set<string>();
  if (listings.length === 0) return { remaining: listings, routedKeys };
  const dates = [...new Set(listings.map((listing) => listing.date))];
  const redirects = await db
    .select({
      sourceId: eventRedirects.sourceId,
      targetId: eventRedirects.targetId,
      targetVenueId: events.venueId,
      targetStatus: events.status,
      canonicalArtist: eventRedirects.sourceCanonicalArtist,
      date: eventRedirects.sourceDate,
      showTime: eventRedirects.sourceShowTime,
    })
    .from(eventRedirects)
    .innerJoin(events, eq(events.id, eventRedirects.targetId))
    .where(
      and(
        eq(eventRedirects.sourceVenueId, venueId),
        inArray(eventRedirects.sourceDate, dates),
      ),
    )
    // Oldest first, so where two merges left one key the latest one wins,
    // the same target on every crawl.
    .orderBy(asc(eventRedirects.createdAt));
  if (redirects.length === 0) return { remaining: listings, routedKeys };
  const redirectByKey = new Map<string, (typeof redirects)[number]>();
  for (const redirect of redirects) {
    if (redirect.canonicalArtist === null || redirect.date === null) continue;
    redirectByKey.set(
      dedupKey(redirect.canonicalArtist, redirect.date, redirect.showTime),
      redirect,
    );
  }
  const remaining: T[] = [];
  for (const listing of listings) {
    const key = dedupKey(
      listing.canonicalArtist,
      listing.date,
      listing.showTime,
    );
    const redirect = redirectByKey.get(key);
    const existingId = existingIdFor(listing);
    const stillHeldHere =
      existingId !== undefined &&
      existingId !== redirect?.sourceId &&
      !(
        existingId === redirect?.targetId && redirect.targetVenueId !== venueId
      );
    if (
      redirect === undefined ||
      stillHeldHere ||
      redirect.targetStatus !== 'upcoming'
    ) {
      remaining.push(listing);
      continue;
    }
    routedKeys.add(key);
    if (redirect.targetVenueId !== venueId) continue;
    const targetId = redirect.targetId;
    // A listing never erases a link. Where it has one, a manual target takes
    // it and a crawled target (which has its own listing) only fills an
    // empty one; the URL and the links derived from it move as a pair.
    const takesLink = sql`(${events.manual} OR ${events.ticketUrl} IS NULL)`;
    const ticket =
      listing.ticketUrl === null
        ? {}
        : {
            ticketUrl: sql`CASE WHEN ${takesLink} THEN ${listing.ticketUrl}::text ELSE ${events.ticketUrl} END`,
            ticketLinks: sql`CASE WHEN ${takesLink} THEN ${JSON.stringify(listing.ticketLinks)}::jsonb ELSE ${events.ticketLinks} END`,
          };
    const page =
      listing.eventUrl === null
        ? {}
        : {
            eventUrl: sql`CASE WHEN ${events.manual} OR ${events.eventUrl} IS NULL THEN ${listing.eventUrl}::text ELSE ${events.eventUrl} END`,
          };
    // Re-checked at write time: an admin may cancel the target meanwhile.
    const routed = await db
      .update(events)
      .set({
        ...ticket,
        ...page,
        lastSeenAt: seenAt,
        firstMissingAt: null,
        updatedAt: new Date(),
      })
      .where(and(eq(events.id, targetId), eq(events.status, 'upcoming')))
      .returning({ id: events.id });
    if (routed.length === 0) {
      routedKeys.delete(key);
      remaining.push(listing);
    }
  }
  return { remaining, routedKeys };
}

/**
 * Admin 4a: the crawl upsert's value for a listing-owned column. A show added
 * by hand keeps what the admin entered; every other row takes the crawl's.
 */
const listingOwned = (column: AnyPgColumn, crawled: SQL): SQL =>
  sql`CASE WHEN ${events.manual} THEN ${column} ELSE ${crawled} END`;

/**
 * Admin 4a: the crawl upsert's value for one of the four bill columns. A
 * manual show, or a lineup an admin saved (`lineup_edited_at`), keeps its
 * bill; otherwise the stored bill survives a NULL (no-verdict) crawl.
 */
const billOwned = (column: AnyPgColumn, excluded: string): SQL =>
  sql`CASE WHEN ${events.manual} OR ${events.lineupEditedAt} IS NOT NULL THEN ${column} ELSE COALESCE(${sql.raw(`excluded.${excluded}`)}, ${column}) END`;

// crawlVenue's return value: the crawl_runs row plus the DB ids of events
// this run INSERTED (as opposed to updated). The Spotify fan-out (#763 §10.1)
// keys "new show" alerts off inserted rows only — an update to an existing
// listing must never re-alert. Empty on the robots-blocked / page-hash-skip /
// failed paths, where by definition nothing was inserted.
//
// `testResult` is set only by a draft venue's test crawl (`testRequested`):
// what it found, for the trigger row.
export type CrawlVenueResult = CrawlRun & {
  insertedEventIds: string[];
  testResult?: TestCrawlResult;
};

// A Browser, or a thunk that launches one on first use. Callers that may crawl
// only `crawlMode: 'http'` venues pass the thunk so Chromium is never launched
// — a browser costs ~150Mi of a 512Mi cron and was OOM-killing whole runs
// (#1352). Resolved at the fetchPage call sites, which is the only place a
// browser is genuinely required, so the auto-detect HTTP→browser fallback still
// gets one.
export type BrowserSource = Browser | (() => Promise<Browser>);

// Memoized per crawlVenue call so the "first use" in the type's contract is
// enforced here rather than assumed of the caller. A single call can reach a
// resolve site more than once (crawlMode: null → HTTP succeeds → no structured
// data → browser fallback), and a caller passing a bare
// `() => chromium.launch()` would otherwise launch and leak a second browser.
// A rejection is deliberately not cached — a transient launch failure would
// otherwise poison the provider for the rest of the call.
const memoizeBrowser = (source: BrowserSource): (() => Promise<Browser>) => {
  if (typeof source !== 'function') return async () => source;
  let pending: Promise<Browser> | null = null;
  return () => {
    // Cache invalidation, not error handling — the rejection is rethrown
    // untouched for the caller to log, so this is a `then` rejection handler
    // rather than a `catch` that swallows context.
    pending ??= source().then(undefined, (launchErr: unknown) => {
      pending = null;
      throw launchErr;
    });
    return pending;
  };
};

// Why a crawl that threw is recorded as failed. Account-wide LLM refusals are
// the account's, not the venue's; a 403 or 429 is a block; a timeout is a page
// that never answered or never rendered the calendar.
function failureReason(err: unknown, isAccountWide: boolean): CrawlRunReason {
  if (isAccountWide) return 'llm_account';
  if (
    err instanceof CrawlFetchError &&
    (err.httpStatus === 403 || err.httpStatus === 429)
  ) {
    return 'blocked_http';
  }
  if (err instanceof CalendarNotFoundError) return 'calendar_not_found';
  if (
    err instanceof CrawlSelectorTimeoutError ||
    err instanceof PlatformFetchDeadlineError ||
    (err instanceof Error && err.name === 'TimeoutError')
  ) {
    return 'timeout';
  }
  return 'error';
}

// What flagged a venue blocked: the HTTP status it answered with (or that a
// shared platform API answered with for it), or a bot-detection hang (a
// timeout read as a block).
type BlockCause =
  | { kind: 'http'; httpStatus: 403 | 429; platform?: string | undefined }
  | { kind: 'timeout' };

// Whether this failure blocks the venue, and why. `failuresBefore` is the
// venue's consecutive_failures as this run read it.
function blockCauseOf(err: unknown, failuresBefore: number): BlockCause | null {
  if (
    err instanceof CrawlFetchError &&
    (err.httpStatus === 403 || err.httpStatus === 429)
  ) {
    // A 403/429 from a shared API (VenuePilot, Ticketmaster) is not the
    // venue's own site. It still blocks, but the notice names the platform.
    const platform =
      err instanceof VenuePilotFetchError
        ? 'VenuePilot'
        : err instanceof TicketmasterFetchError
          ? 'Ticketmaster'
          : undefined;
    return { kind: 'http', httpStatus: err.httpStatus, platform };
  }
  // Playwright TimeoutError fires when bot-detection silently hangs the
  // connection (no HTTP error, just no response). When the current error is
  // a TimeoutError and consecutiveFailures is already ≥2 (i.e. this is the
  // 3rd failure), treat it the same as a 403/429 block so the venue is
  // flagged blocked and admin is notified. CrawlSelectorTimeoutError wraps a
  // Playwright TimeoutError to carry the captured HTML, which renames it — it
  // must still count as a timeout here or a browser-mode venue would never
  // reach the 3-strikes block.
  if (
    err instanceof Error &&
    (err.name === 'TimeoutError' || err instanceof CrawlSelectorTimeoutError) &&
    failuresBefore >= 2 // becomes 3 after the increment
  ) {
    return { kind: 'timeout' };
  }
  return null;
}

// Crawl rule: a 403 or 429 flags the venue blocked and notifies admin at
// once. One notice per block, sent by the caller only when this run newly set
// blocked_at, in the same admin_alert / crawl.failed shape the three-strikes
// notice uses so the admin UI badges the failing run the same way. At three
// or more failures it stands in for the three-strikes notice, so it gives the
// count. Admin copy, so it stays inline like the other admin_alert strings.
async function notifyBlocked(params: {
  venueId: string;
  venueName: string;
  crawlRunId: string;
  cause: BlockCause;
  consecutiveFailures: number;
  // A test re-crawl of a paused venue: the body names the test re-crawl and
  // leaves out the streak, which a trial neither adds to nor stands in for.
  trial?: boolean;
}): Promise<void> {
  const { venueId, venueName, crawlRunId, cause, consecutiveFailures, trial } =
    params;
  const answered = trial ? 'answered a test re-crawl' : 'answered';
  let what: string;
  if (cause.kind === 'timeout') {
    what = `${venueName} stopped responding (timed out)`;
  } else if (cause.platform !== undefined) {
    what = `${cause.platform} ${answered} with HTTP ${cause.httpStatus} for ${venueName}`;
  } else {
    what = `${venueName} ${answered} with HTTP ${cause.httpStatus}`;
  }
  const streak =
    !trial && consecutiveFailures >= 3
      ? ` after ${consecutiveFailures} failures in a row`
      : '';
  const body = `${what}; crawling is blocked${streak}`;
  await db.insert(notifications).values({
    type: 'admin_alert',
    category: 'crawl.failed',
    title: `Crawl blocked: ${venueName}`,
    body,
    metadata: JSON.stringify({ venueId, crawlRunId }),
  });
}

// Wrap a caller's progress callback so it can neither hold up nor fail the
// crawl: it is fired and forgotten, so a fetcher that awaits a report never
// waits on it, and a throw or rejection is dropped here. Reporting a failure
// is the callback's own job (the trigger writer logs its own), so nothing is
// logged twice.
function safePageProgress(
  onPageProgress: PageProgressCallback | undefined,
): PageProgressCallback {
  return (done, total) => {
    if (!onPageProgress) return;
    void Promise.resolve()
      .then(() => onPageProgress(done, total))
      .catch(() => undefined);
  };
}

/**
 * The crawler's first pick of a venue's crawl mode, as a venue SET fragment.
 *
 * Only sent when the venue was read with crawl_mode NULL, but the read and
 * this write are a whole crawl apart, so an admin can force a mode in
 * between. The write is therefore conditional in SQL: Postgres evaluates
 * every SET expression against the old row, so both CASE/COALESCE read the
 * pre-update crawl_mode. A mode already set (by an admin mid-crawl) wins and
 * keeps its source; only a still-NULL mode takes the pick, marked 'auto'.
 */
function firstPickModeSet(resolvedMode: 'http' | 'browser') {
  return {
    crawlMode: sql<
      'http' | 'browser'
    >`COALESCE(${venues.crawlMode}, ${resolvedMode})`,
    crawlModeSource: sql<
      'admin' | 'auto' | null
    >`CASE WHEN ${venues.crawlMode} IS NULL THEN 'auto' ELSE ${venues.crawlModeSource} END`,
  };
}

export async function crawlVenue(
  venueId: string,
  browser: BrowserSource,
  crawlRunId?: string,
  crossVenueCandidates: CrossVenueCandidate[] = [],
  // When true, both hash-skip short-circuits are bypassed: the venue-level
  // page-hash skip never fires, and every extracted event is re-upserted even
  // if its source hash is unchanged. Used to reprocess legacy rows whose
  // listings are byte-identical to the last crawl (e.g. backfilling
  // supportingArtists). Default false preserves the cost-saving skip path for
  // normal + scheduled crawls.
  force = false,
  // The admin's monthly LLM budget, read once per crawl run by the caller
  // (readLlmBudgetStatus). null means unknown or unread: the LLM step runs.
  llmBudget: LlmBudgetStatus | null = null,
  // A test re-crawl an admin queued for a crawl-paused venue. It crawls for
  // real (events kept, robots.txt and pacing honored) past the pause, but it
  // never moves the venue's failure streak or pause: no strike, no reset, no
  // auto-pause, no failure notice. A 403 or 429 still flags the venue blocked
  // and tells the admin, as on any crawl. Its run row is marked `trial`, and
  // it always re-extracts, like `force` on the unchanged-page skip. Settled
  // against the venue when the crawl starts: a venue resumed since the trial
  // was queued gets an ordinary crawl, and a blocked one is not crawled.
  trialRequested = false,
  // Told after each listing page this crawl fetches, so a triggered re-crawl
  // can show the admin its progress. The daily crawl passes none. It is never
  // awaited, and a throw or rejection is ignored: progress never holds up or
  // fails a crawl.
  onPageProgress?: PageProgressCallback,
  // A draft venue's test crawl (a trigger with mode 'test'; admin redesign
  // 3c-2). It follows the same robots.txt check, pacing and extraction
  // cascade, and stops once the shows are read: it writes no event, artist or
  // price, never moves the failure streak, the pause or the blocked flag, and
  // hands back what it found as `testResult`. It runs only on a draft (not
  // active, never gone live), and a live venue is refused whatever the trigger
  // says. Its run row is marked `trial`, so no streak or triage reader counts
  // it, and it always re-extracts, since an unchanged page is what it tests.
  testRequested = false,
): Promise<CrawlVenueResult> {
  const getBrowser = memoizeBrowser(browser);
  const reportPageProgress = safePageProgress(onPageProgress);
  // Budget spent with "If it runs out" on: no Haiku call in this crawl at all,
  // so artist adjudication falls back to its no-adjudicator path too.
  const llmStopped = llmBudgetVerdict(llmBudget) === 'over_stop';
  const id = crawlRunId ?? crypto.randomUUID();
  const startedAt = Date.now();
  // Every page this run fetches, flushed with its crawl_runs row.
  const fetchLog = new FetchLog();
  // Date snapshot captured up-front so the stale-event detection update can
  // compare it against events.last_seen_at after the per-venue upsert pass
  // runs. Using a single value across both update statements guarantees the
  // "events I just saw" set is exactly the complement of the "events that
  // should have appeared but didn't" set.
  const startedAtDate = new Date(startedAt);

  const [venue] = await db
    .select()
    .from(venues)
    .where(
      and(
        eq(venues.id, venueId),
        testRequested
          ? // A test admits a draft and nothing else.
            and(eq(venues.active, false), isNull(venues.wentLiveAt))
          : and(eq(venues.active, true), eq(venues.verified, true)),
        // A venue removed at its request is never fetched again, whatever
        // its other columns say (removal also hides and pauses it).
        isNull(venues.removedAt),
      ),
    );

  if (!venue) {
    throw new Error(
      testRequested
        ? `Venue ${venueId} not found, removed, or not a draft`
        : `Venue ${venueId} not found, removed, or not active/verified`,
    );
  }
  const test = testRequested;

  // A trial exists to test a paused venue. One whose venue an admin resumed
  // after queueing it is an ordinary crawl and counts like one.
  const trial = !test && trialRequested && venue.crawlPausedAt !== null;
  // Every run row this crawl writes carries the trial flag. A test's rows
  // carry it too, so the streak and triage readers leave them out.
  const recordRun = (
    values: CrawlRunValues,
    log: FetchLog,
  ): ReturnType<typeof insertCrawlRun> =>
    insertCrawlRun({ ...values, trial: trial || test }, log);
  // The result of a run that wrote no events. A test that stopped before it
  // read the page (paused, robots, crawl delay) still hands the admin a
  // result to show, never a blank.
  const noEventsResult = (crawlRun: CrawlRun): CrawlVenueResult => ({
    ...crawlRun,
    insertedEventIds: [],
    ...(test
      ? {
          testResult: buildFailedTestResult({
            error:
              crawlRun.errorMessage ??
              `Not crawled: ${crawlRun.reason ?? crawlRun.status}`,
            crawlRunId: crawlRun.id,
          }),
        }
      : {}),
  });

  // A site that never lets us read robots.txt is skipped every night without a
  // strike, so a long streak of those skips has its own alert. A trial or a
  // test is not part of the streak.
  const alertOnRobotsSkips = async (crawlRun: CrawlRun): Promise<void> => {
    if (trial || test || crawlRun.reason !== 'robots_unreachable') return;
    await checkRobotsSkipStreak({
      venueId,
      venueName: venue.name,
      crawlRunId: crawlRun.id,
      errorMessage: crawlRun.errorMessage,
    });
  };

  // A blocked venue is not test-crawled: the site has told us to stop, and
  // only an admin clears that.
  if (trial && venue.blockedAt !== null) {
    console.log(JSON.stringify({ event: 'crawl.trial_blocked', venueId }));
    const crawlRun = await recordRun(
      {
        id,
        venueId,
        status: 'skipped',
        reason: 'blocked_http',
        robotsTxtBlocked: 'unchecked',
        eventsFound: 0,
        eventsInserted: 0,
        errorMessage: 'Venue is blocked; test re-crawl not run',
        durationMs: Date.now() - startedAt,
      },
      fetchLog,
    );
    return noEventsResult(crawlRun);
  }

  // A crawl pause (an admin's, or the crawler's own at the third consecutive
  // failure) stops every path, manual triggers included, and is not a
  // failure: no strike, no block, and the venue's shows stay published. A
  // trial is the one crawl that runs past it.
  if (venue.crawlPausedAt !== null && !trial) {
    console.log(JSON.stringify({ event: 'crawl.paused', venueId }));
    const crawlRun = await recordRun(
      {
        id,
        venueId,
        status: 'skipped',
        reason: 'crawl_paused',
        robotsTxtBlocked: 'unchecked',
        eventsFound: 0,
        eventsInserted: 0,
        errorMessage: 'Crawling paused; not crawled',
        durationMs: Date.now() - startedAt,
      },
      fetchLog,
    );
    return noEventsResult(crawlRun);
  }

  console.log(
    JSON.stringify({ event: 'crawl.start', venueId, venueName: venue.name }),
  );

  const platformFetcher = dispatch(venue);
  // The URL whose site this run requests: the venue's own, unless its reader
  // only calls a licensed API.
  const requestedUrl = platformFetcher?.requestsOnly ?? venue.websiteUrl;

  // Check robots.txt. An explicit Disallow marks the venue blocked; a robots.txt
  // we could not reach (5xx, 429, timeout) skips this run without marking the
  // venue, since RFC 9309 says to assume a full disallow until it answers.
  const robots = await checkRobots(requestedUrl, CRAWLER_USER_AGENT);
  if (robots.status === 'unreachable') {
    console.log(
      JSON.stringify({
        event: 'crawl.robots_unreachable',
        venueId,
        url: requestedUrl,
        reason: robots.reason,
      }),
    );
    const crawlRun = await recordRun(
      {
        id,
        venueId,
        status: 'skipped',
        reason: 'robots_unreachable',
        robotsTxtBlocked: 'unchecked',
        eventsFound: 0,
        eventsInserted: 0,
        errorMessage: `robots.txt unreachable (${robots.reason}); not crawled`,
        durationMs: Date.now() - startedAt,
      },
      fetchLog,
    );
    await alertOnRobotsSkips(crawlRun);
    return noEventsResult(crawlRun);
  }
  if (robots.status === 'disallowed') {
    console.log(
      JSON.stringify({
        event: 'crawl.robots_blocked',
        venueId,
        url: requestedUrl,
      }),
    );
    const crawlRun = await recordRun(
      {
        id,
        venueId,
        status: 'failed',
        reason: 'robots_disallowed',
        robotsTxtBlocked: 'yes',
        eventsFound: 0,
        eventsInserted: 0,
        durationMs: Date.now() - startedAt,
      },
      fetchLog,
    );
    // A test writes the run row only: the venue keeps what Source saved. The
    // column describes the venue's own site, so an API's rule isn't stored.
    if (!test && platformFetcher?.requestsOnly === undefined) {
      await db
        .update(venues)
        .set({
          robotsTxtAllowed: false,
          robotsTxtCheckedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(venues.id, venueId));
    }
    return noEventsResult(crawlRun);
  }

  // Reconcile our own pacing with the site's stated Crawl-delay, once, and
  // thread the result through every request this run makes. Reads the same
  // cached robots.txt the check above already fetched. Null means the site
  // asked for a longer gap than one run can keep, so we skip rather than pace
  // faster than it asked.
  const crawlDelayMs = resolveCrawlDelayMs(
    venue.crawlDelayMs,
    await getCrawlDelayMs(requestedUrl, CRAWLER_USER_AGENT),
    { venueId, url: requestedUrl },
  );
  if (crawlDelayMs === null) {
    const crawlRun = await recordRun(
      {
        id,
        venueId,
        status: 'skipped',
        reason: 'robots_crawl_delay',
        robotsTxtBlocked: 'no',
        eventsFound: 0,
        eventsInserted: 0,
        errorMessage: `robots.txt Crawl-delay exceeds ${CRAWL_DELAY_CAP_MS / 1000}s; not crawled`,
        durationMs: Date.now() - startedAt,
      },
      fetchLog,
    );
    return noEventsResult(crawlRun);
  }

  // Whether robots.txt lets text from a given URL go to an AI model. The
  // venue's own site must allow it, and so must the host the text actually
  // came from: a redirect can land the page elsewhere, and a platform
  // adapter's events come from the platform's host. Verdicts are cached per
  // origin inside robots.ts, so asking per event costs no extra requests.
  // A reader that only calls a licensed API gets no artist adjudication: its
  // acts are already named, and asking the venue's site for permission would
  // be a request it is not meant to make.
  const siteAiUseAllowed =
    platformFetcher?.requestsOnly === undefined &&
    (await isAiUseAllowed(venue.websiteUrl, CRAWLER_USER_AGENT));
  const aiUseAllowedFor = async (
    sourceUrl: string | null | undefined,
  ): Promise<boolean> => {
    if (!siteAiUseAllowed) return false;
    if (!sourceUrl) return true;
    return isAiUseAllowed(sourceUrl, CRAWLER_USER_AGENT);
  };

  // Every adjudication this crawl makes adds its usage here, and the total is
  // written once as an 'artist-adjudication' cost_tracking row in the
  // `finally` below. Never folded into llmCostUsd (extraction only), so the
  // budget counts each adjudication dollar once (lib/adjudication-cost.ts).
  const adjudicationCost = createAdjudicationCost();

  try {
    // Platform fetcher dispatch (#623). If the venue is on a known
    // platform (AEG, Ticketmaster and the rest in dispatch.ts),
    // hit the platform's JSON endpoint directly and skip the HTML
    // retrieval + extraction stages entirely. The dispatcher returns
    // null when no fetcher applies, falling through to the existing
    // HTML → JSON-LD → LLM cascade.
    //
    // Failure semantics: if the platform fetcher throws (network,
    // schema drift, missing config), we let the error bubble into the
    // outer catch, which treats it the same as any other crawl failure
    // (consecutive_failures++, crawl_runs.status='failed'). We do NOT
    // silently fall back to the LLM path on platform errors — the
    // failure mode would be too easy to hide. The crawl.failed alert
    // makes it audible; the operator can manually clear the platform
    // column to revert to LLM if needed (a Plot or Ticketmaster venue is
    // matched by its host: set its Reader to Haiku instead).

    // Local widening of the runExtraction return type to also accept the
    // platform path's strategy values. crawl_runs.extraction_strategy_used
    // is plain text, so the database happily stores 'platform:aeg' alongside
    // 'structured_data' / 'llm'; this type just lets the TS compiler
    // recognize both branches as compatible.
    type ExtractionResult = {
      normalizedEvents: NormalizedEvent[];
      strategy: 'structured_data' | 'llm' | `platform:${PlatformSource}`;
      tokenUsage: TokenUsage | undefined;
    };
    let extraction: ExtractionResult;
    let httpStatus: number | null;
    let pageHash: string | null;
    let resolvedMode: 'http' | 'browser';
    // Where a platform adapter's event text actually came from (its API, and
    // any page it read, after redirects), which can differ from the public
    // link each event carries.
    let payloadSourceUrls: string[] = [];

    if (platformFetcher) {
      const platformResult = await platformFetcher.fetch(venue, {
        crawlDelayMs,
        perRequestTimeoutMs: PLATFORM_PER_REQUEST_TIMEOUT_MS,
        overallTimeoutMs: platformOverallTimeoutMs(platformFetcher, {
          crawlDelayMs,
        }),
        budgetFollowsCrawlDelay: true,
        fetchLog,
        onPageProgress: reportPageProgress,
      });
      extraction = {
        normalizedEvents: platformResult.events,
        strategy: `platform:${platformFetcher.source}`,
        tokenUsage: undefined,
      };
      // Platform path has no HTML byte stream to hash + no upstream HTTP
      // status to record. The crawl_runs columns are nullable so we leave
      // them empty for these rows — the extraction_strategy_used column
      // ('platform:aeg') is the discriminator that tells operators the
      // row came from a platform fetcher.
      httpStatus = null;
      pageHash = null;
      payloadSourceUrls = [
        platformResult.sourceUrl,
        ...(platformResult.readUrls ?? []),
      ];
      // resolvedMode is only used by the existing crawlMode auto-detect
      // venue-update at line ~702; for platform venues we don't want to
      // touch crawlMode, so the value here is functionally a no-op as
      // long as the venue already has a crawlMode set (it does — all
      // onboarded AEG venues were 'browser' before this PR).
      resolvedMode = venue.crawlMode ?? 'browser';
      console.log(
        JSON.stringify({
          event: 'crawl.platform_fetch',
          venueId,
          source: platformFetcher.source,
          endpoint: platformResult.sourceUrl,
          eventsFound: platformResult.events.length,
          meta: platformResult.meta,
        }),
      );
    } else {
      // Existing HTML → JSON-LD → LLM cascade. Branches by venue.crawlMode:
      //   'browser' → Playwright direct
      //   'http'    → HTTP-only (no browser fallback on error)
      //   null      → auto-detect: HTTP first, fall back to browser
      let fetchResult: FetchResult;

      if (venue.crawlMode === 'browser') {
        fetchResult = await fetchPage(
          venue.websiteUrl,
          await getBrowser(),
          crawlDelayMs,
          venue.crawlWaitUntil,
          venue.crawlWaitForSelector ?? undefined,
          fetchLog,
        );
        resolvedMode = 'browser';
      } else {
        // crawlMode is 'http' or null (auto-detect: HTTP first)
        let httpResult: FetchResult | null = null;
        try {
          httpResult = await fetchPageHttp(
            venue.websiteUrl,
            crawlDelayMs,
            fetchLog,
          );
        } catch (httpErr) {
          // A robots.txt verdict on a redirect is not an HTTP-mode problem the
          // browser could solve: retrying would fetch what we just declined.
          if (
            venue.crawlMode === 'http' ||
            httpErr instanceof CrawlSkipError ||
            httpErr instanceof RobotsDisallowedError
          ) {
            throw httpErr; // forced HTTP — no browser fallback
          }
          // auto-detect: HTTP failed, will fall through to browser below
        }

        if (httpResult !== null) {
          fetchResult = httpResult;
          resolvedMode = 'http';
        } else {
          // auto-detect: HTTP threw — fall back to browser
          fetchResult = await fetchPage(
            venue.websiteUrl,
            await getBrowser(),
            crawlDelayMs,
            venue.crawlWaitUntil,
            venue.crawlWaitForSelector ?? undefined,
            fetchLog,
          );
          resolvedMode = 'browser';
        }
      }

      // The cascade reads one listing page. An auto-detect browser re-read
      // below is the same page again, so it is not a second one.
      reportPageProgress(1, 1);

      const { html, finalUrl } = fetchResult;
      httpStatus = fetchResult.httpStatus;

      if (venue.debugCaptureHtml) {
        logDebugHtmlCapture(html, {
          venueId,
          venueSlug: venue.slug,
          crawlRunId: id,
          mode: resolvedMode,
          finalUrl,
          httpStatus,
        });
      }

      pageHash = hashPage(html);

      const [lastRun] = await db
        .select({
          pageHash: crawlRuns.pageHash,
          createdAt: crawlRuns.createdAt,
        })
        .from(crawlRuns)
        .where(
          and(
            eq(crawlRuns.venueId, venueId),
            eq(crawlRuns.status, 'success'),
            // A test or trial run stored nothing, so its hash must not make
            // the first real crawl of a venue read as an unchanged page.
            eq(crawlRuns.trial, false),
          ),
        )
        .orderBy(desc(crawlRuns.createdAt))
        .limit(1);

      // A trial always re-extracts: an unchanged page is exactly what it is
      // there to test.
      if (
        !force &&
        !trial &&
        !test &&
        shouldSkipUnchangedPage({
          hashMatches:
            lastRun?.pageHash !== undefined &&
            lastRun.pageHash !== null &&
            lastRun.pageHash === pageHash,
          lastSuccessAt: lastRun?.createdAt ?? null,
          now: startedAtDate,
        })
      ) {
        console.log(
          JSON.stringify({
            event: 'crawl.skipped',
            venueId,
            url: venue.websiteUrl,
          }),
        );
        const crawlRun = await recordRun(
          {
            id,
            venueId,
            status: 'skipped',
            reason: 'page_unchanged',
            httpStatusCode: httpStatus,
            robotsTxtBlocked: 'no',
            pageHash,
            eventsFound: 0,
            eventsInserted: 0,
            durationMs: Date.now() - startedAt,
          },
          fetchLog,
        );
        await db
          .update(venues)
          .set({
            lastCrawledAt: new Date(),
            consecutiveFailures: 0,
            robotsTxtAllowed: true,
            robotsTxtCheckedAt: new Date(),
            ...(venue.crawlMode === null ? firstPickModeSet(resolvedMode) : {}),
            updatedAt: new Date(),
          })
          .where(eq(venues.id, venueId));
        // Page-hash skip path (#607): the page is byte-identical to the last
        // successful crawl, so by definition every event present then is still
        // present now. Refresh last_seen_at + clear any stale first_missing_at
        // on all upcoming events for this venue. Filtering by date >= today
        // matches the API surface — past events never go stale.
        await markEventsSeenForVenue(venueId, startedAtDate);
        return noEventsResult(crawlRun);
      }

      // Extract events. In auto-detect mode, only check JSON-LD on the HTTP HTML
      // before deciding to fall back — avoids paying an LLM call on HTTP markup
      // that a JS-rendered venue won't populate anyway.
      if (venue.crawlMode === null && resolvedMode === 'http') {
        // Same pre-browser structured check as runExtraction: JSON-LD first,
        // then the Ticketure hydration payload. Finding either means the HTTP
        // markup already carries the listings, so the browser fetch below is
        // pure cost.
        const httpJsonLdEvents = extractJsonLd(html, finalUrl, venue.timezone);
        const httpStructuredEvents =
          httpJsonLdEvents.length > 0
            ? httpJsonLdEvents
            : extractTicketure(html, finalUrl, venue.timezone);
        if (httpStructuredEvents.length > 0) {
          extraction = {
            normalizedEvents: httpStructuredEvents,
            strategy: 'structured_data' as const,
            tokenUsage: undefined,
          };
        } else {
          // No structured data on HTTP HTML — fall back to browser before invoking LLM.
          // The crawlDelayMs fires inside both fetchPageHttp (above) and fetchPage (here),
          // which is intentional: each request to the venue's origin deserves its own delay.
          const browserResult = await fetchPage(
            venue.websiteUrl,
            await getBrowser(),
            crawlDelayMs,
            venue.crawlWaitUntil,
            venue.crawlWaitForSelector ?? undefined,
            fetchLog,
          );
          if (venue.debugCaptureHtml) {
            logDebugHtmlCapture(browserResult.html, {
              venueId,
              venueSlug: venue.slug,
              crawlRunId: id,
              mode: 'browser',
              finalUrl: browserResult.finalUrl,
              httpStatus: browserResult.httpStatus,
            });
          }
          extraction = await runExtraction(
            browserResult.html,
            browserResult.finalUrl,
            venue.timezone,
            await aiUseAllowedFor(browserResult.finalUrl),
            llmBudget,
            venueId,
          );
          resolvedMode = 'browser';
        }
      } else {
        extraction = await runExtraction(
          html,
          finalUrl,
          venue.timezone,
          await aiUseAllowedFor(finalUrl),
          llmBudget,
          venueId,
        );
      }
    }

    const { strategy, tokenUsage } = extraction;

    // Cross-venue presale filter — drop "Artist AT OTHER VENUE" rows so the
    // host venue's crawl owns the canonical row (see issue #605). Emits a
    // structured log per skip for auditability.
    //
    // Feed `rawTitle` (the verbatim source headline) into the filter, not
    // the cleaned `title`. The LLM extractor strips listing decoration like
    // "AEG Presents Connor Price & Nic D AT MISSION BALLROOM" down to
    // "AEG Presents Connor Price & Nic D" when populating `title`, dropping
    // the exact "AT MISSION BALLROOM" marker the regex needs. `rawTitle` is
    // required on NormalizedEvent and is populated by every extractor (LLM
    // tool schema; JSON-LD and platform JSON mirror title into rawTitle at
    // the extractor seam) so the filter always sees the verbatim string.
    // See issue #826.
    // Decode HTML entities in the title pair before anything reads them.
    // Cervantes' feed serves entity-encoded headlines (`&amp;`, `&#8217;`)
    // that reached `events.title` verbatim and rendered as literal
    // `&#8217;` to consumers. Description already decodes at the extractor
    // seam; titles had no equivalent pass.
    //
    // This runs BEFORE the cross-venue filter, not after, because the
    // filter compares the marker text against venue names character by
    // character — an encoded "AT FIDDLER&#8217;S GREEN AMPHITHEATRE" never
    // matches the seeded "Fiddler's Green Amphitheatre" under any of the
    // filter's comparison forms, so the presale row leaked through as a
    // duplicate of the host venue's own listing. Decoding first fixes the
    // display bug and closes that filter blind spot in one pass (#1338).
    // `rawTitle` is typed as required on NormalizedEvent but is absent on
    // some real extractor outputs, so it is decoded only when present rather
    // than assumed — calling `.replace` on an undefined throws and takes the
    // whole run to `failed`. The filter call below is the softer half of the
    // same problem: it doesn't throw, it just matches the wrong string.
    const decodedEvents = extraction.normalizedEvents.map((evt) => ({
      ...evt,
      title: decodeHtmlEntities(evt.title),
      ...(typeof evt.rawTitle === 'string'
        ? { rawTitle: decodeHtmlEntities(evt.rawTitle) }
        : {}),
    }));

    const survivingEvents = decodedEvents.filter((evt) => {
      const match = detectCrossVenuePresale({
        // `rawTitle` is typed as required but is absent on some real extractor
        // outputs. An undefined here doesn't throw — the regex coerces it to
        // the literal "undefined" — it silently tests the wrong string, so the
        // filter quietly stops catching presale markers for that source.
        title: evt.rawTitle ?? evt.title,
        sourceVenueId: venueId,
        sourceVenueName: venue.name,
        ticketUrl: evt.ticketUrl,
        candidates: crossVenueCandidates,
      });
      if (!match) return true;
      console.log(
        JSON.stringify({
          event: 'crawler.skip_cross_venue',
          sourceUrl: evt.sourceUrl,
          sourceVenueSlug: venue.slug,
          matchedVenueSlug: match.matchedVenueSlug,
          matchedVenueName: match.matchedVenueName,
          reason: match.reason,
          title: evt.title,
          rawTitle: evt.rawTitle,
        }),
      );
      return false;
    });

    // A test crawl stops here, with the shows read and nothing kept. This one
    // return is what guarantees it writes no event, artist, price or venue
    // column: everything below this point (the upsert, artist projection,
    // stale-event marking, the venue's success update and the count alerts) is
    // the ordinary crawl's. Only the run row and the extraction cost are
    // recorded, and the result goes back for the trigger.
    if (test) {
      const testCostUsd = tokenUsage
        ? calculateCost(tokenUsage, LLM_EXTRACTION_MODEL)
        : null;
      const crawlRun = await recordRun(
        {
          id,
          venueId,
          ...(survivingEvents.length === 0
            ? { status: 'partial' as const, reason: 'no_events_found' as const }
            : { status: 'success' as const }),
          httpStatusCode: httpStatus,
          robotsTxtBlocked: 'no',
          extractionStrategyUsed: strategy,
          pageHash,
          eventsFound: survivingEvents.length,
          eventsUsable: survivingEvents.length,
          eventsInserted: 0,
          eventsUpdated: 0,
          llmCostUsd: testCostUsd,
          durationMs: Date.now() - startedAt,
        },
        fetchLog,
      );
      if (tokenUsage && testCostUsd !== null) {
        // The run row is written already, so a failed cost row must not reach
        // the catch below, which would record the same run id a second time.
        try {
          await db.insert(costTracking).values({
            service: 'claude',
            costUsd: testCostUsd.toFixed(6),
            tokensUsed: String(
              tokenUsage.inputTokens + tokenUsage.outputTokens,
            ),
            metadata: JSON.stringify({
              crawlRunId: id,
              venueId,
              ...tokenUsage,
            }),
          });
        } catch (costErr: unknown) {
          console.error(
            JSON.stringify({
              event: 'crawl.test_cost_insert_failed',
              venueId,
              error: String(costErr),
            }),
          );
        }
      }
      return {
        ...crawlRun,
        insertedEventIds: [],
        testResult: buildTestResult({
          strategy,
          shows: survivingEvents,
          costUsd: testCostUsd,
          crawlRunId: id,
          durationMs: Date.now() - startedAt,
        }),
      };
    }

    // Every extraction path now REPORTS who it saw (`observedPerformers`) and
    // this one stage DECIDES who is on the bill. Running it here, after the
    // cross-venue filter, keeps the decision identical across JSON-LD, LLM,
    // Ticketure and the platform fetchers, and means a skipped listing never
    // costs an adjudication call. `evt.artist` is left alone throughout — it
    // is the event's display string, and `canonical_artist` (the live dedup
    // key) is computed from it downstream.
    //
    // Step 2 of the ladder costs an LLM call, and a listing that names nobody
    // names nobody every night — re-adjudicating it on each crawl would buy
    // the identical verdict forever. So a stored verdict is reused whenever
    // the adjudicator's ACTUAL INPUTS are unchanged: it reads title and
    // description and nothing else, so equal inputs cannot produce a
    // different answer. Gated on canonical_headliners being non-null, which
    // is precisely "the ladder has ruled on this row before".
    //
    // Load existing UPCOMING events for this venue. Keyed by
    // (canonical_artist, date, show_time) — the dedup key (#1053) — so a
    // re-extraction with a different billing title hits the row stored under
    // the same headliner + date + time. The same map is reused below for
    // hash comparison and insert/update classification; one query, because
    // it depends only on venueId.
    //
    // status='upcoming' filter mirrors the ON CONFLICT target's predicate
    // (the partial UNIQUE index in 0057). Without it, an admin-cancelled
    // row would still appear in existingMap — and a fresh extraction of
    // the same show would be incorrectly classified as an update (when
    // it should INSERT a new upcoming row alongside the cancelled one),
    // and changedVerified would fire spurious alerts for source-data
    // changes on rows the admin has already cancelled.
    const existingRows = await db
      .select({
        id: events.id,
        canonicalArtist: events.canonicalArtist,
        canonicalTitle: events.canonicalTitle,
        date: events.date,
        doorsTime: events.doorsTime,
        showTime: events.showTime,
        title: events.title,
        description: events.description,
        headliners: events.headliners,
        supportingArtists: events.supportingArtists,
        canonicalHeadliners: events.canonicalHeadliners,
        canonicalSupporting: events.canonicalSupporting,
        sourceHash: events.sourceHash,
        verified: events.verified,
        eventUrl: events.eventUrl,
        updatedAt: events.updatedAt,
        manual: events.manual,
        lineupEditedAt: events.lineupEditedAt,
        billMergedNames: events.billMergedNames,
        hiddenFromConsumer: events.hiddenFromConsumer,
      })
      .from(events)
      .where(and(eq(events.venueId, venueId), eq(events.status, 'upcoming')));

    const existingMap = new Map(
      existingRows.map(
        (row) =>
          [dedupKey(row.canonicalArtist, row.date, row.showTime), row] as const,
      ),
    );

    // The stored row of the same show page, title, date and time, whatever act
    // the extractor credits tonight. Alignment (below) lands such a listing on
    // that row, so its stored verdict is the one to reuse; without this the
    // artist-keyed lookup would miss and pay for a new one every night.
    const sameShowPage = (evt: NormalizedEvent) => {
      const page = normalizeTicketUrl(evt.eventUrl);
      if (page === null || isListingPageUrl(page, [evt.sourceUrl])) {
        return undefined;
      }
      const rows = existingRows.filter(
        (row) =>
          row.eventUrl === page &&
          row.date === evt.date &&
          row.title === evt.title &&
          showTimeKey(row.showTime) === showTimeKey(evt.showTime),
      );
      return rows.length === 1 ? rows[0] : undefined;
    };

    let adjudicationCount = 0;
    let adjudicationReuseCount = 0;
    // Rows re-ruled because their stored bill may predate the flattened-name
    // escalation; each is written below even when its bill is unchanged.
    const reRuledKeys = new Set<string>();
    const normalizedEvents: NormalizedEvent[] = [];
    // Every URL the platform payload came from must allow AI use. Asked once
    // per run, not per event.
    let payloadVerdict: Promise<boolean> | null = null;
    const payloadAiUseAllowed = (): Promise<boolean> =>
      (payloadVerdict ??= (async () => {
        for (const sourceUrl of payloadSourceUrls) {
          if (!(await aiUseAllowedFor(sourceUrl))) return false;
        }
        return true;
      })());

    // The adjudicator this event may use, or null when the run's LLM budget
    // stopped it or a page it came from closes AI use.
    const adjudicatorFor = async (
      evt: NormalizedEvent,
    ): Promise<Adjudicator | null> =>
      !llmStopped &&
      (await aiUseAllowedFor(evt.sourceUrl)) &&
      (await payloadAiUseAllowed())
        ? adjudicationCost.adjudicate
        : null;

    for (const listed of survivingEvents) {
      const eventKey = dedupKey(
        canonicalizeArtist(listed.artist),
        listed.date,
        listed.showTime,
      );
      const prior = existingMap.get(eventKey) ?? sameShowPage(listed);
      // An unsure "not a concert" hides a new show and flags it for an admin,
      // but a stored show is neither hidden nor flagged by a re-crawl. On one
      // that fans can see, the verdict would only empty its lineup, so it is
      // left out and the bill is derived as usual.
      const { isConcert: _unsure, ...unruled } = listed;
      const evt: NormalizedEvent =
        listed.isConcert === false &&
        listed.reviewNeeded === true &&
        prior?.hiddenFromConsumer === false
          ? unruled
          : listed;
      // A stored bill that may predate the flattened-name escalation
      // ("Galdive & rum.gold" stored whole) is re-ruled once, and only when an
      // adjudicator can actually answer: re-deriving without one just lands on
      // the same fallback and would cost the reuse for nothing.
      const reRule =
        !force &&
        prior !== undefined &&
        prior.canonicalHeadliners !== null &&
        isUnruledFlattening(
          evt.observedPerformers,
          prior.headliners,
          prior.updatedAt,
        ) &&
        (await adjudicatorFor(evt)) !== null;
      // `force` re-runs the ladder from scratch, matching what it does to the
      // source-hash skip below. An extractor newly reporting isConcert:false
      // still goes through the ladder, so step 0 can retire a stored verdict.
      //
      // `wouldAdjudicate` keeps the reuse gate to the one case reuse is for:
      // an extraction with no usable performer signal, where the ladder can
      // only reach the LLM. A source that newly starts emitting a performer
      // field runs the ladder again — step 1 is free, and the venue's own
      // structured answer outranks a stored LLM verdict.
      if (
        !force &&
        wouldAdjudicate(evt) &&
        prior !== undefined &&
        prior.canonicalHeadliners !== null &&
        !reRule &&
        prior.title === evt.title &&
        (prior.description ?? undefined) === evt.description
      ) {
        adjudicationReuseCount += 1;
        // `isConcert` is passed through rather than reconstructed from the
        // stored row. This branch only runs when the extractor did not say
        // false, and the projection below independently excludes anything in
        // `hidden_event_keys` — so an admin hide is already honoured without
        // this loop having to read it back.
        // Openers are re-merged rather than copied. The reuse key is
        // (title, description) — exactly the adjudicator's inputs — so it is
        // blind to a change in a field the adjudicator never reads. Ticketure
        // parses openers out of prose and sets no description, so a bill that
        // adds an opener would otherwise keep the stale list forever.
        //
        // Merged, not replaced: the stored list is itself a merge, and nothing
        // on the row separates the verdict's openers from the last crawl's
        // observed ones. Replacing would delete openers the adjudicator read
        // out of a description, which the LLM extractor's events do carry. The
        // cost is that an opener REMOVED at the source lingers until the title
        // or description changes and the verdict is re-derived. Keeping a stale
        // name is the lesser harm, and it is the same call step 2 makes.
        const merged = mergeObservedSupporting(
          prior.headliners ?? [],
          prior.supportingArtists ?? [],
          evt.observedSupportingArtists,
        );
        if (!prior.headliners) {
          // NULL is "no verdict" and stays exactly that (never []).
          normalizedEvents.push({
            ...evt,
            headliners: prior.headliners,
            supportingArtists: merged,
          });
          continue;
        }
        // A verdict stored before the "with" rule existed still listed the act
        // after "with" as a co-headliner; the reused bill gets the same rule.
        const reused = withBillingApplied(evt, prior.headliners, merged);
        normalizedEvents.push({
          ...evt,
          headliners: reused.headliners,
          supportingArtists: reused.supportingArtists,
        });
        continue;
      }
      const derived = await deriveArtists(evt, await adjudicatorFor(evt));
      if (derived.adjudicated) adjudicationCount += 1;
      // A re-ruled row is written even when the verdict matches the stored
      // bill ("Iron & Wine" ruled one act): the write moves its updated_at
      // past the cutoff, so it is never re-ruled again.
      if (reRule && derived.adjudicated) reRuledKeys.add(eventKey);
      normalizedEvents.push({
        ...evt,
        headliners: derived.headliners,
        supportingArtists: derived.supportingArtists,
        isConcert: derived.isConcert,
      });
    }
    if (adjudicationCount > 0 || adjudicationReuseCount > 0) {
      console.log(
        JSON.stringify({
          event: 'crawler.artists_adjudicated',
          venueSlug: venue.slug,
          adjudicated: adjudicationCount,
          // A healthy steady state is `reused` climbing while `adjudicated`
          // stays near zero. `adjudicated` staying high across nightly crawls
          // means the reuse key is missing — most likely a source whose title
          // or description churns between crawls.
          reused: adjudicationReuseCount,
          total: survivingEvents.length,
        }),
      );
    }

    // Upsert events — insert on first crawl, update mutable fields on re-crawl
    let eventsInserted = 0;
    let eventsUpdated = 0;
    // DB ids of rows this run INSERTED (not updated) — recovered from the
    // upsert's RETURNING clause by checking each returned (canonical_artist,
    // date, show_time) key against existingMap. Feeds the Spotify fan-out (#763 §10.1).
    const insertedEventIds: string[] = [];
    // Admin 4a-2: the id of every row this run upserted, by dedup key, so its
    // `event_artists` rows are rebuilt once `projectArtists` has run.
    const upsertedIdByKey = new Map<string, string>();
    // Admin 4a: keys of listings routed to a merge target. Their bill names
    // the target's show, whose lineup is the target's own, so it is not
    // projected.
    const mergedListingKeys = new Set<string>();
    // Track (canonical_artist, date, show_time) tuples seen this run so the
    // stale-event detection below can refresh last_seen_at for them. Includes
    // both freshly-inserted and unchanged-hash events — "seen" means "the
    // venue's page still advertised this show." Keyed by canonical_artist +
    // show_time (the new dedup key, #1053) so billing-title variants of the
    // same show don't cause Pass 2 to stamp the row missing on the
    // re-extraction that chose a different title.
    const seenEventCoords: {
      canonicalArtist: string;
      date: string;
      showTime: string | null;
    }[] = [];
    if (normalizedEvents.length > 0) {
      // Compute sourceHash for each extracted event, then deduplicate by
      // (canonical_artist, date, show_time). LLM extraction can return the
      // same listing twice with slightly different artist-substring choices
      // on compound titles. Both rows have the same canonical_artist (post
      // #643 canonicalization is stable across substrings) and the same
      // show_time, so the second would hit the ON CONFLICT and fail with
      // "cannot affect row a second time." The in-memory dedup drops it
      // before the upsert. (#1053)
      const seenEventKeys = new Set<string>();
      const enriched = normalizedEvents
        .map((event) => ({
          ...event,
          canonicalArtist: canonicalizeArtist(event.artist),
          // Set by the derivation ladder above, which is the ONLY authority on
          // who is on the bill. An empty list is a real answer — it means no
          // performer was named, and the artists projection skips the row
          // rather than inheriting the title. The old fallback to [artist] is
          // exactly what put 222 event titles into the projection, so there is
          // deliberately no fallback here. NOTHING splits `artist` on
          // punctuation: "Iron & Wine" is one act.
          // NULL is preserved rather than flattened to []: it is the ladder's
          // no-verdict signal (adjudicator outage), and the ON CONFLICT clause
          // below keeps the stored bill on it. Flattening here would spend the
          // outage as a real "nobody is billed" answer.
          headliners: event.headliners ?? null,
          canonicalSupporting:
            event.supportingArtists === null ||
            event.supportingArtists === undefined
              ? null
              : canonicalizeSupporting(event.supportingArtists),
          // Lock-step pair with headliners (#1203), through the same
          // canonicalizer that backs canonical_supporting. That canonicalizer
          // dedupes and sorts, so this is a set-like match surface, not a
          // positional mirror of headliners. Any code path that writes
          // headliners MUST also write canonical_headliners.
          canonicalHeadliners:
            event.headliners === null || event.headliners === undefined
              ? null
              : canonicalizeSupporting(event.headliners),
          canonicalTitle: canonicalizeTitle(event.title),
          sourceHash: hashEvent({
            title: event.title,
            date: event.date,
            // Normalize time formats before hashing so a source emitting
            // 'HH:MM' one crawl and 'HH:MM:SS' the next (or vice-versa)
            // does not churn the hash and fire a false
            // crawl.verified_event_changed. Same rationale as excluding
            // `artist` from the hash (#825); showTimeKey collapses the
            // format variants a real listing change wouldn't. (#1053)
            doorsTime: showTimeKey(event.doorsTime),
            showTime: showTimeKey(event.showTime),
          }),
        }))
        // Defensive: drop any event whose title canonicalizes to '' before
        // the dedup filter below. canonicalizeTitle returns '' for empty /
        // non-string / whitespace-only input. (#821 R3)
        .filter((evt) => evt.canonicalTitle !== '')
        // Defensive: drop any event whose canonical_artist is '' — empty
        // canonical_artist would collapse all no-artist events on the same
        // date into a single ('|YYYY-MM-DD|') key, risking spurious UNIQUE
        // violations against events_venue_date_canonical_artist_showtime_idx.
        // Mirror the canonical_title guard's rationale. (#1053)
        .filter((evt) => evt.canonicalArtist !== '');

      // One night is one row. A listing that is the same night as a stored
      // row, or as another listing in this crawl (an untimed copy of a timed
      // show, "Rossi" and "Rossi."), takes that row's key so the upsert below
      // updates it instead of inserting a second one. A stored untimed row a
      // timed listing now dates gets its time first, and existingMap follows,
      // so the insert/update counts and the verified-change check see the row
      // under its new key.
      //
      // A listing with no same-night row lands on the date's one show added
      // by hand when the two bills share an act and the times agree
      // (`manualLandingTarget`): the upsert then
      // updates that row under the protections a manual row already has
      // (`listingOwned`, `billOwned`), `manual` stays true, and its lineup is
      // rebuilt like any upserted row's.
      //
      // A listing the extractor credits to a different act than last night
      // still lands on its stored row when it is the same show page
      // (`samePageTarget`), so that rewording does not change the show's link.
      // The venue's own calendar is not a show page, whoever links to it.
      const listingPages = [
        venue.websiteUrl,
        ...new Set(enriched.map((event) => event.sourceUrl)),
      ];
      const { aligned, promotions } = alignToNights(
        enriched,
        existingRows,
        (url) => {
          const page = normalizeTicketUrl(url);
          return isListingPageUrl(page, listingPages) ? null : page;
        },
      );
      for (const promotion of promotions) {
        // Admin 4a: this also applies to a manual row. It only joins a
        // listing to the same night (an empty time, or a morning misread of
        // an evening show); skipping it would list the show twice.
        await db
          .update(events)
          .set({ showTime: promotion.showTime, updatedAt: new Date() })
          .where(eq(events.id, promotion.id));
        // Found first, changed after: a Map iterator also visits entries added
        // while it runs, so rekeying inside the loop would never end.
        const stored = [...existingMap].find(
          ([, row]) => row.id === promotion.id,
        );
        if (stored) {
          const [key, row] = stored;
          existingMap.delete(key);
          existingMap.set(
            dedupKey(row.canonicalArtist, row.date, promotion.showTime),
            { ...row, showTime: promotion.showTime },
          );
        }
      }
      const eventsWithHashes = aligned
        // The hash covers the time, and alignment may have changed it: hash
        // what will be stored, so a stable listing does not look changed to
        // the row it folded into on every crawl.
        .map((evt) => ({
          ...evt,
          sourceHash: hashEvent({
            title: evt.title,
            date: evt.date,
            doorsTime: showTimeKey(evt.doorsTime),
            showTime: showTimeKey(evt.showTime),
          }),
        }))
        // A duplicate-night merge folded names into this row's bill from a
        // row it deleted; the listing never names them, so put them back
        // before the bill is compared or written. Compared with the stored
        // bill they are no change, so a stable listing still skips the write.
        .map((evt) => {
          const stored = existingMap.get(
            dedupKey(evt.canonicalArtist, evt.date, evt.showTime),
          );
          if (!stored || stored.manual || stored.lineupEditedAt !== null) {
            return evt;
          }
          const bill = withMergedNames(
            {
              headliners: evt.headliners,
              supportingArtists: evt.supportingArtists ?? null,
              canonicalHeadliners: evt.canonicalHeadliners,
              canonicalSupporting: evt.canonicalSupporting,
            },
            stored.billMergedNames,
          );
          return bill === null ? evt : { ...evt, ...bill };
        })
        .filter((evt) => {
          const key = dedupKey(evt.canonicalArtist, evt.date, evt.showTime);
          if (seenEventKeys.has(key)) return false;
          seenEventKeys.add(key);
          return true;
        });

      // Notify admin when a verified event's source data has changed.
      //
      // Compare the underlying fields directly rather than the stored
      // sourceHash. The hash function has changed over time (e.g. #1053
      // added showTimeKey normalization), so a row hashed under an older
      // scheme has a sourceHash that no longer equals the current hash of
      // identical source data — firing a spurious verified_event_changed
      // on the first crawl after every hash-scheme change (#1124). Field
      // comparison is stable across hash-scheme changes: it fires only on
      // a real change to title, doors time, or show time. Times are run
      // through showTimeKey so a pure 'HH:MM' ↔ 'HH:MM:SS' format shift
      // (same rationale as the hash) does not count as a change. The
      // null-hash guard is retained: a row with no stored hash predates
      // hash tracking entirely and must not alert on backfill.
      const changedVerified = eventsWithHashes.filter((evt) => {
        const existing = existingMap.get(
          dedupKey(evt.canonicalArtist, evt.date, evt.showTime),
        );
        // Admin 4a: a manual row keeps what the admin typed, so a listing
        // that words it differently is expected, not a change to alert on.
        if (
          !existing ||
          existing.manual ||
          existing.verified !== true ||
          existing.sourceHash === null
        ) {
          return false;
        }
        return (
          existing.title !== evt.title ||
          showTimeKey(existing.doorsTime) !== showTimeKey(evt.doorsTime) ||
          showTimeKey(existing.showTime) !== showTimeKey(evt.showTime)
        );
      });

      if (changedVerified.length > 0) {
        await db.insert(notifications).values(
          changedVerified.map((e) => ({
            type: 'admin_alert' as const,
            category: 'crawl.verified_event_changed',
            title: `Verified event may have changed: ${venue.name}`,
            body: `Verified event may have changed: "${e.title}" at ${venue.name} on ${e.date}`,
            metadata: JSON.stringify({ venueId, crawlRunId: id }),
          })),
        );
      }

      // Every event the venue still advertises this run — both newly inserted
      // and unchanged-and-skipped — counts as "seen" for stale detection.
      // Populating before the upsert filter keeps the keys correct even when
      // the upsert path is skipped because every hash matched. Push a
      // DB-comparable show_time: normalize empty string to null so the value
      // matches what Postgres stores (the `time` cast rejects empty strings).
      for (const evt of eventsWithHashes) {
        seenEventCoords.push({
          canonicalArtist: evt.canonicalArtist,
          date: evt.date,
          showTime: evt.showTime && evt.showTime !== '' ? evt.showTime : null,
        });
      }

      // Only upsert events that are new or have changed content. A forced
      // reprocess re-upserts every event regardless of source hash, so
      // re-extracted fields not covered by the hash (e.g. supportingArtists)
      // get written back even when title/date/times are unchanged.
      const eventsToUpsert = force
        ? eventsWithHashes
        : eventsWithHashes.filter((evt) => {
            const existing = existingMap.get(
              dedupKey(evt.canonicalArtist, evt.date, evt.showTime),
            );
            if (!existing) return true; // new event
            // Re-ruled once (see reRuledKeys): written so its updated_at
            // records that the ruling happened.
            if (
              reRuledKeys.has(
                dedupKey(evt.canonicalArtist, evt.date, evt.showTime),
              )
            ) {
              return true;
            }
            // event_url is not part of sourceHash, so a row stored before
            // the extractor could name a show's own page would never be
            // rewritten by the hash check alone — leaving the "Get tickets"
            // CTA on the venue's calendar index forever (#1152).
            if (
              existing.eventUrl === null &&
              normalizeTicketUrl(evt.eventUrl) !== null
            ) {
              return true;
            }
            // Same escape hatch for the derived bill. Neither the headliner
            // nor the supporting columns are part of sourceHash, so a source
            // that newly starts naming its performers — or an adjudicator
            // that changes its mind, or a listing that adds an opener — would
            // never reach the upsert while the title and times sat still.
            // NULL is the no-verdict case and is deliberately not a change:
            // it must never trigger a write that preserves the stored value
            // anyway.
            // Compared element-wise rather than by joining on a delimiter:
            // canonicalizeArtist strips diacritics and collapses whitespace but
            // preserves punctuation, so a name containing the delimiter would
            // make two different bills compare equal and suppress the write.
            const billChanged = (
              derived: string[] | null,
              stored: unknown,
            ): boolean => {
              // Admin 4a: the upsert never writes a manual or saved bill, so
              // a listing that bills it differently is not a reason to write.
              if (existing.manual || existing.lineupEditedAt !== null) {
                return false;
              }
              if (derived === null) return false;
              if (!Array.isArray(stored) || stored.length !== derived.length) {
                return true;
              }
              return derived.some((name, idx) => stored[idx] !== name);
            };
            if (
              billChanged(evt.canonicalHeadliners, existing.canonicalHeadliners)
            ) {
              return true;
            }
            // Supporting is narrower than headliners on one transition: a
            // stored NULL becoming an empty array is not worth a write.
            // Nothing downstream distinguishes "no openers" from "no verdict
            // on openers" — unlike the headliner columns, where empty is the
            // ruling that suppresses genre tagging and the artist projection.
            if (
              (evt.canonicalSupporting ?? []).length > 0 ||
              Array.isArray(existing.canonicalSupporting)
            ) {
              if (
                billChanged(
                  evt.canonicalSupporting,
                  existing.canonicalSupporting,
                )
              ) {
                return true;
              }
            }
            return (
              existing.sourceHash === null ||
              existing.sourceHash !== evt.sourceHash
            ); // null hash backfill or content changed
          });

      if (eventsToUpsert.length > 0) {
        const eventValues = eventsToUpsert.map((event) => {
          // Empty-string normalization matches doorsTime/showTime so an
          // extractor that yields '' (some LLM/JSON-LD paths do) doesn't
          // persist as a non-null empty URL. Without this, ticketUrl=''
          // ends up paired with ticketLinks=null (deriveTicketLinks treats
          // '' as missing) and downstream consumers can't tell the two
          // states apart. Compute once and reuse so both columns agree.
          // An extractor that hands back the venue's own calendar index as
          // a ticketUrl masks a good per-event eventUrl, because the
          // consumer CTA prefers ticketUrl. Drop it so the CTA falls
          // through to the show's own page (#1152).
          const candidateTicketUrl = normalizeTicketUrl(event.ticketUrl);
          const normalizedTicketUrl = isListingPageUrl(candidateTicketUrl, [
            venue.websiteUrl,
            event.sourceUrl,
          ])
            ? null
            : candidateTicketUrl;
          return {
            venueId,
            title: event.title,
            artist: event.artist,
            // Lock-step pair with canonicalHeadliners (#1203), both computed
            // in the enrichment map above. All four artist columns carry NULL
            // through as the ladder's no-verdict signal — flattening any one
            // of them to [] here would break the lock-step and let the upsert
            // preserve a bill while wiping its openers.
            headliners: event.headliners,
            canonicalHeadliners: event.canonicalHeadliners,
            supportingArtists: event.supportingArtists ?? null,
            // Lock-step pair with supportingArtists (#763): computed via
            // canonicalizeSupporting in the enrichment map above. Any code
            // path that writes supporting_artists MUST also write
            // canonical_supporting.
            canonicalSupporting: event.canonicalSupporting,
            tourName: event.tourName ?? null,
            canonicalArtist: event.canonicalArtist,
            canonicalTitle: event.canonicalTitle,
            date: event.date,
            doorsTime:
              event.doorsTime && event.doorsTime !== ''
                ? event.doorsTime
                : null,
            showTime:
              event.showTime && event.showTime !== '' ? event.showTime : null,
            ticketUrl: normalizedTicketUrl,
            // Derived from (ticketUrl + venue context) at upsert time. Replaces
            // the single-link first-pass backfill from migration 0040 with full
            // host + vendor inference. See packages/crawler-core/src/lib/
            // ticket-links/derive.ts for the kind/vendor resolution rules.
            ticketLinks: deriveTicketLinks(normalizedTicketUrl, {
              websiteUrl: venue.websiteUrl,
              ticketVendor: venue.ticketVendor,
            }),
            // Per-event detail page on the source site — the "Get tickets"
            // fallback when there's no direct ticketUrl (#1152). Same empty→null
            // normalization as ticketUrl so '' never persists as a live URL.
            eventUrl: normalizeTicketUrl(event.eventUrl),
            description: event.description ?? null,
            imageUrl: event.imageUrl ?? null,
            sourceUrl: event.sourceUrl,
            sourceHash: event.sourceHash,
            status: 'upcoming' as const,
            confidenceScore: event.confidence.toFixed(2),
            verified: event.confidence >= AUTO_APPROVE_THRESHOLD,
            extractionStrategy: strategy,
            // LLM-classified non-concert events get pre-hidden from the
            // consumer surface (#696). Only takes effect on INSERT — admin
            // owns the field once the row exists, so onConflictDoUpdate below
            // does NOT include hiddenFromConsumer in its `set` clause. Mirrors
            // the one-way promotion pattern for `artist` and `verified`
            // already in this file.
            hiddenFromConsumer: event.isConcert === false,
            // LLM-classifier uncertainty signal. INSERT-only — the
            // onConflictDoUpdate `set` clause below intentionally excludes
            // this column so re-crawls don't churn the value. The one-shot
            // backfill script is the only post-INSERT writer.
            isConcertReviewNeeded: event.reviewNeeded === true,
          };
        });

        const hasRow = (value: (typeof eventValues)[number]): boolean =>
          existingMap.has(
            dedupKey(value.canonicalArtist, value.date, value.showTime),
          );
        // Admin 4a: a listing whose key an admin merged away updates the
        // merge target, never inserts again.
        const { remaining: valuesToUpsert, routedKeys } =
          await routeMergedListings(
            venueId,
            eventValues,
            (value) =>
              existingMap.get(
                dedupKey(value.canonicalArtist, value.date, value.showTime),
              )?.id,
            startedAtDate,
          );
        for (const key of routedKeys) mergedListingKeys.add(key);
        const updatedCount = valuesToUpsert.filter(hasRow).length;
        eventsUpdated += updatedCount + routedKeys.size;
        eventsInserted += valuesToUpsert.length - updatedCount;

        const upsertedRows =
          valuesToUpsert.length === 0
            ? []
            : await db
                .insert(events)
                .values(valuesToUpsert)
                .onConflictDoUpdate({
                  // Conflict target is the partial UNIQUE index added in 0057 —
                  // (venue_id, date, canonical_artist, show_time) NULLS NOT
                  // DISTINCT WHERE status='upcoming'. targetWhere mirrors the
                  // partial index predicate so Postgres can identify the index
                  // for ON CONFLICT resolution. Status overrides (cancelled,
                  // postponed) sit outside this index and won't be touched by
                  // future crawls. (#1053)
                  target: [
                    events.venueId,
                    events.date,
                    events.canonicalArtist,
                    events.showTime,
                  ],
                  targetWhere: eq(events.status, 'upcoming'),
                  set: {
                    title: listingOwned(events.title, sql`excluded.title`),
                    // canonical_title is now a display/search field only (#1053).
                    // We still write it on conflict so the row tracks the latest
                    // billing title from the crawler. Any future code path that
                    // updates `title` MUST also update `canonical_title` to keep
                    // the pair in lock-step.
                    canonicalTitle: listingOwned(
                      events.canonicalTitle,
                      sql`excluded.canonical_title`,
                    ),
                    // canonical_artist + show_time are the load-bearing dedup
                    // pair (#1053). Writing excluded.* here is a no-op on the
                    // stored values (they matched to reach this conflict), but
                    // keeping them explicit documents the invariant: any future
                    // code path that writes artist/show_time MUST keep
                    // canonical_artist in lock-step.
                    canonicalArtist: sql`excluded.canonical_artist`,
                    // artist intentionally NOT updated — once the winner row is
                    // established, its artist string stays. Otherwise the field
                    // could flip between extractions on compound-title shows.
                    // headliners tracks the latest billing from the crawler, so a
                    // bill that turns into a co-headline (or drops back to one act)
                    // is picked up on re-crawl. Any path writing headliners MUST
                    // write canonical_headliners in the same statement (#1203).
                    //
                    // The array is taken wholesale. It used to be rebuilt as
                    // array_prepend(stored artist, excluded[2:]) to hold the old
                    // headliners[0] === artist invariant, but the derivation ladder
                    // retired that invariant: `artist` is now the event's DISPLAY
                    // string and can be an event-shaped title ("Jazz Series presents")
                    // while headliners holds the real bill (["Kokoroko"]). Re-pinning
                    // there would collapse a correct bill back to [title] on the next
                    // upsert and desynchronize this column from canonical_headliners.
                    //
                    // NULL is the ladder reaching no verdict at all, which only the
                    // adjudicator-outage path emits. The stored bill is kept: a
                    // transient Haiku failure must not erase a correct answer and
                    // de-project its artists until some later crawl happens to
                    // succeed. The four columns below preserve it in lock-step.
                    //
                    // Admin 4a: a manual show or an admin-saved lineup
                    // (`lineup_edited_at`) keeps its bill whatever the crawl says.
                    headliners: billOwned(events.headliners, 'headliners'),
                    canonicalHeadliners: billOwned(
                      events.canonicalHeadliners,
                      'canonical_headliners',
                    ),
                    supportingArtists: billOwned(
                      events.supportingArtists,
                      'supporting_artists',
                    ),
                    canonicalSupporting: billOwned(
                      events.canonicalSupporting,
                      'canonical_supporting',
                    ),
                    // tour_name is admin-editable (#992) and only ever auto-populated
                    // by the LLM extractor — schema.org JSON-LD has no such field,
                    // so a JSON-LD re-crawl always arrives with NULL. Taking
                    // excluded.tour_name wholesale would wipe an admin's manual entry
                    // on the very next nightly crawl. COALESCE lets a freshly
                    // extracted name win when the crawler actually has one, and
                    // preserves the stored value when it does not.
                    //
                    // Admin 4a (READINESS A1): on a show added by hand, every
                    // listing-owned column keeps what the admin entered
                    // (`listingOwned`); the crawl still writes the crawl-owned
                    // ones (ticket links, event page, status, hash).
                    tourName: listingOwned(
                      events.tourName,
                      sql`COALESCE(excluded.tour_name, ${events.tourName})`,
                    ),
                    doorsTime: listingOwned(
                      events.doorsTime,
                      sql`excluded.doors_time`,
                    ),
                    showTime: sql`excluded.show_time`,
                    // A listing with no link never erases one an admin typed
                    // on a manual row; the URL and its links move as a pair.
                    ticketUrl: sql`CASE WHEN ${events.manual} AND excluded.ticket_url IS NULL THEN ${events.ticketUrl} ELSE excluded.ticket_url END`,
                    ticketLinks: sql`CASE WHEN ${events.manual} AND excluded.ticket_url IS NULL THEN ${events.ticketLinks} ELSE excluded.ticket_links END`,
                    eventUrl: sql`CASE WHEN ${events.manual} AND excluded.event_url IS NULL THEN ${events.eventUrl} ELSE excluded.event_url END`,
                    description: listingOwned(
                      events.description,
                      sql`excluded.description`,
                    ),
                    imageUrl: listingOwned(
                      events.imageUrl,
                      sql`excluded.image_url`,
                    ),
                    status: sql`excluded.status`,
                    extractionStrategy: listingOwned(
                      events.extractionStrategy,
                      sql`excluded.extraction_strategy`,
                    ),
                    confidenceScore: listingOwned(
                      events.confidenceScore,
                      sql`excluded.confidence_score`,
                    ),
                    sourceHash: sql`excluded.source_hash`,
                    updatedAt: new Date(),
                    // One-way promotion: once verified, stays verified; promotes to
                    // true when confidence crosses the threshold on re-crawl.
                    verified: sql`CASE WHEN excluded.verified = TRUE THEN TRUE ELSE ${events.verified} END`,
                  },
                })
                .returning({
                  id: events.id,
                  canonicalArtist: events.canonicalArtist,
                  date: events.date,
                  showTime: events.showTime,
                });

        // A returned row whose (canonical_artist, date, show_time) key was
        // absent from existingMap (loaded before the upsert) is a fresh
        // INSERT — the same classification the eventsInserted counter above
        // uses. If overlapping crawls of the same venue both classify an
        // event as new, the Spotify fan-out's spotify_alert_log claim
        // (onConflictDoNothing per user/event/kind) makes the duplicate
        // fan-out a no-op — no re-alert.
        for (const row of upsertedRows) {
          upsertedIdByKey.set(
            dedupKey(row.canonicalArtist, row.date, row.showTime),
            row.id,
          );
          if (
            !existingMap.has(
              dedupKey(row.canonicalArtist, row.date, row.showTime),
            )
          ) {
            insertedEventIds.push(row.id);
          }
        }
      }

      // Keep the `artists` projection fresh so a show announced today has
      // an artist page today rather than after the next backfill (#1115).
      // Sequenced after the event upsert and swallows its own failures:
      // crawl data is the product's core value, and an artist-projection
      // hiccup must never cost an event row. Headliners and supporting acts
      // both get a row — an artist who only ever opens still has a page.
      //
      // Fed from every event the venue still advertises, NOT from the upsert
      // set, and deliberately outside the `eventsToUpsert` guard above, so it
      // runs even on a crawl that upserts nothing. The upsert set excludes
      // events whose source hash is unchanged, so a venue whose listings are
      // stable re-projected nothing on every subsequent crawl, leaving any
      // artist missing from the table (crawled before #1115 shipped, or
      // removed by hand) missing permanently. Re-offering unchanged acts
      // costs one narrowed SELECT per crawl and inserts only when a row is
      // genuinely absent, which is the repair this exists to perform.
      //
      // Non-concerts are excluded, matching what the nightly backfill already
      // does with `hidden_from_consumer` (#1343). Without this the two writers
      // disagreed, and the per-crawl one won — a sports fixture or a
      // tour-package title became an artist row within minutes of being
      // crawled, on a listing the backfill would never have projected.
      //
      // Two verdicts decide it, because there are two ways an event becomes a
      // non-concert. The extractor's `isConcert === false` is what the INSERT
      // above maps to `hiddenFromConsumer`, and it is the only signal for an
      // event this crawl is seeing for the first time. But an admin can also
      // hide an event by hand, and the UPDATE path deliberately preserves that
      // over a re-crawl still reporting `isConcert: true` — so the stored
      // verdict has to be read back or the projection would re-create a row
      // the reaper had just removed, every ten minutes, forever.
      //
      // Only an explicit `false` is dropped on the extractor side: extractors
      // other than the LLM emit no verdict at all, and treating "unclassified"
      // as "not a concert" would stop projecting most of the catalogue.
      const hiddenKeys = await hiddenEventKeys(venueId);
      // Admin 4a: a manual row or a saved lineup keeps the admin's bill, so
      // the listing's bill names no artist of that show and is not projected.
      const billLockedKeys = new Set(
        [...existingMap]
          .filter(([, row]) => row.manual || row.lineupEditedAt !== null)
          .map(([key]) => key),
      );
      // Shared with the `event_artists` rebuild below: a show this predicate
      // rejects names no artist, so it projects nothing and links nothing.
      const isConcertListing = (evt: (typeof eventsWithHashes)[number]) =>
        evt.isConcert !== false &&
        !hiddenKeys.has(dedupKey(evt.canonicalArtist, evt.date, evt.showTime));
      const createdArtists = await projectArtists(
        eventsWithHashes
          .filter((evt) => {
            const key = dedupKey(evt.canonicalArtist, evt.date, evt.showTime);
            return (
              isConcertListing(evt) &&
              !billLockedKeys.has(key) &&
              !mergedListingKeys.has(key)
            );
          })
          .flatMap((evt) => [
            // Headliners, NOT `evt.artist`. `artist` is the event's display
            // string and the seed for `canonical_artist`, the live dedup key —
            // it is a title as often as it is a name, and projecting it is
            // what put 222 event titles in this table. The derivation ladder
            // above is the only authority here, and an empty list projects
            // nothing, which is the correct answer for a bingo night.
            // Canonicalized element-wise rather than read off
            // `canonicalHeadliners`, which is deduped and sorted and so is not
            // positionally aligned with the raw spellings.
            // NULL projects nothing for the same reason the upsert preserves
            // the stored row on it: the ladder never ruled, so this crawl has
            // nothing to say about the bill. The nightly backfill still
            // projects from whatever remains stored.
            ...(evt.headliners ?? [])
              .map((name) => ({
                name,
                canonicalName: canonicalizeArtist(name),
              }))
              .filter((row) => row.canonicalName !== ''),
            // canonical_supporting is deduped and sorted, so a support act is
            // paired with its billed spelling by value, never by position.
            // Seeding the canonical string instead is what printed "anthrax".
            // The canonical list still decides who is projected.
            ...(evt.canonicalSupporting ?? []).map((canonicalName) => ({
              name:
                (evt.supportingArtists ?? [])
                  .find((name) => canonicalizeArtist(name) === canonicalName)
                  ?.trim() ?? canonicalName,
              canonicalName,
            })),
          ]),
      );

      // Admin 4a-2: rebuild `event_artists` from the stored arrays, after
      // projectArtists so the artists it just created link today. Rebuilt:
      // every row this run upserted, and an unchanged row whose stored bill
      // names an artist created just now (so it links today, not never). A
      // listing routed to a merge target leaves the target's lineup alone. A
      // locked bill (manual, or `lineup_edited_at`) was not rewritten by the
      // upsert, so its rebuild reproduces the admin's lineup. A listing that
      // is not a concert (the predicate projectArtists uses) has its rows
      // cleared instead, whatever its stored arrays say, except a locked bill
      // the extractor's verdict alone would clear (`crawledLineupAction`).
      const createdNames = new Set(createdArtists);
      const syncIds: string[] = [];
      const clearIds: string[] = [];
      for (const evt of eventsWithHashes) {
        const key = dedupKey(evt.canonicalArtist, evt.date, evt.showTime);
        if (mergedListingKeys.has(key)) continue;
        const upsertedId = upsertedIdByKey.get(key);
        const stored = existingMap.get(key);
        const id = upsertedId ?? stored?.id;
        if (id === undefined) continue;
        const action = crawledLineupAction({
          readNotConcert: evt.isConcert === false,
          hidden: hiddenKeys.has(key),
          billLocked: billLockedKeys.has(key),
          upserted: upsertedId !== undefined,
          namesCreatedArtist: () =>
            stored !== undefined &&
            plannedLineup(stored).some((slot) =>
              createdNames.has(slot.canonicalName),
            ),
        });
        if (action === 'clear') clearIds.push(id);
        else if (action === 'sync') syncIds.push(id);
      }
      await syncCrawledLineups(venueId, syncIds, clearIds);
    }

    // Stale-event detection (#607) — two-pass update on a successful crawl.
    // Skipped on the error path because we don't want to mark events stale
    // when we never got a clean read of the venue's page.
    //
    // Pass 1: for every event the crawl actually saw, refresh last_seen_at
    // and clear first_missing_at. Matched by (venue_id, date, canonical_artist,
    // show_time) to mirror the upsert's ON CONFLICT target — without that, a
    // re-crawl that picked a different billing title for the same listing
    // would fail to match the existing DB row here and Pass 2 below would
    // stamp it missing on every title variation.
    //
    // Pass 2: for every venue event that should have shown up (upcoming,
    // date >= today) but didn't (last_seen_at < this run's start), stamp
    // first_missing_at — but only on the FIRST miss. The `isNull` predicate
    // is what guarantees that: subsequent missing sweeps won't overwrite the
    // original disappearance timestamp, so the admin sees the actual moment
    // the show disappeared rather than the most recent crawl.
    if (seenEventCoords.length > 0) {
      await db
        .update(events)
        .set({
          lastSeenAt: startedAtDate,
          firstMissingAt: null,
        })
        .where(
          and(
            eq(events.venueId, venueId),
            // status='upcoming' mirrors the ON CONFLICT target's predicate
            // and the partial UNIQUE index in 0057. Without it, a cancelled
            // row sharing (venue, date, canonical_artist, show_time) with a
            // freshly-upserted upcoming row would also get last_seen_at
            // refreshed and first_missing_at cleared — but cancelled rows
            // are by definition outside the crawler's seen-state upkeep.
            eq(events.status, 'upcoming'),
            or(
              ...seenEventCoords.map((coord) =>
                and(
                  eq(events.canonicalArtist, coord.canonicalArtist),
                  eq(events.date, coord.date),
                  coord.showTime == null
                    ? isNull(events.showTime)
                    : eq(events.showTime, coord.showTime),
                ),
              ),
            ),
          ),
        );
    }
    // Guard Pass 2 the same way as Pass 1: only stamp first_missing_at when
    // this run actually saw events. A zero-event extraction (bot-detected
    // DOM, JS-repopulated grid, LLM whiff) is "we learned nothing", NOT
    // "every show is gone" — without this guard a single empty crawl marks
    // the venue's entire upcoming catalog missing and the consumer
    // isNull(first_missing_at) filter hides it, which is exactly how the
    // spotlight venue went dark. The #624 went-dark alert still fires so a
    // human is notified; the data stays put until a real crawl confirms it.
    if (seenEventCoords.length > 0) {
      await db
        .update(events)
        .set({ firstMissingAt: startedAtDate })
        .where(
          and(
            eq(events.venueId, venueId),
            eq(events.status, 'upcoming'),
            gte(events.date, DENVER_TODAY),
            lt(events.lastSeenAt, startedAtDate),
            isNull(events.firstMissingAt),
            // Admin 4a: a show added by hand is one the crawl can't see, so
            // its absence from the listing is never "missing".
            eq(events.manual, false),
          ),
        );
    }

    // Runtime drift-duplicate self-heal (#1122). Pass 2 above can freshly
    // stamp first_missing_at on a title-variant orphan whose live sibling was
    // just re-seen. Reassign its FK rows onto the sibling and delete it so it
    // never reaches the admin missing list. Guarded: a reconcile failure must
    // never fail the crawl (crawl resilience is existential) — log and continue.
    let reconciledLosers = 0;
    if (seenEventCoords.length > 0) {
      try {
        reconciledLosers = (await reconcileDriftDuplicates(venueId))
          .reconciledLosers;
      } catch (err) {
        reportFailure({
          event: 'crawl.reconcile_drift_duplicates_failed',
          severity: 'error',
          venueId,
          crawlRunId: id,
          error: String(err),
        });
      }
    }
    if (reconciledLosers > 0) {
      await recordSystemAction({
        action: 'event.drift_duplicates_merged',
        targetId: venueId,
        metadata: { venueName: venue.name, merged: reconciledLosers },
      });
    }

    // Notify admin on low-confidence LLM extractions (structured data is always confidence=1.0)
    const lowConfidence =
      strategy === 'llm'
        ? normalizedEvents.filter(
            (ev) => ev.confidence < AUTO_APPROVE_THRESHOLD,
          )
        : [];
    if (lowConfidence.length > 0) {
      await db.insert(notifications).values({
        type: 'admin_alert',
        category: 'crawl.low_confidence',
        title: `Low confidence events: ${venue.name}`,
        body: `${lowConfidence.length} event(s) extracted with confidence < ${AUTO_APPROVE_THRESHOLD} from ${venue.name}`,
        metadata: JSON.stringify({ venueId, crawlRunId: id }),
      });
    }

    const durationMs = Date.now() - startedAt;
    const llmCostUsd = tokenUsage
      ? calculateCost(tokenUsage, LLM_EXTRACTION_MODEL)
      : null;

    // A crawl that fetched the page but came away with nothing is not a
    // success — it's "we learned nothing". Recording it as 'success' is how
    // Red Rocks and Cervantes sat at zero events for days while Admin ▸ Crawls
    // showed green and only the per-venue Crawl Details said "Went Dark"
    // (#1162). 'partial' already exists in the crawl_status enum and the admin
    // filter, so this needs no migration and shows up in the list immediately.
    //
    // Keyed on seenEventCoords rather than normalizedEvents because the
    // downstream guards (cross-venue presale filter, empty canonical
    // artist/title) can drop every extracted row — a run that extracted 10
    // events and kept none learned just as little as one that extracted zero.
    const foundNothing = seenEventCoords.length === 0;

    // The venue's announced event horizon (#1185) — recorded per run so the
    // ceiling check can watch it move. Taken from the usable coords rather than
    // normalizedEvents so a row the downstream guards dropped can't inflate it.
    // ISO calendar dates compare correctly as strings.
    const furthestEventDate = seenEventCoords.reduce<string | null>(
      (furthest, coord) =>
        furthest === null || coord.date > furthest ? coord.date : furthest,
      null,
    );

    const crawlRun = await recordRun(
      {
        id,
        venueId,
        ...(foundNothing
          ? { status: 'partial' as const, reason: 'no_events_found' as const }
          : { status: 'success' as const }),
        httpStatusCode: httpStatus,
        robotsTxtBlocked: 'no',
        extractionStrategyUsed: strategy,
        pageHash,
        eventsFound: normalizedEvents.length,
        eventsUsable: seenEventCoords.length,
        eventsInserted,
        eventsUpdated,
        llmCostUsd,
        durationMs,
        furthestEventDate,
      },
      fetchLog,
    );

    // Written directly, not through recordLlmCost, and 'claude' is not in
    // LLM_SERVICES: these dollars are already in crawl_runs.llm_cost_usd, which
    // the LLM budget sums, so counting this row too would double them. Both
    // hold extraction only; adjudication is its own row (finally, below).
    if (tokenUsage && llmCostUsd !== null) {
      await db.insert(costTracking).values({
        service: 'claude',
        costUsd: llmCostUsd.toFixed(6),
        tokensUsed: String(tokenUsage.inputTokens + tokenUsage.outputTokens),
        metadata: JSON.stringify({ crawlRunId: id, venueId, ...tokenUsage }),
      });
    }

    await db
      .update(venues)
      .set({
        lastCrawledAt: new Date(),
        // Only a crawl that actually extracted events clears the 3-strikes
        // counter. Resetting it on a zero-event run meant the auto-pause and
        // admin notification could never fire for a venue that silently
        // extracted nothing every day. Not incremented either — the counter
        // tracks hard failures, and auto-pausing a venue whose calendar is
        // genuinely empty would stop us crawling it back to life. The
        // went-dark alert below owns notification for this case.
        // A trial leaves both alone: it never moves the failure streak, and a
        // blocked venue never reaches here on a trial (it is skipped at the
        // start of the crawl).
        ...(foundNothing || trial ? {} : { consecutiveFailures: 0 }),
        ...(trial ? {} : { blockedAt: null }),
        // Says what the venue's own site allows, so only a run that asked it.
        ...(platformFetcher?.requestsOnly === undefined
          ? { robotsTxtAllowed: true, robotsTxtCheckedAt: new Date() }
          : {}),
        // Auto-detect crawlMode write is HTML-path-only. On the platform
        // path we didn't actually probe HTTP vs browser, so persisting
        // resolvedMode here would silently flip a null crawlMode to
        // 'browser' — losing the auto-detect behavior if the operator
        // later clears venue.platform to revert to the LLM cascade.
        ...(!platformFetcher && venue.crawlMode === null
          ? firstPickModeSet(resolvedMode)
          : {}),
        updatedAt: new Date(),
      })
      .where(eq(venues.id, venueId));

    console.log(
      JSON.stringify({
        event: 'crawl.complete',
        venueId,
        strategy,
        eventsFound: normalizedEvents.length,
        eventsUsable: seenEventCoords.length,
        eventsInserted,
        eventsUpdated,
        llmCostUsd,
        durationMs,
      }),
    );

    // #624 — Surface "crawl didn't fail, suspiciously few events" before it
    // hides in the dashboard. Bluebird was the canary: status 'success'
    // with eventsFound 0 looked healthy because no failure counter ticked
    // up, but the venue was effectively offline. This check runs after
    // the crawl_runs row + venue updates above, so the call into the
    // checker sees the row it's measuring against and a fresh
    // lastEventCountAlertAt would never include the in-flight run.
    await checkEventCountDrop({
      venueId,
      venueName: venue.name,
      crawlRunId: id,
      eventsFound: normalizedEvents.length,
      eventsUsable: seenEventCoords.length,
      lastEventCountAlertAt: venue.lastEventCountAlertAt,
    });

    // #1185 — the other half of "the crawl didn't fail". A hard item cap
    // returns a healthy, stable count, so the check above can never see it;
    // The Fillmore published only its first 36 events for months in total
    // silence. Runs after the crawl_runs insert for the same reason: the
    // checker reads this run's row as part of its history.
    await checkEventCeiling({
      venueId,
      venueName: venue.name,
      crawlRunId: id,
      eventsFound: normalizedEvents.length,
      eventsUsable: seenEventCoords.length,
      furthestEventDate,
      lastEventCeilingAlertAt: venue.lastEventCeilingAlertAt,
    });

    // The third "the crawl didn't fail" shape: healthy counts, real events,
    // but no per-event ticket links, so every consumer CTA silently falls back
    // to the venue homepage. Both checks above key off counts and are blind to
    // it. Reads the stored catalogue rather than this run's rows — see the
    // header note in url-coverage-alert.ts on why the sourceHash gate makes
    // in-run data the wrong denominator. Runs last so it sees the writes this
    // crawl just made.
    await checkUrlCoverage({
      venueId,
      venueName: venue.name,
      crawlRunId: id,
      eventsUsable: seenEventCoords.length,
      lastUrlCoverageAlertAt: venue.lastUrlCoverageAlertAt,
    });

    // Missing a show? Done by itself: an open report at this venue that a
    // show this crawl just inserted answers moves to Done with no admin. It
    // reads only our own rows and never fails the crawl. A trial is a test of
    // a paused venue, so it resolves nothing.
    if (!trial) {
      await resolveMissingShows({
        venueId,
        insertedEventIds,
        crawledAt: startedAtDate,
      });
    }

    return { ...crawlRun, insertedEventIds };
  } catch (err) {
    // A test crawl's failure is told to the admin through its result and
    // touches nothing of the venue's: no strike, pause, block, notice or
    // email. A 403 or 429 reads as an error here, and the draft is not
    // crawled again until the admin tries it.
    if (test) {
      const crawlRun = await recordRun(
        err instanceof CrawlSkipError
          ? {
              id,
              venueId,
              status: 'skipped',
              reason: err.reason,
              robotsTxtBlocked: 'unchecked',
              eventsFound: 0,
              eventsInserted: 0,
              errorMessage: err.message,
              durationMs: Date.now() - startedAt,
            }
          : {
              id,
              venueId,
              status: 'failed',
              reason: failureReason(err, false),
              robotsTxtBlocked: 'no',
              eventsFound: 0,
              eventsInserted: 0,
              errorMessage: String(err),
              durationMs: Date.now() - startedAt,
            },
        fetchLog,
      );
      return {
        ...crawlRun,
        insertedEventIds: [],
        testResult: buildFailedTestResult({
          error: err instanceof Error ? err.message : String(err),
          crawlRunId: id,
        }),
      };
    }

    // A platform adapter that could not read the robots.txt governing its
    // endpoint, or was asked for a Crawl-delay above the cap, declines the
    // run. That is our choice not to crawl, not a venue failure: record it as
    // skipped and leave the strike count alone, like the pre-fetch skips above.
    if (err instanceof CrawlSkipError) {
      const crawlRun = await recordRun(
        {
          id,
          venueId,
          status: 'skipped',
          reason: err.reason,
          robotsTxtBlocked: 'unchecked',
          eventsFound: 0,
          eventsInserted: 0,
          errorMessage: err.message,
          durationMs: Date.now() - startedAt,
        },
        fetchLog,
      );
      await alertOnRobotsSkips(crawlRun);
      return noEventsResult(crawlRun);
    }

    // A selector timeout carries the HTML the page was showing when it gave up.
    // This is the only capture point for that failure — the successful-fetch
    // capture above is never reached when the selector never resolves.
    if (
      err instanceof CrawlSelectorTimeoutError &&
      venue.debugCaptureHtml &&
      err.html !== null
    ) {
      logDebugHtmlCapture(err.html, {
        venueId,
        venueSlug: venue.slug,
        crawlRunId: id,
        mode: 'browser',
        finalUrl: err.finalUrl,
        httpStatus: err.httpStatus,
      });
    }

    // An account-wide LLM refusal (usage limit, exhausted credit, the org's
    // rate limit or the API's 529 overload once the SDK's retries are spent) says nothing
    // about this venue: every LLM venue fails identically until the account
    // recovers. Counting it toward the three strikes would pause venues that
    // were never broken — on 2026-09-28 it would have deactivated eight, ~15
    // hours before the quota reset. It neither increments nor notifies per
    // venue. What still reports it: the crawl_runs row below (written as
    // failed), the crawl.failed Sentry event every failure sends, and — when
    // several venues hit it in the daily run — the run-level alert
    // (lib/run-health.ts). A lone quota failure on a trigger-queued crawl gets
    // the Sentry event only.
    // A venue's own fetch error is never the LLM account's, whatever its text:
    // its 429 is a block and must reach the block branch below.
    // Our own spent budget is matched by type first, so rewording its message
    // can never turn a skip into a venue strike.
    const isAccountWide =
      err instanceof LlmBudgetSpentError ||
      (!(err instanceof CrawlFetchError) &&
        isAccountWideKind(classifyCrawlError(String(err)).kind));

    // Set below when this failure paused or blocked the venue, and written once
    // the failed run row is safely recorded.
    let systemAction: Parameters<typeof recordSystemAction>[0] | null = null;
    // Set below when this failure newly blocked the venue; sent after the run
    // row and the audit, so a failed notice can never lose either.
    let blockNotice: Parameters<typeof notifyBlocked>[0] | null = null;

    if (!isAccountWide && trial) {
      // A trial's failure is not a strike and never pauses: the streak, the
      // pause, the auto-pause audit and the failure notice and email are all
      // left alone. A 403 or 429 is still a block (crawl rule): flag it, audit
      // it and tell the admin, through the same notice path as any crawl. A
      // timeout is not read as a block here, since that inference leans on a
      // streak a trial never adds to.
      const blockCause = blockCauseOf(err, venue.consecutiveFailures);
      if (blockCause?.kind === 'http') {
        await db
          .update(venues)
          .set({ blockedAt: new Date(), updatedAt: new Date() })
          .where(eq(venues.id, venueId));
        systemAction = {
          action: 'venue.crawl_blocked',
          targetId: venueId,
          metadata: {
            venueName: venue.name,
            crawlRunId: id,
            consecutiveFailures: venue.consecutiveFailures,
            cause: blockCause.kind,
            trial: true,
          },
        };
        // Once per block, as on any crawl. Trials are refused while a venue
        // is blocked, so in practice this is always the run that blocks it.
        if (venue.blockedAt === null) {
          blockNotice = {
            venueId,
            venueName: venue.name,
            crawlRunId: id,
            cause: blockCause,
            consecutiveFailures: venue.consecutiveFailures,
            trial: true,
          };
        }
      }
    } else if (!isAccountWide) {
      const blockCause = blockCauseOf(err, venue.consecutiveFailures);
      const isBlocked = blockCause !== null;

      // CLAUDE.md crawl rule: "3 consecutive failures → pause the crawl + notify
      // admin". Use a SQL increment + CASE so the increment, the auto-pause
      // flip, and the threshold-derivation all serialize on the row UPDATE.
      // This is what gives the auto-pause + crawl-failure email exactly-once
      // semantics at the threshold under concurrent crawls of the same venue
      // (the daily cron and the triggers cron CAN overlap on the same venue —
      // there's no per-venue lock above this layer). A crawl.failed
      // notification inserts on every failure where newFailureCount >= 3
      // (intentional re-alerting; only the "crawl paused" wording is gated to
      // the === 3 transition), and also on the failure that first blocks the
      // venue (a 403/429 or a timeout-block), whatever the count.
      //
      // Block vs auto-pause are intentionally separate signals: HTTP blocks
      // (403/429) and TimeoutErrors set `blockedAt`, while non-block
      // failures (schema errors, parse errors, etc.) pause the crawl via
      // `crawl_paused_at`. The auto-pause never sets `active = false`: that
      // unpublishes the venue and its shows, and a broken crawl is no reason
      // to hide shows already listed. The CASE is gated to the non-block
      // branch, and an admin who resumes a still-broken venue isn't fought
      // by the crawler on the next failure (newFailureCount === 4 doesn't
      // satisfy the CASE). (#743, round-3 review on PR #746)
      const [updatedVenue] = await db
        .update(venues)
        .set({
          consecutiveFailures: sql`${venues.consecutiveFailures} + 1`,
          ...(isBlocked
            ? { blockedAt: new Date() }
            : {
                crawlPausedAt: sql`CASE WHEN ${venues.consecutiveFailures} + 1 = 3 THEN coalesce(${venues.crawlPausedAt}, now()) ELSE ${venues.crawlPausedAt} END`,
              }),
          updatedAt: new Date(),
        })
        .where(eq(venues.id, venueId))
        .returning();

      const newFailureCount = updatedVenue?.consecutiveFailures ?? 0;
      // Auto-pause side-effects (crawl pause, email, "crawl paused" wording)
      // align on a single gate: non-block 3rd consecutive failure only.
      const shouldAutoPause = !isBlocked && newFailureCount === 3;

      // What the system did on its own, for the admin's Done for you list.
      // A block records on every 403/429; the pause only on the transition.
      // Written after the failed run row below, not here: the audit insert is
      // an extra round trip that must never delay recording the run.
      if (isBlocked || shouldAutoPause) {
        systemAction = {
          action: isBlocked ? 'venue.crawl_blocked' : 'venue.crawl_auto_paused',
          targetId: venueId,
          metadata: {
            venueName: venue.name,
            crawlRunId: id,
            consecutiveFailures: newFailureCount,
            ...(blockCause !== null ? { cause: blockCause.kind } : {}),
          },
        };
      }

      // A block notifies at once (crawl rule), once per block: only the run
      // that turns blocked_at on, judged against the row read at the start of
      // this run. A venue still blocked from an earlier run gets no new block
      // notice; it re-alerts through the >= 3 crawl.failed notice below like
      // any failing venue. When this same failure also reaches three strikes,
      // the block notice stands in for crawl.failed so the admin gets one.
      // Sent after the run row and the audit (below).
      const newlyBlocked = blockCause !== null && venue.blockedAt === null;
      if (newlyBlocked) {
        blockNotice = {
          venueId,
          venueName: venue.name,
          crawlRunId: id,
          cause: blockCause,
          consecutiveFailures: newFailureCount,
        };
      }

      if (newFailureCount >= 3 && !newlyBlocked) {
        const notificationBody = shouldAutoPause
          ? `${newFailureCount} consecutive failures for ${venue.name} — crawl paused`
          : `${newFailureCount} consecutive failures for ${venue.name}`;
        // Include crawlRunId in metadata so the admin UI can surface an
        // alert badge on the specific failing row (see #804). A
        // crawl.failed notification fires on every run once
        // consecutive_failures >= 3 (the first, the auto-pause trip at
        // exactly 3 on a non-blocked venue, and every subsequent failure),
        // except the run that newly blocks the venue, whose block notice
        // (same category) stands in for it; the block notice also fires on
        // a first 403/429 below three. The badge attaches to whichever of
        // those failures is most recently unread per the API's
        // first-match-wins join.
        // event_count_dropped notifications have stored crawlRunId since
        // their introduction; this brings crawl.failed to parity.
        await db.insert(notifications).values({
          type: 'admin_alert',
          category: 'crawl.failed',
          title: `Crawl failing: ${venue.name}`,
          body: notificationBody,
          metadata: JSON.stringify({ venueId, crawlRunId: id }),
        });

        if (shouldAutoPause) {
          // Await the email send. The crawler hard-exits via process.exit(0)
          // when main() resolves; a detached Promise here gets severed before
          // the HTTP request to Resend completes, which is why no crawl.failed
          // email has ever arrived since PR #51 (#649).
          try {
            await sendCrawlFailureEmail({
              venueName: venue.name,
              venueId,
              consecutiveFailures: newFailureCount,
            });
          } catch (emailErr) {
            reportFailure({
              event: 'crawl.email_error',
              severity: 'error',
              venueId,
              error: String(emailErr),
            });
          }
        }
      }
    }

    const durationMs = Date.now() - startedAt;

    let crawlRun: Awaited<ReturnType<typeof insertCrawlRun>>;
    try {
      crawlRun = await recordRun(
        {
          id,
          venueId,
          status: 'failed',
          reason: failureReason(err, isAccountWide),
          robotsTxtBlocked: 'no',
          eventsFound: 0,
          eventsInserted: 0,
          errorMessage: String(err),
          durationMs,
        },
        fetchLog,
      );
    } finally {
      // After the run row so a slow audit insert never delays recording the
      // run, but still written if that insert throws: the venue is already
      // paused or blocked by now.
      if (systemAction !== null) await recordSystemAction(systemAction);
      // Last, and guarded: a notice that fails to insert must not lose the
      // run row or the audit, nor replace the crawl's own error.
      if (blockNotice !== null) {
        try {
          await notifyBlocked(blockNotice);
        } catch (noticeErr) {
          reportFailure({
            event: 'crawl.block_notice_error',
            severity: 'error',
            venueId,
            error: String(noticeErr),
          });
        }
      }
    }

    reportFailure({
      event: 'crawl.failed',
      severity: 'error',
      venueId,
      error: String(err),
      durationMs,
    });

    return noEventsResult(crawlRun);
  } finally {
    // One row per venue crawl, on success and on failure alike: a crawl that
    // adjudicated and then failed still spent the money. record() never
    // throws, so the ledger can't fail or mask the crawl's own outcome.
    await adjudicationCost.record({ venueId, crawlRunId: id });
  }
}
