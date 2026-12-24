import { describe, it, expect, vi, beforeEach } from 'vitest';
import { and, eq, sql } from 'drizzle-orm';
import type { Browser } from 'playwright';
import {
  db,
  events,
  venues,
  crawlRuns,
  crawlRunPages,
  auditLog,
} from '@concert-crawl/db';
import { crawlVenue } from './crawl.js';

// Mock just the IO layer — fetcher, robots, LLM. Real Postgres handles the
// stale-detection mutation paths we're verifying. This file deliberately
// uses the real DB (via the integration vitest config) because the in-memory
// mock in crawl.test.ts applies updates to every row in the store regardless
// of WHERE clause, which masks the per-row filtering behavior the
// stale-detection passes depend on.

// Partial mock: only the two network calls are stubbed. The error classes
// come from the real module, so `err instanceof CrawlSelectorTimeoutError` in
// crawl.ts resolves instead of throwing "No export is defined on the mock"
// (#1404) — and a new export can't silently go missing again.
vi.mock('./lib/fetcher.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./lib/fetcher.js')>()),
  fetchPage: vi.fn(),
  fetchPageHttp: vi.fn(),
}));
vi.mock('./lib/robots.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./lib/robots.js')>()),
  isAllowed: vi.fn().mockResolvedValue(true),
  isAllowedOrSkip: vi.fn().mockResolvedValue(true),
  checkRobots: vi.fn().mockResolvedValue({ status: 'allowed' }),
  isAiUseAllowed: vi.fn().mockResolvedValue(true),
  getCrawlDelayMs: vi.fn().mockResolvedValue(null),
}));
// jitter() floors every wait at 3 s (MIN_CRAWL_DELAY_MS). These tests fetch
// from stubs, so real pacing would only slow the suite; the floor itself is
// pinned by jitter.test.ts and robots.test.ts.
vi.mock('./lib/fetchers/jitter.js', () => ({ jitter: () => 0 }));
vi.mock('./lib/extractors/llm.js', () => {
  // Fixtures here report their performers, so the derivation ladder settles
  // on step 1 without escalating. Rejecting makes an unexpected escalation
  // loud rather than silently spending an adjudication call.
  const adjudicateEvent = vi
    .fn()
    .mockRejectedValue(
      new Error('adjudicateEvent is not stubbed for this test'),
    );
  return {
    extractWithLlm: vi.fn(),
    // The real module exports this; the cost tracker's catch checks it.
    AdjudicationResponseError: class AdjudicationResponseError extends Error {},
    adjudicateEvent,
    // What crawl.ts calls: adjudicateEvent's verdict with zero usage, so a
    // case stubs the verdict on adjudicateEvent.
    adjudicateEventWithUsage: vi.fn(async (input: unknown) => ({
      verdict: await adjudicateEvent(input),
      usage: {
        inputTokens: 0,
        outputTokens: 0,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
      },
    })),
  };
});
vi.mock('./lib/email.js', () => ({
  sendCrawlFailureEmail: vi.fn().mockResolvedValue(undefined),
  sendEventCountDropEmail: vi.fn().mockResolvedValue(undefined),
}));

import { fetchPage, fetchPageHttp, CrawlFetchError } from './lib/fetcher.js';
import { checkRobots, isAiUseAllowed } from './lib/robots.js';
import { extractWithLlm } from './lib/extractors/llm.js';

const mockBrowser = {} as Browser;
const mockFetchPage = vi.mocked(fetchPage);
const mockFetchPageHttp = vi.mocked(fetchPageHttp);
const mockExtractWithLlm = vi.mocked(extractWithLlm);

const HTML_BASE = '<html><body><p>Event listing</p></body></html>';
const HTML_BASE_V2 = '<html><body><p>Event listing v2</p></body></html>';

async function clearCrawlState(): Promise<void> {
  await db.execute(
    sql`TRUNCATE events, venues, crawl_runs, notifications, cost_tracking, audit_log RESTART IDENTITY CASCADE`,
  );
}

async function seedTestVenue(): Promise<{ id: string; url: string }> {
  const [venue] = await db
    .insert(venues)
    .values({
      name: `Stale Detection Test Venue ${crypto.randomUUID()}`,
      slug: `stale-test-${crypto.randomUUID()}`,
      websiteUrl: 'https://stale-test.example.com',
      city: 'Denver',
      timezone: 'America/Denver',
      active: true,
      verified: true,
      crawlMode: 'browser',
    })
    .returning();
  if (!venue) throw new Error('venue insert returned no row');
  return { id: venue.id, url: venue.websiteUrl };
}

interface ExtractedEvent {
  title: string;
  rawTitle: string;
  artist: string;
  /** Who the extractor SAW. The derivation ladder reads these, not `artist`. */
  observedPerformers: string[];
  // Required, not optional: every extractor and fetcher populates it, empty
  // when it saw no openers. Making a fixture able to omit it would let a shape
  // production never produces slip into the suite.
  observedSupportingArtists: string[];
  date: string;
  doorsTime: string | undefined;
  showTime: string | undefined;
  ticketUrl: string;
  sourceUrl: string;
  confidence: number;
}

function makeEvent(
  artist: string,
  date: string,
  sourceUrl: string,
): ExtractedEvent {
  const title = `${artist} Live`;
  return {
    title,
    // Match what the LLM extractor populates — see issue #826.
    rawTitle: title,
    artist,
    // `title` is `${artist} Live`, so the observation does not echo it and the
    // ladder settles on step 1 without an adjudication call.
    observedPerformers: [artist],
    observedSupportingArtists: [],
    date,
    doorsTime: undefined,
    showTime: undefined,
    ticketUrl: `${sourceUrl}/tickets`,
    sourceUrl,
    confidence: 0.9,
  };
}

function futureDate(daysFromNow: number): string {
  const now = new Date();
  now.setUTCDate(now.getUTCDate() + daysFromNow);
  return now.toISOString().slice(0, 10);
}

// Yield via setImmediate until `predicate` is true or the deadline passes. Used
// by the #649 await-regression tests to wait for execution to actually reach the
// email call site. Bounded by time, not by a count of yields: a thousand of them
// can go by before Postgres answers once.
async function pollUntil(
  predicate: () => boolean,
  timeoutMs = 5000,
): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return true;
    await new Promise((resolve) => setImmediate(resolve));
  }
  return predicate();
}

beforeEach(async () => {
  await clearCrawlState();
  mockFetchPage.mockClear();
  mockFetchPageHttp.mockClear();
  mockExtractWithLlm.mockClear();
});

describe('crawlVenue — a removed venue', () => {
  it('never fetches a venue removed at its request, whatever its other columns say', async () => {
    const venue = await seedTestVenue();
    // Still active, verified and unpaused: removed_at alone must stop it.
    await db
      .update(venues)
      .set({ removedAt: new Date() })
      .where(eq(venues.id, venue.id));

    await expect(crawlVenue(venue.id, mockBrowser)).rejects.toThrow(/removed/);
    expect(mockFetchPage).not.toHaveBeenCalled();
    expect(mockFetchPageHttp).not.toHaveBeenCalled();
    expect(mockExtractWithLlm).not.toHaveBeenCalled();
  });
});

describe('crawlVenue — stale-event detection (#607)', () => {
  it('refreshes last_seen_at for returned events and marks missing events with first_missing_at', async () => {
    const venue = await seedTestVenue();
    const dateA = futureDate(14);
    const dateB = futureDate(21);

    // Seed two pre-existing events: A will still be advertised, B will not.
    // last_seen_at is intentionally back-dated so Pass 2's
    // `last_seen_at < startedAt` check identifies B as missing.
    const oldSeenAt = new Date(Date.now() - 24 * 60 * 60 * 1000);
    await db.insert(events).values([
      {
        venueId: venue.id,
        title: 'Artist A Live',
        artist: 'Artist A',
        canonicalArtist: 'artist a',
        canonicalTitle: 'artist a live',
        date: dateA,
        status: 'upcoming',
        lastSeenAt: oldSeenAt,
        firstMissingAt: null,
      },
      {
        venueId: venue.id,
        title: 'Artist B Live',
        artist: 'Artist B',
        canonicalArtist: 'artist b',
        canonicalTitle: 'artist b live',
        date: dateB,
        status: 'upcoming',
        lastSeenAt: oldSeenAt,
        firstMissingAt: null,
      },
    ]);

    mockFetchPage.mockResolvedValue({
      html: HTML_BASE,
      httpStatus: 200,
      finalUrl: venue.url,
    });
    mockExtractWithLlm.mockResolvedValue({
      events: [makeEvent('Artist A', dateA, venue.url)],
      usage: { inputTokens: 100, outputTokens: 50 },
    });

    const beforeCrawl = Date.now();
    const run = await crawlVenue(venue.id, mockBrowser);
    const afterCrawl = Date.now();
    expect(run.status).toBe('success');

    const [rowA] = await db
      .select()
      .from(events)
      .where(and(eq(events.venueId, venue.id), eq(events.artist, 'Artist A')));
    const [rowB] = await db
      .select()
      .from(events)
      .where(and(eq(events.venueId, venue.id), eq(events.artist, 'Artist B')));

    expect(rowA?.lastSeenAt).toBeDefined();
    // A was advertised — last_seen_at advanced into the crawl window.
    expect(rowA!.lastSeenAt.getTime()).toBeGreaterThanOrEqual(beforeCrawl);
    expect(rowA!.lastSeenAt.getTime()).toBeLessThanOrEqual(afterCrawl);
    expect(rowA?.firstMissingAt).toBeNull();

    // B was NOT advertised — last_seen_at stayed in the past, and
    // first_missing_at was stamped within the crawl window.
    expect(rowB?.lastSeenAt.getTime()).toBe(oldSeenAt.getTime());
    expect(rowB?.firstMissingAt).not.toBeNull();
    expect(rowB!.firstMissingAt!.getTime()).toBeGreaterThanOrEqual(beforeCrawl);
    expect(rowB!.firstMissingAt!.getTime()).toBeLessThanOrEqual(afterCrawl);
  });

  it('clears first_missing_at when a previously missing event reappears', async () => {
    const venue = await seedTestVenue();
    const dateA = futureDate(14);
    const dateB = futureDate(21);

    // Crawl 1: extraction returns only A. B will be marked missing.
    const oldSeenAt = new Date(Date.now() - 24 * 60 * 60 * 1000);
    await db.insert(events).values([
      {
        venueId: venue.id,
        title: 'Artist A Live',
        artist: 'Artist A',
        canonicalArtist: 'artist a',
        canonicalTitle: 'artist a live',
        date: dateA,
        status: 'upcoming',
        lastSeenAt: oldSeenAt,
        firstMissingAt: null,
      },
      {
        venueId: venue.id,
        title: 'Artist B Live',
        artist: 'Artist B',
        canonicalArtist: 'artist b',
        canonicalTitle: 'artist b live',
        date: dateB,
        status: 'upcoming',
        lastSeenAt: oldSeenAt,
        firstMissingAt: null,
      },
    ]);

    mockFetchPage.mockResolvedValueOnce({
      html: HTML_BASE,
      httpStatus: 200,
      finalUrl: venue.url,
    });
    mockExtractWithLlm.mockResolvedValueOnce({
      events: [makeEvent('Artist A', dateA, venue.url)],
      usage: { inputTokens: 100, outputTokens: 50 },
    });
    await crawlVenue(venue.id, mockBrowser);

    const [rowBAfterFirst] = await db
      .select()
      .from(events)
      .where(and(eq(events.venueId, venue.id), eq(events.artist, 'Artist B')));
    expect(rowBAfterFirst?.firstMissingAt).not.toBeNull();

    // Crawl 2: extraction now returns A AND B (B reappeared on the page).
    // Use a fresh HTML so the page-hash skip path doesn't fire.
    mockFetchPage.mockResolvedValueOnce({
      html: HTML_BASE_V2,
      httpStatus: 200,
      finalUrl: venue.url,
    });
    mockExtractWithLlm.mockResolvedValueOnce({
      events: [
        makeEvent('Artist A', dateA, venue.url),
        makeEvent('Artist B', dateB, venue.url),
      ],
      usage: { inputTokens: 100, outputTokens: 50 },
    });
    const beforeSecondCrawl = Date.now();
    await crawlVenue(venue.id, mockBrowser);

    const [rowBAfterSecond] = await db
      .select()
      .from(events)
      .where(and(eq(events.venueId, venue.id), eq(events.artist, 'Artist B')));

    expect(rowBAfterSecond?.firstMissingAt).toBeNull();
    expect(rowBAfterSecond?.lastSeenAt).toBeDefined();
    expect(rowBAfterSecond!.lastSeenAt.getTime()).toBeGreaterThanOrEqual(
      beforeSecondCrawl,
    );
  });

  it('does not touch first_missing_at when the crawl errors out', async () => {
    const venue = await seedTestVenue();
    const dateA = futureDate(14);
    const dateB = futureDate(21);

    const oldSeenAt = new Date(Date.now() - 24 * 60 * 60 * 1000);
    await db.insert(events).values([
      {
        venueId: venue.id,
        title: 'Artist A Live',
        artist: 'Artist A',
        canonicalArtist: 'artist a',
        canonicalTitle: 'artist a live',
        date: dateA,
        status: 'upcoming',
        lastSeenAt: oldSeenAt,
        firstMissingAt: null,
      },
      {
        venueId: venue.id,
        title: 'Artist B Live',
        artist: 'Artist B',
        canonicalArtist: 'artist b',
        canonicalTitle: 'artist b live',
        date: dateB,
        status: 'upcoming',
        lastSeenAt: oldSeenAt,
        firstMissingAt: null,
      },
    ]);

    // Simulate a hard fetch failure — crawl never reaches extraction.
    mockFetchPage.mockRejectedValue(new Error('network unreachable'));
    mockFetchPageHttp.mockRejectedValue(new Error('network unreachable'));

    const run = await crawlVenue(venue.id, mockBrowser);
    expect(run.status).toBe('failed');

    const [rowA] = await db
      .select()
      .from(events)
      .where(and(eq(events.venueId, venue.id), eq(events.artist, 'Artist A')));
    const [rowB] = await db
      .select()
      .from(events)
      .where(and(eq(events.venueId, venue.id), eq(events.artist, 'Artist B')));

    // Critical: a failed crawl must NEVER mark events stale, otherwise a
    // single bad day at the venue (DNS hiccup, transient 5xx) would flag
    // every event for admin review.
    expect(rowA?.firstMissingAt).toBeNull();
    expect(rowB?.firstMissingAt).toBeNull();
    expect(rowA?.lastSeenAt.getTime()).toBe(oldSeenAt.getTime());
    expect(rowB?.lastSeenAt.getTime()).toBe(oldSeenAt.getTime());
  });

  it('does not stamp first_missing_at when a successful crawl returns zero events', async () => {
    // Regression for the Red Rocks incident: a successful HTTP fetch whose
    // extraction returns zero events (bot-detected DOM, JS-repopulated grid,
    // LLM whiff) must NOT wipe the venue's entire catalog. Pass 2 stamps
    // first_missing_at on every unseen upcoming future event; with zero
    // events seen, that would hide the whole calendar in one crawl —
    // exactly what took the spotlight venue dark. The guard mirrors Pass 1:
    // no seen events → touch nothing, and let the #624 went-dark alert flag
    // it for a human instead.
    const venue = await seedTestVenue();
    const dateA = futureDate(14);
    const dateB = futureDate(21);

    const oldSeenAt = new Date(Date.now() - 24 * 60 * 60 * 1000);
    await db.insert(events).values([
      {
        venueId: venue.id,
        title: 'Artist A Live',
        artist: 'Artist A',
        canonicalArtist: 'artist a',
        canonicalTitle: 'artist a live',
        date: dateA,
        status: 'upcoming',
        lastSeenAt: oldSeenAt,
        firstMissingAt: null,
      },
      {
        venueId: venue.id,
        title: 'Artist B Live',
        artist: 'Artist B',
        canonicalArtist: 'artist b',
        canonicalTitle: 'artist b live',
        date: dateB,
        status: 'upcoming',
        lastSeenAt: oldSeenAt,
        firstMissingAt: null,
      },
    ]);

    // Fetch succeeds, extraction returns nothing — the incident's shape.
    mockFetchPage.mockResolvedValue({
      html: HTML_BASE,
      httpStatus: 200,
      finalUrl: venue.url,
    });
    mockExtractWithLlm.mockResolvedValue({
      events: [],
      usage: { inputTokens: 100, outputTokens: 50 },
    });

    const run = await crawlVenue(venue.id, mockBrowser);
    // Zero events extracted records as 'partial', not 'success' (#1162).
    expect(run.status).toBe('partial');
    expect(run.eventsFound).toBe(0);

    const [rowA] = await db
      .select()
      .from(events)
      .where(and(eq(events.venueId, venue.id), eq(events.artist, 'Artist A')));
    const [rowB] = await db
      .select()
      .from(events)
      .where(and(eq(events.venueId, venue.id), eq(events.artist, 'Artist B')));

    // Neither event may be flagged stale — a zero-event crawl is treated as
    // "we learned nothing", not "everything is gone". last_seen_at also
    // stays put because Pass 1 is skipped when no events were seen.
    expect(rowA?.firstMissingAt).toBeNull();
    expect(rowB?.firstMissingAt).toBeNull();
    expect(rowA?.lastSeenAt.getTime()).toBe(oldSeenAt.getTime());
    expect(rowB?.lastSeenAt.getTime()).toBe(oldSeenAt.getTime());
  });
});

describe('crawlVenue — canonical-artist + show_time upsert key (#1053)', () => {
  // (a) title-variant collapse: same venue/date/canonical_artist/show_time,
  // different billing titles → 1 row after upsert; canonical_title tracks
  // the latest crawl.
  it('collapses billing-title variants of the same show to one row', async () => {
    const venue = await seedTestVenue();
    const showDate = futureDate(14);

    // First crawl: "Hilary Duff" solo billing.
    mockFetchPage.mockResolvedValue({
      html: HTML_BASE,
      httpStatus: 200,
      finalUrl: venue.url,
    });
    mockExtractWithLlm.mockResolvedValue({
      events: [
        {
          title: 'Hilary Duff',
          rawTitle: 'Hilary Duff',
          artist: 'Hilary Duff',
          date: showDate,
          confidence: 0.9,
          sourceUrl: venue.url,
        },
      ],
      usage: { inputTokens: 100, outputTokens: 50 },
    });

    const firstRun = await crawlVenue(venue.id, mockBrowser);
    expect(firstRun.status).toBe('success');

    // Second crawl: same show, now billed with openers.
    mockFetchPage.mockResolvedValue({
      html: HTML_BASE_V2,
      httpStatus: 200,
      finalUrl: venue.url,
    });
    mockExtractWithLlm.mockResolvedValue({
      events: [
        {
          title: 'Hilary Duff with La Roux',
          rawTitle: 'Hilary Duff with La Roux',
          artist: 'Hilary Duff',
          date: showDate,
          confidence: 0.9,
          sourceUrl: venue.url,
        },
      ],
      usage: { inputTokens: 100, outputTokens: 50 },
    });

    const beforeSecondCrawl = Date.now();
    const secondRun = await crawlVenue(venue.id, mockBrowser);
    expect(secondRun.status).toBe('success');

    const rows = await db
      .select()
      .from(events)
      .where(eq(events.venueId, venue.id));

    // ONE row — the new key (canonical_artist + show_time) matches the
    // existing row; the display title updates to the latest billing.
    expect(rows).toHaveLength(1);
    expect(rows[0]!.canonicalTitle).toBe('hilary duff with la roux');
    // Pass 1 matched by canonical_artist — last_seen_at advanced.
    expect(rows[0]!.lastSeenAt.getTime()).toBeGreaterThanOrEqual(
      beforeSecondCrawl,
    );
    expect(rows[0]!.firstMissingAt).toBeNull();
  });

  // (b) double-header protection: same venue/date/canonical_artist, different
  // show_time values → 2 rows (matinee + evening stay distinct).
  it('keeps same-artist same-day double-headers as separate rows when show_time differs', async () => {
    const venue = await seedTestVenue();
    const showDate = futureDate(14);

    mockFetchPage.mockResolvedValue({
      html: HTML_BASE,
      httpStatus: 200,
      finalUrl: venue.url,
    });
    mockExtractWithLlm.mockResolvedValue({
      events: [
        {
          title: 'Hilary Duff Matinee',
          rawTitle: 'Hilary Duff Matinee',
          artist: 'Hilary Duff',
          date: showDate,
          showTime: '16:00',
          confidence: 0.9,
          sourceUrl: venue.url,
        },
        {
          title: 'Hilary Duff Evening',
          rawTitle: 'Hilary Duff Evening',
          artist: 'Hilary Duff',
          date: showDate,
          showTime: '19:00',
          confidence: 0.9,
          sourceUrl: venue.url,
        },
      ],
      usage: { inputTokens: 100, outputTokens: 50 },
    });

    const run = await crawlVenue(venue.id, mockBrowser);
    expect(run.status).toBe('success');

    const rows = await db
      .select()
      .from(events)
      .where(eq(events.venueId, venue.id));

    // TWO rows — different show_time values protect each double-header show.
    expect(rows).toHaveLength(2);
    const showTimes = rows.map((row) => row.showTime).sort();
    expect(showTimes).toEqual(['16:00:00', '19:00:00']);
  });

  // (c) null-showtime collapse: same venue/date/canonical_artist, both null
  // show_time, different titles → 1 row (NULLS NOT DISTINCT in the index).
  it('collapses null-show_time variants of the same show to one row', async () => {
    const venue = await seedTestVenue();
    const showDate = futureDate(14);

    // First crawl: no show_time, one title.
    mockFetchPage.mockResolvedValue({
      html: HTML_BASE,
      httpStatus: 200,
      finalUrl: venue.url,
    });
    mockExtractWithLlm.mockResolvedValue({
      events: [
        {
          title: 'Hilary Duff',
          rawTitle: 'Hilary Duff',
          artist: 'Hilary Duff',
          date: showDate,
          confidence: 0.9,
          sourceUrl: venue.url,
        },
      ],
      usage: { inputTokens: 100, outputTokens: 50 },
    });

    const firstRun = await crawlVenue(venue.id, mockBrowser);
    expect(firstRun.status).toBe('success');

    // Second crawl: no show_time, different title — still same show.
    mockFetchPage.mockResolvedValue({
      html: HTML_BASE_V2,
      httpStatus: 200,
      finalUrl: venue.url,
    });
    mockExtractWithLlm.mockResolvedValue({
      events: [
        {
          title: 'Hilary Duff: Greatest Hits Tour',
          rawTitle: 'Hilary Duff: Greatest Hits Tour',
          artist: 'Hilary Duff',
          date: showDate,
          confidence: 0.9,
          sourceUrl: venue.url,
        },
      ],
      usage: { inputTokens: 100, outputTokens: 50 },
    });

    const secondRun = await crawlVenue(venue.id, mockBrowser);
    expect(secondRun.status).toBe('success');

    const rows = await db
      .select()
      .from(events)
      .where(eq(events.venueId, venue.id));

    // ONE row — NULLS NOT DISTINCT in the index collapses null show_time
    // variants just as a matching non-null value would.
    expect(rows).toHaveLength(1);
    expect(rows[0]!.showTime).toBeNull();
    expect(rows[0]!.canonicalTitle).toBe('hilary duff: greatest hits tour');
  });

  // One night is one row even when the listings differ in the key: a timed
  // listing dates the stored untimed row, and a later untimed copy folds in.
  it('dates a stored untimed row from a timed listing, then folds an untimed copy into it', async () => {
    const venue = await seedTestVenue();
    const showDate = futureDate(14);
    const crawl = async (showTime?: string) => {
      mockFetchPage.mockResolvedValue({
        html: showTime === undefined ? HTML_BASE : HTML_BASE_V2,
        httpStatus: 200,
        finalUrl: venue.url,
      });
      mockExtractWithLlm.mockResolvedValue({
        events: [
          {
            title: 'Hilary Duff',
            rawTitle: 'Hilary Duff',
            artist: 'Hilary Duff',
            date: showDate,
            ...(showTime === undefined ? {} : { showTime }),
            confidence: 0.9,
            sourceUrl: venue.url,
          },
        ],
        usage: { inputTokens: 100, outputTokens: 50 },
      });
      expect((await crawlVenue(venue.id, mockBrowser)).status).toBe('success');
    };

    await crawl();
    await crawl('19:00');
    await crawl();

    const rows = await db
      .select()
      .from(events)
      .where(eq(events.venueId, venue.id));
    expect(rows).toHaveLength(1);
    expect(rows[0]!.showTime).toBe('19:00:00');
  });

  // The Beck case: the model once read "7:30 PM" as 07:30, and a later crawl got
  // it right. The corrected time must update the stored row, not insert a twin
  // (the dedup key includes the time).
  it('corrects a stored morning misread in place when the same show page now says evening', async () => {
    const venue = await seedTestVenue();
    const showDate = futureDate(14);
    const eventUrl = 'https://example.com/events/beck-ride-lonesome-tour-1/';
    const crawl = async (showTime: string, html: string) => {
      mockFetchPage.mockResolvedValue({
        html,
        httpStatus: 200,
        finalUrl: venue.url,
      });
      mockExtractWithLlm.mockResolvedValue({
        events: [
          {
            title: 'Beck: Ride Lonesome Tour',
            rawTitle: 'Beck: Ride Lonesome Tour',
            artist: 'Beck',
            date: showDate,
            showTime,
            eventUrl,
            confidence: 0.9,
            sourceUrl: venue.url,
          },
        ],
        usage: { inputTokens: 100, outputTokens: 50 },
      });
      expect((await crawlVenue(venue.id, mockBrowser)).status).toBe('success');
    };

    await crawl('07:30', HTML_BASE);
    await crawl('19:30', HTML_BASE_V2);

    const rows = await db
      .select()
      .from(events)
      .where(eq(events.venueId, venue.id));
    expect(rows).toHaveLength(1);
    expect(rows[0]!.showTime).toBe('19:30:00');
  });

  it('keeps the row, and so the link, when the same show page is credited to another act', async () => {
    const venue = await seedTestVenue();
    const showDate = futureDate(14);
    const crawl = async (artist: string, html: string) => {
      mockFetchPage.mockResolvedValue({
        html,
        httpStatus: 200,
        finalUrl: venue.url,
      });
      mockExtractWithLlm.mockResolvedValue({
        events: [
          {
            title: 'Denver Comes Alive ft. Eric Krasno',
            rawTitle: 'Denver Comes Alive ft. Eric Krasno',
            artist,
            observedPerformers: ['Eric Krasno'],
            observedSupportingArtists: [],
            date: showDate,
            showTime: '20:00',
            eventUrl: 'https://example.com/event/denver-comes-alive/',
            confidence: 0.9,
            sourceUrl: venue.url,
          },
        ],
        usage: { inputTokens: 100, outputTokens: 50 },
      });
      expect((await crawlVenue(venue.id, mockBrowser)).status).toBe('success');
      return db.select().from(events).where(eq(events.venueId, venue.id));
    };

    const [first] = await crawl('Denver Comes Alive', HTML_BASE);
    const rows = await crawl('Eric Krasno', HTML_BASE_V2);

    expect(rows).toHaveLength(1);
    expect(rows[0]!.id).toBe(first!.id);
    expect(rows[0]!.firstMissingAt).toBeNull();
    const merges = await db
      .select()
      .from(auditLog)
      .where(eq(auditLog.action, 'event.drift_duplicates_merged'));
    expect(merges).toHaveLength(0);
  });

  it('keeps "Rossi" and "Rossi." on one night as one row', async () => {
    const venue = await seedTestVenue();
    const showDate = futureDate(14);
    mockFetchPage.mockResolvedValue({
      html: HTML_BASE,
      httpStatus: 200,
      finalUrl: venue.url,
    });
    mockExtractWithLlm.mockResolvedValue({
      events: ['Rossi', 'Rossi.'].map((artist) => ({
        title: artist,
        rawTitle: artist,
        artist,
        date: showDate,
        confidence: 0.9,
        sourceUrl: venue.url,
      })),
      usage: { inputTokens: 100, outputTokens: 50 },
    });

    expect((await crawlVenue(venue.id, mockBrowser)).status).toBe('success');

    const rows = await db
      .select()
      .from(events)
      .where(eq(events.venueId, venue.id));
    expect(rows).toHaveLength(1);
  });
});

describe('crawlVenue — event_url self-heal (#1152)', () => {
  it('re-upserts an otherwise-unchanged event once the extractor supplies an eventUrl', async () => {
    const venue = await seedTestVenue();
    const showDate = futureDate(14);
    const extracted = {
      title: 'Hilary Duff',
      rawTitle: 'Hilary Duff',
      artist: 'Hilary Duff',
      date: showDate,
      confidence: 0.9,
      sourceUrl: venue.url,
    };

    // First crawl predates the extractor being able to name the show's
    // own page — the row lands with event_url NULL.
    mockFetchPage.mockResolvedValue({
      html: HTML_BASE,
      httpStatus: 200,
      finalUrl: venue.url,
    });
    mockExtractWithLlm.mockResolvedValue({
      events: [extracted],
      usage: { inputTokens: 100, outputTokens: 50 },
    });

    expect((await crawlVenue(venue.id, mockBrowser)).status).toBe('success');

    const beforeHeal = await db
      .select()
      .from(events)
      .where(eq(events.venueId, venue.id));
    expect(beforeHeal[0]!.eventUrl).toBeNull();

    // Second crawl: identical source fields (so the sourceHash matches and
    // the hash gate alone would skip the write), but now with an eventUrl.
    // The page HTML has to differ or the page-level hash short-circuits the
    // whole run before event processing.
    mockFetchPage.mockResolvedValue({
      html: HTML_BASE_V2,
      httpStatus: 200,
      finalUrl: venue.url,
    });
    mockExtractWithLlm.mockResolvedValue({
      events: [
        { ...extracted, eventUrl: 'https://venue.example.com/events/duff/' },
      ],
      usage: { inputTokens: 100, outputTokens: 50 },
    });

    const healRun = await crawlVenue(venue.id, mockBrowser);
    expect(healRun.status).toBe('success');
    expect(healRun.eventsUpdated).toBe(1);

    const rows = await db
      .select()
      .from(events)
      .where(eq(events.venueId, venue.id));
    expect(rows).toHaveLength(1);
    expect(rows[0]!.eventUrl).toBe('https://venue.example.com/events/duff/');
  });

  it('leaves an unchanged event alone when it still has no eventUrl', async () => {
    const venue = await seedTestVenue();
    const showDate = futureDate(14);
    const extracted = {
      title: 'Hilary Duff',
      rawTitle: 'Hilary Duff',
      artist: 'Hilary Duff',
      date: showDate,
      confidence: 0.9,
      sourceUrl: venue.url,
    };

    mockFetchPage.mockResolvedValue({
      html: HTML_BASE,
      httpStatus: 200,
      finalUrl: venue.url,
    });
    mockExtractWithLlm.mockResolvedValue({
      events: [extracted],
      usage: { inputTokens: 100, outputTokens: 50 },
    });

    await crawlVenue(venue.id, mockBrowser);

    mockFetchPage.mockResolvedValue({
      html: HTML_BASE_V2,
      httpStatus: 200,
      finalUrl: venue.url,
    });
    const secondRun = await crawlVenue(venue.id, mockBrowser);

    expect(secondRun.status).toBe('success');
    // Both counters: eventsInserted alone would still pass if the row were
    // wrongly re-upserted down the UPDATE path.
    expect(secondRun.eventsInserted).toBe(0);
    expect(secondRun.eventsUpdated).toBe(0);
  });
});

describe('crawlVenue — calendar-index ticketUrl rejection (#1152)', () => {
  // The reported GRiZ row's shape: the extractor named the venue's own
  // calendar as the ticketUrl, and the consumer CTA prefers ticketUrl over
  // eventUrl — so the fan landed on a list of every show at the venue
  // instead of the show's page.
  it('drops a ticketUrl that is just the crawled calendar index', async () => {
    const venue = await seedTestVenue();

    mockFetchPage.mockResolvedValue({
      html: HTML_BASE,
      httpStatus: 200,
      finalUrl: venue.url,
    });
    mockExtractWithLlm.mockResolvedValue({
      events: [
        {
          title: 'GRiZ',
          rawTitle: 'GRiZ',
          artist: 'GRiZ',
          date: futureDate(14),
          confidence: 0.9,
          sourceUrl: venue.url,
          ticketUrl: `${venue.url}/`,
          eventUrl: `${venue.url}/events/griz-1489047/`,
        },
      ],
      usage: { inputTokens: 100, outputTokens: 50 },
    });

    await crawlVenue(venue.id, mockBrowser);

    const rows = await db
      .select()
      .from(events)
      .where(eq(events.venueId, venue.id));
    expect(rows).toHaveLength(1);
    expect(rows[0]!.ticketUrl).toBeNull();
    expect(rows[0]!.eventUrl).toBe(`${venue.url}/events/griz-1489047/`);
  });

  it('keeps a genuine per-event ticketUrl', async () => {
    const venue = await seedTestVenue();

    mockFetchPage.mockResolvedValue({
      html: HTML_BASE,
      httpStatus: 200,
      finalUrl: venue.url,
    });
    mockExtractWithLlm.mockResolvedValue({
      events: [
        {
          title: 'GRiZ',
          rawTitle: 'GRiZ',
          artist: 'GRiZ',
          date: futureDate(14),
          confidence: 0.9,
          sourceUrl: venue.url,
          ticketUrl: 'https://www.axs.com/events/1489047/griz-tickets',
        },
      ],
      usage: { inputTokens: 100, outputTokens: 50 },
    });

    await crawlVenue(venue.id, mockBrowser);

    const rows = await db
      .select()
      .from(events)
      .where(eq(events.venueId, venue.id));
    expect(rows[0]!.ticketUrl).toBe(
      'https://www.axs.com/events/1489047/griz-tickets',
    );
  });
});

describe('crawlVenue — email await regression (#649)', () => {
  it('awaits sendCrawlFailureEmail before returning on the 3rd consecutive failure', async () => {
    // Locks in #649: the crawler runs as a Render cron that hard-exits via
    // process.exit(0); a fire-and-forget email Promise gets severed before
    // completion. This installs a deferred mock and asserts crawlVenue does
    // not resolve while the email Promise is pending.
    const { sendCrawlFailureEmail } = await import('./lib/email.js');
    const mockSendEmail = vi.mocked(sendCrawlFailureEmail);
    mockSendEmail.mockReset();

    // Seed venue at consecutiveFailures: 2 so the next failure makes it 3.
    // crawlMode: 'browser' forces fetchPage (the mock we control) instead
    // of the HTTP-first auto-detect path that would use fetchPageHttp.
    const [venue] = await db
      .insert(venues)
      .values({
        name: `Email Await Test ${crypto.randomUUID()}`,
        slug: `email-await-${crypto.randomUUID()}`,
        websiteUrl: 'https://email-await-test.example.com',
        consecutiveFailures: 2,
        crawlMode: 'browser',
      })
      .returning();
    if (!venue) throw new Error('venue insert returned no row');

    mockFetchPage.mockRejectedValue(new Error('boom'));

    let resolveEmail: () => void = () => {};
    const emailPromise = new Promise<void>((resolve) => {
      resolveEmail = resolve;
    });
    mockSendEmail.mockImplementationOnce(() => emailPromise);

    const crawlPromise = crawlVenue(venue.id, mockBrowser);
    let settled = false;
    void crawlPromise.then(() => {
      settled = true;
    });

    // Poll until execution has actually reached the email call site (mock
    // invoked). This isolates the await as what's blocking the outer
    // Promise — without this gate, the test could pass on slow upstream DB
    // work alone, even if the email weren't actually awaited.
    const reached = await pollUntil(
      () => mockSendEmail.mock.calls.length === 1,
    );
    expect(reached).toBe(true);

    // Yield once more so any synchronous continuation past the email call
    // (if the await were missing) would have had a chance to settle the
    // outer Promise. settled MUST still be false because the email Promise
    // is still pending.
    await new Promise((resolve) => setImmediate(resolve));
    expect(settled).toBe(false);

    resolveEmail();
    const result = await crawlPromise;
    expect(result.status).toBe('failed');
  });

  it('catches sendCrawlFailureEmail rejection without flipping the crawl_run status', async () => {
    const { sendCrawlFailureEmail } = await import('./lib/email.js');
    const mockSendEmail = vi.mocked(sendCrawlFailureEmail);
    mockSendEmail.mockReset();

    const [venue] = await db
      .insert(venues)
      .values({
        name: `Email Reject Test ${crypto.randomUUID()}`,
        slug: `email-reject-${crypto.randomUUID()}`,
        websiteUrl: 'https://email-reject-test.example.com',
        consecutiveFailures: 2,
        crawlMode: 'browser',
      })
      .returning();
    if (!venue) throw new Error('venue insert returned no row');

    mockFetchPage.mockRejectedValue(new Error('boom'));
    mockSendEmail.mockRejectedValueOnce(new Error('resend 500'));
    // reportFailure routes severity 'error' through console.error (PR #808
    // standardized operational failures onto stderr) — spy there, not on
    // console.log.
    const logSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    try {
      const result = await crawlVenue(venue.id, mockBrowser);
      expect(result.status).toBe('failed');

      const errorLog = logSpy.mock.calls
        .map((args) => String(args[0]))
        .find((line) => line.includes('crawl.email_error'));
      expect(errorLog).toBeDefined();
      expect(errorLog).toContain('resend 500');
    } finally {
      logSpy.mockRestore();
    }
  });
});

describe('crawlVenue — per-platform fetcher dispatch (#623)', () => {
  it('routes AEG-configured venues to the platform fetcher and writes a platform:aeg crawl_run', async () => {
    // Seed a venue marked platform='aeg'. Then stub global fetch (which the
    // AEG adapter uses) to return a minimal valid AEG response. crawlVenue
    // should skip the fetchPage/LLM path entirely and record the result
    // with extraction_strategy_used = 'platform:aeg'.
    const [venue] = await db
      .insert(venues)
      .values({
        name: `AEG Platform Test ${crypto.randomUUID()}`,
        slug: `aeg-platform-${crypto.randomUUID()}`,
        websiteUrl: 'https://aeg-platform-test.example.com',
        platform: 'aeg',
        platformVenueId: '2',
        crawlMode: 'browser',
        crawlDelayMs: 0,
      })
      .returning();
    if (!venue) throw new Error('venue insert returned no row');

    // Minimal AEG payload — one valid event matching the adapter's schema.
    const aegPayload = {
      meta: { total: 1 },
      events: [
        {
          eventId: 'evt-001',
          active: true,
          publishStatus: 1,
          title: {
            headlinersText: 'Test Headliner',
            supportingText: null,
            tour: null,
            eventTitleText: 'Test Show',
          },
          eventDateTimeISO: '2027-08-15T20:00:00-06:00',
          doorDateTime: '2027-08-15T19:00:00',
          ticketing: {
            url: 'https://example.com/buy',
            ticketURL: 'https://example.com/buy',
          },
        },
      ],
    };

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify(aegPayload), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }) as Response,
    );

    try {
      const run = await crawlVenue(venue.id, mockBrowser);
      expect(run.status).toBe('success');
      expect(run.extractionStrategyUsed).toBe('platform:aeg');
      expect(run.eventsFound).toBe(1);
      expect(run.httpStatusCode).toBeNull(); // platform path doesn't record HTTP status
      expect(run.pageHash).toBeNull(); // platform path doesn't compute pageHash

      // fetchPage / fetchPageHttp must NOT have been called — the platform
      // path skips the entire HTML retrieval stage.
      expect(mockFetchPage).not.toHaveBeenCalled();
      expect(mockFetchPageHttp).not.toHaveBeenCalled();

      // The AEG blob URL was hit instead.
      expect(fetchSpy).toHaveBeenCalledOnce();
      const calledUrl = String(fetchSpy.mock.calls[0]![0]);
      expect(calledUrl).toContain('aegwebprod.blob.core.windows.net');
      expect(calledUrl).toContain('/json/events/2/events.json');

      // The event landed in the events table with platform-fetched data.
      const [eventRow] = await db
        .select()
        .from(events)
        .where(eq(events.venueId, venue.id));
      expect(eventRow).toBeDefined();
      expect(eventRow!.artist).toBe('Test Headliner');
      expect(eventRow!.date).toBe('2027-08-15');
      expect(eventRow!.confidenceScore).toBe('1.00');
      // sourceUrl is the venue's website (matches the LLM path's convention)
      expect(eventRow!.sourceUrl).toBe(venue.websiteUrl);
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('does not auto-set crawlMode for a null-crawlMode venue on the platform path', async () => {
    // Regression for Copilot review on #662: the auto-detect crawlMode
    // write (which flips null → 'browser' on the first crawl) is intended
    // for the HTML path only. On the platform path we didn't actually
    // probe HTTP vs browser, so writing 'browser' here would silently
    // lose auto-detect if the operator later clears venue.platform.
    const [venue] = await db
      .insert(venues)
      .values({
        name: `Platform CrawlMode Test ${crypto.randomUUID()}`,
        slug: `platform-crawlmode-${crypto.randomUUID()}`,
        websiteUrl: 'https://platform-crawlmode-test.example.com',
        platform: 'aeg',
        platformVenueId: '2',
        crawlMode: null, // intentionally null
        crawlDelayMs: 0,
      })
      .returning();
    if (!venue) throw new Error('venue insert returned no row');

    const aegPayload = {
      meta: { total: 0 },
      events: [],
    };
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(
        new Response(JSON.stringify(aegPayload), { status: 200 }) as Response,
      );

    try {
      await crawlVenue(venue.id, mockBrowser);
      const [updatedVenue] = await db
        .select({ crawlMode: venues.crawlMode })
        .from(venues)
        .where(eq(venues.id, venue.id));
      expect(updatedVenue!.crawlMode).toBeNull();
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('falls through to the existing HTML path when venue.platform is null', async () => {
    // Sanity check that non-platform venues still hit fetchPage.
    const [venue] = await db
      .insert(venues)
      .values({
        name: `Non-Platform Test ${crypto.randomUUID()}`,
        slug: `non-platform-${crypto.randomUUID()}`,
        websiteUrl: 'https://non-platform-test.example.com',
        platform: null,
        crawlMode: 'browser',
        crawlDelayMs: 0,
      })
      .returning();
    if (!venue) throw new Error('venue insert returned no row');

    mockFetchPage.mockResolvedValue({
      html: '<html><body></body></html>',
      httpStatus: 200,
      finalUrl: venue.websiteUrl,
    });
    mockExtractWithLlm.mockResolvedValue({
      events: [],
      usage: { inputTokens: 0, outputTokens: 0 },
    });

    const run = await crawlVenue(venue.id, mockBrowser);
    // The LLM ran and returned nothing, so 'partial' — this test is about
    // strategy selection, not outcome (#1162).
    expect(run.status).toBe('partial');
    expect(run.extractionStrategyUsed).toBe('llm');
    expect(mockFetchPage).toHaveBeenCalled();
  });
});

describe('crawlVenue — non-concert auto-classification (#696)', () => {
  it('INSERT path sets hidden_from_consumer=true when LLM returns isConcert=false', async () => {
    const venue = await seedTestVenue();
    const dateA = futureDate(7);

    mockFetchPage.mockResolvedValue({
      html: HTML_BASE,
      finalUrl: venue.url,
      httpStatus: 200,
    });
    mockExtractWithLlm.mockResolvedValue({
      events: [
        {
          title: 'BASS BINGO – Wooli Edition!',
          artist: 'Wooli',
          date: dateA,
          confidence: 0.95,
          sourceUrl: venue.url,
          isConcert: false,
        },
      ],
      usage: {
        inputTokens: 100,
        outputTokens: 50,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
      },
    });

    await crawlVenue(venue.id, mockBrowser);

    const [row] = await db
      .select({
        hiddenFromConsumer: events.hiddenFromConsumer,
        artist: events.artist,
      })
      .from(events)
      .where(eq(events.venueId, venue.id));

    expect(row?.hiddenFromConsumer).toBe(true);
    expect(row?.artist).toBe('Wooli');
  });

  it('INSERT path sets hidden_from_consumer=false when LLM returns isConcert=true', async () => {
    const venue = await seedTestVenue();
    const dateA = futureDate(7);

    mockFetchPage.mockResolvedValue({
      html: HTML_BASE,
      finalUrl: venue.url,
      httpStatus: 200,
    });
    mockExtractWithLlm.mockResolvedValue({
      events: [
        {
          title: 'Wynonna Judd Live',
          artist: 'Wynonna Judd',
          date: dateA,
          confidence: 0.95,
          sourceUrl: venue.url,
          isConcert: true,
        },
      ],
      usage: {
        inputTokens: 100,
        outputTokens: 50,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
      },
    });

    await crawlVenue(venue.id, mockBrowser);

    const [row] = await db
      .select({ hiddenFromConsumer: events.hiddenFromConsumer })
      .from(events)
      .where(eq(events.venueId, venue.id));

    expect(row?.hiddenFromConsumer).toBe(false);
  });

  it('INSERT path defaults to hidden_from_consumer=false when LLM omits isConcert (fail-open)', async () => {
    const venue = await seedTestVenue();
    const dateA = futureDate(7);

    mockFetchPage.mockResolvedValue({
      html: HTML_BASE,
      finalUrl: venue.url,
      httpStatus: 200,
    });
    mockExtractWithLlm.mockResolvedValue({
      events: [
        {
          title: 'Ambiguous Show',
          artist: 'Ambiguous Artist',
          date: dateA,
          confidence: 0.8,
          sourceUrl: venue.url,
          // isConcert intentionally undefined
        },
      ],
      usage: {
        inputTokens: 100,
        outputTokens: 50,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
      },
    });

    await crawlVenue(venue.id, mockBrowser);

    const [row] = await db
      .select({ hiddenFromConsumer: events.hiddenFromConsumer })
      .from(events)
      .where(eq(events.venueId, venue.id));

    expect(row?.hiddenFromConsumer).toBe(false);
  });

  it('UPDATE path does NOT overwrite admin-set hidden_from_consumer=true even when LLM says isConcert=true', async () => {
    const venue = await seedTestVenue();
    const dateA = futureDate(7);

    // Seed an event with admin-overridden hidden_from_consumer=true.
    // Crawler re-extracts the same event with isConcert=true; should leave
    // the admin decision in place.
    await db.insert(events).values({
      venueId: venue.id,
      title: 'Originally Misclassified Show',
      artist: 'Test Artist',
      canonicalArtist: 'test artist',
      canonicalTitle: 'originally misclassified show',
      date: dateA,
      status: 'upcoming',
      hiddenFromConsumer: true,
      sourceHash: 'old-hash',
    });

    mockFetchPage.mockResolvedValue({
      html: HTML_BASE_V2, // different from any prior to bypass page-hash skip
      finalUrl: venue.url,
      httpStatus: 200,
    });
    mockExtractWithLlm.mockResolvedValue({
      events: [
        {
          // Title differs by case/whitespace only — canonicalizeTitle()
          // collapses both to "originally misclassified show", so the
          // upsert hits the UPDATE branch (where the hidden_from_consumer
          // preservation rule lives). This exercises the "raw title
          // changes without canonical_title changing" case: the stored
          // title should adopt the new variant while admin overrides stay
          // sticky. artist kept the same canonical form as the seeded row
          // so the new (canonical_artist, date, show_time) key resolves
          // to the existing row (#1053).
          title: 'ORIGINALLY  Misclassified Show',
          rawTitle: 'ORIGINALLY  Misclassified Show',
          artist: 'Test Artist',
          date: dateA,
          confidence: 0.95,
          sourceUrl: venue.url,
          isConcert: true, // LLM disagrees with admin
        },
      ],
      usage: {
        inputTokens: 100,
        outputTokens: 50,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
      },
    });

    await crawlVenue(venue.id, mockBrowser);

    const [row] = await db
      .select({
        hiddenFromConsumer: events.hiddenFromConsumer,
        title: events.title,
      })
      .from(events)
      .where(eq(events.venueId, venue.id));

    // Admin override sticks across re-crawl — the UPDATE branch's `set`
    // clause does not include hidden_from_consumer.
    expect(row?.hiddenFromConsumer).toBe(true);
    // Raw title updates to the new variant — title IS in the set clause,
    // and minor case/whitespace drift is normal across crawl runs.
    expect(row?.title).toBe('ORIGINALLY  Misclassified Show');
  });

  it.each([
    ['keeps', 'an unsure', true, ['Hans Zimmer']],
    ['clears', 'a sure', undefined, []],
  ])(
    '%s the lineup of a visible show on %s isConcert=false',
    async (_does, _how, reviewNeeded, headliners) => {
      const venue = await seedTestVenue();
      const date = futureDate(7);
      const usage = {
        inputTokens: 100,
        outputTokens: 50,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
      };
      const listing = {
        title: 'Hans Zimmer Live - The Next Level',
        artist: 'Hans Zimmer',
        observedPerformers: ['Hans Zimmer'],
        date,
        confidence: 1,
        sourceUrl: venue.url,
      };
      mockFetchPage.mockResolvedValue({
        html: HTML_BASE,
        finalUrl: venue.url,
        httpStatus: 200,
      });
      mockExtractWithLlm.mockResolvedValueOnce({ events: [listing], usage });
      await crawlVenue(venue.id, mockBrowser);

      mockFetchPage.mockResolvedValue({
        html: HTML_BASE_V2,
        finalUrl: venue.url,
        httpStatus: 200,
      });
      mockExtractWithLlm.mockResolvedValueOnce({
        events: [{ ...listing, isConcert: false, reviewNeeded }],
        usage,
      });
      await crawlVenue(venue.id, mockBrowser);

      const rows = await db
        .select({
          headliners: events.headliners,
          hiddenFromConsumer: events.hiddenFromConsumer,
        })
        .from(events)
        .where(eq(events.venueId, venue.id));
      expect(rows).toEqual([{ headliners, hiddenFromConsumer: false }]);
    },
  );

  it('INSERT path sets is_concert_review_needed=true when LLM returns reviewNeeded=true', async () => {
    const venue = await seedTestVenue();
    const dateA = futureDate(7);

    mockFetchPage.mockResolvedValue({
      html: HTML_BASE,
      finalUrl: venue.url,
      httpStatus: 200,
    });
    mockExtractWithLlm.mockResolvedValue({
      events: [
        {
          title: 'PRESIDENT: North American Campaign 2026',
          artist: 'PRESIDENT',
          date: dateA,
          confidence: 0.7,
          sourceUrl: venue.url,
          isConcert: false,
          reviewNeeded: true,
        },
      ],
      usage: {
        inputTokens: 100,
        outputTokens: 50,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
      },
    });

    await crawlVenue(venue.id, mockBrowser);

    const [row] = await db
      .select({
        hiddenFromConsumer: events.hiddenFromConsumer,
        isConcertReviewNeeded: events.isConcertReviewNeeded,
      })
      .from(events)
      .where(eq(events.venueId, venue.id));

    expect(row?.hiddenFromConsumer).toBe(true);
    expect(row?.isConcertReviewNeeded).toBe(true);
  });

  it('INSERT path defaults is_concert_review_needed=false when LLM omits reviewNeeded', async () => {
    const venue = await seedTestVenue();
    const dateA = futureDate(7);

    mockFetchPage.mockResolvedValue({
      html: HTML_BASE,
      finalUrl: venue.url,
      httpStatus: 200,
    });
    mockExtractWithLlm.mockResolvedValue({
      events: [
        {
          title: 'Wynonna Judd Live',
          artist: 'Wynonna Judd',
          date: dateA,
          confidence: 0.95,
          sourceUrl: venue.url,
          isConcert: true,
          // reviewNeeded intentionally undefined
        },
      ],
      usage: {
        inputTokens: 100,
        outputTokens: 50,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
      },
    });

    await crawlVenue(venue.id, mockBrowser);

    const [row] = await db
      .select({ isConcertReviewNeeded: events.isConcertReviewNeeded })
      .from(events)
      .where(eq(events.venueId, venue.id));

    expect(row?.isConcertReviewNeeded).toBe(false);
  });

  it('UPDATE path leaves is_concert_review_needed alone (crawler-frozen)', async () => {
    const venue = await seedTestVenue();
    const dateA = futureDate(7);

    // Seed an event with is_concert_review_needed=true (as if from a prior
    // crawl). Re-crawl with reviewNeeded=false; column should stay true.
    await db.insert(events).values({
      venueId: venue.id,
      title: 'Borderline Show',
      artist: 'Borderline Artist',
      canonicalArtist: 'borderline artist',
      canonicalTitle: 'borderline show',
      date: dateA,
      status: 'upcoming',
      isConcertReviewNeeded: true,
      sourceHash: 'old-hash',
    });

    mockFetchPage.mockResolvedValue({
      html: HTML_BASE_V2,
      finalUrl: venue.url,
      httpStatus: 200,
    });
    mockExtractWithLlm.mockResolvedValue({
      events: [
        {
          // Title differs by case/whitespace only — canonicalizeTitle()
          // collapses both to "borderline show", so the upsert hits the
          // UPDATE branch (where the isConcertReviewNeeded preservation
          // rule lives). Exercises the "raw title changes without
          // canonical_title changing" case alongside the crawler-frozen
          // assertion below.
          title: '  Borderline SHOW  ',
          rawTitle: '  Borderline SHOW  ',
          artist: 'Borderline Artist',
          date: dateA,
          confidence: 0.95,
          sourceUrl: venue.url,
          isConcert: true,
          reviewNeeded: false, // LLM now confident
        },
      ],
      usage: {
        inputTokens: 100,
        outputTokens: 50,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
      },
    });

    await crawlVenue(venue.id, mockBrowser);

    const [row] = await db
      .select({
        isConcertReviewNeeded: events.isConcertReviewNeeded,
        title: events.title,
      })
      .from(events)
      .where(eq(events.venueId, venue.id));

    expect(row?.isConcertReviewNeeded).toBe(true); // crawler-frozen
    // Raw title updates to the new case/whitespace variant — title IS in
    // the UPDATE branch's set clause, and minor drift is normal.
    expect(row?.title).toBe('  Borderline SHOW  ');
  });
});

describe('crawlVenue — auto-pause at threshold (#743)', () => {
  async function seedVenueWithCount(
    consecutiveFailures: number,
    active = true,
  ): Promise<{ id: string; name: string; url: string }> {
    const [venue] = await db
      .insert(venues)
      .values({
        name: `Auto-pause Test ${crypto.randomUUID()}`,
        slug: `auto-pause-${crypto.randomUUID()}`,
        websiteUrl: 'https://auto-pause-test.example.com',
        city: 'Denver',
        timezone: 'America/Denver',
        active,
        verified: true,
        crawlMode: 'browser',
        consecutiveFailures,
      })
      .returning();
    if (!venue) throw new Error('venue insert returned no row');
    return { id: venue.id, name: venue.name, url: venue.websiteUrl };
  }

  beforeEach(async () => {
    const { sendCrawlFailureEmail } = await import('./lib/email.js');
    vi.mocked(sendCrawlFailureEmail).mockReset();
    vi.mocked(sendCrawlFailureEmail).mockResolvedValue(undefined);
  });

  it('auto-pauses the venue on the 3rd consecutive failure', async () => {
    const venue = await seedVenueWithCount(2);
    mockFetchPage.mockRejectedValue(new Error('generic schema error'));

    await crawlVenue(venue.id, mockBrowser);

    const [row] = await db
      .select({
        active: venues.active,
        crawlPausedAt: venues.crawlPausedAt,
        consecutiveFailures: venues.consecutiveFailures,
      })
      .from(venues)
      .where(eq(venues.id, venue.id));
    expect(row?.consecutiveFailures).toBe(3);
    // The crawl pauses; the venue and its shows stay published.
    expect(row?.active).toBe(true);
    expect(row?.crawlPausedAt).toBeInstanceOf(Date);
  });

  it('does not auto-pause before the 3rd consecutive failure', async () => {
    const venue = await seedVenueWithCount(1);
    mockFetchPage.mockRejectedValue(new Error('generic schema error'));

    await crawlVenue(venue.id, mockBrowser);

    const [row] = await db
      .select({
        active: venues.active,
        crawlPausedAt: venues.crawlPausedAt,
        consecutiveFailures: venues.consecutiveFailures,
      })
      .from(venues)
      .where(eq(venues.id, venue.id));
    expect(row?.consecutiveFailures).toBe(2);
    expect(row?.active).toBe(true);
    expect(row?.crawlPausedAt).toBeNull();
  });

  it('does not re-pause a venue an admin has re-activated (count goes 3 → 4)', async () => {
    // Admin manually un-paused after the initial auto-pause. The venue's
    // bug hasn't been fixed yet, so the next crawl still fails. The CASE
    // guard in the UPDATE must NOT pause the crawl again (otherwise the
    // auto-pause would fight every admin resume indefinitely).
    const venue = await seedVenueWithCount(3, true);
    mockFetchPage.mockRejectedValue(new Error('generic schema error'));

    await crawlVenue(venue.id, mockBrowser);

    const [row] = await db
      .select({
        active: venues.active,
        crawlPausedAt: venues.crawlPausedAt,
        consecutiveFailures: venues.consecutiveFailures,
      })
      .from(venues)
      .where(eq(venues.id, venue.id));
    expect(row?.consecutiveFailures).toBe(4);
    expect(row?.active).toBe(true);
    expect(row?.crawlPausedAt).toBeNull();
  });

  it('sends the crawl-failure email exactly once, at the 3rd failure', async () => {
    const { sendCrawlFailureEmail } = await import('./lib/email.js');
    const mockSendEmail = vi.mocked(sendCrawlFailureEmail);
    const venue = await seedVenueWithCount(2);
    mockFetchPage.mockRejectedValue(new Error('generic schema error'));

    await crawlVenue(venue.id, mockBrowser);

    expect(mockSendEmail).toHaveBeenCalledTimes(1);
    expect(mockSendEmail).toHaveBeenCalledWith({
      venueName: venue.name,
      venueId: venue.id,
      consecutiveFailures: 3,
    });
  });

  it('does not re-send the email on subsequent failures', async () => {
    const { sendCrawlFailureEmail } = await import('./lib/email.js');
    const mockSendEmail = vi.mocked(sendCrawlFailureEmail);
    const venue = await seedVenueWithCount(3, true);
    mockFetchPage.mockRejectedValue(new Error('generic schema error'));

    await crawlVenue(venue.id, mockBrowser);

    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  it('notification body indicates auto-pause on the 3rd failure', async () => {
    const venue = await seedVenueWithCount(2);
    mockFetchPage.mockRejectedValue(new Error('generic schema error'));

    await crawlVenue(venue.id, mockBrowser);

    const { notifications } = await import('@concert-crawl/db');
    const rows = await db
      .select({ body: notifications.body, category: notifications.category })
      .from(notifications)
      .where(eq(notifications.category, 'crawl.failed'));
    expect(rows.length).toBe(1);
    expect(String(rows[0]?.body)).toMatch(/crawl paused/i);
  });

  it('notification body does NOT mention auto-pause on subsequent failures', async () => {
    const venue = await seedVenueWithCount(3, true);
    mockFetchPage.mockRejectedValue(new Error('generic schema error'));

    await crawlVenue(venue.id, mockBrowser);

    const { notifications } = await import('@concert-crawl/db');
    const rows = await db
      .select({ body: notifications.body, category: notifications.category })
      .from(notifications)
      .where(eq(notifications.category, 'crawl.failed'));
    expect(rows.length).toBe(1);
    expect(String(rows[0]?.body)).not.toMatch(/crawl paused/i);
  });

  it('fires the email exactly once when two concurrent crawls hit the threshold simultaneously', async () => {
    // The concrete race Copilot caught on PR #746: two workers (daily +
    // triggers cron) both read consecutiveFailures=2, both fail to fetch.
    // Without the SQL increment + CASE, both would compute
    // newFailureCount=3 and both would fire the auto-pause flip + the
    // crawl-failure email + the "crawl paused"-wording notification. With
    // the atomic UPDATE + RETURNING, exactly one worker sees the row land
    // on 3 (the other sees 4) and fires those threshold-only side-effects
    // once. The plain crawl.failed notification still inserts on both
    // workers — that's intentional re-alerting and is exercised by the
    // assertions below (two notifications, only one with "crawl paused").
    //
    // We deliberately use a deferred-rejection mock so both workers reach
    // the failure path *together*. Using mockRejectedValue would let worker
    // A's failure path commit (including the auto-pause that sets
    // crawl_paused_at) before worker B's initial venue SELECT — which would
    // then skip B as paused and never reach the race.
    const { sendCrawlFailureEmail } = await import('./lib/email.js');
    const mockSendEmail = vi.mocked(sendCrawlFailureEmail);
    const venue = await seedVenueWithCount(2);

    // 50ms delay before the throw guarantees both workers complete their
    // initial venue SELECT (where active=true) before either reaches the
    // failure path. Without this, A's mockRejectedValue would synchronously
    // fail in the same microtask cycle, letting A's UPDATE (which sets
    // crawl_paused_at) commit before B's SELECT even runs — and B would be
    // skipped as paused instead of racing through the threshold.
    mockFetchPage.mockImplementation(
      () =>
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('generic schema error')), 50),
        ),
    );

    await Promise.all([
      crawlVenue(venue.id, mockBrowser),
      crawlVenue(venue.id, mockBrowser),
    ]);

    const [row] = await db
      .select({
        active: venues.active,
        crawlPausedAt: venues.crawlPausedAt,
        consecutiveFailures: venues.consecutiveFailures,
      })
      .from(venues)
      .where(eq(venues.id, venue.id));
    expect(row?.consecutiveFailures).toBe(4);
    // The crawl pauses; the venue and its shows stay published.
    expect(row?.active).toBe(true);
    expect(row?.crawlPausedAt).toBeInstanceOf(Date);
    expect(mockSendEmail).toHaveBeenCalledTimes(1);
    expect(mockSendEmail).toHaveBeenCalledWith({
      venueName: venue.name,
      venueId: venue.id,
      consecutiveFailures: 3,
    });

    const { notifications } = await import('@concert-crawl/db');
    const noteRows = await db
      .select({ body: notifications.body })
      .from(notifications)
      .where(eq(notifications.category, 'crawl.failed'));
    expect(noteRows.length).toBe(2);
    const autoPausedNotes = noteRows.filter((rr) =>
      /crawl paused/i.test(String(rr.body)),
    );
    expect(autoPausedNotes.length).toBe(1);
  });

  // Block vs auto-pause are separate signals — see crawl.ts failure-path
  // comment. These tests pin the boundary so a future refactor can't
  // re-conflate them. Regression coverage for Copilot's round-3 review on
  // PR #746.
  it('does NOT auto-pause when the 3rd failure is an HTTP block (403)', async () => {
    const { sendCrawlFailureEmail } = await import('./lib/email.js');
    const mockSendEmail = vi.mocked(sendCrawlFailureEmail);
    const venue = await seedVenueWithCount(2);

    // CrawlFetchError with httpStatus 403 = isHttpBlocked = isBlocked.
    const { CrawlFetchError } = await import('./lib/fetcher.js');
    mockFetchPage.mockRejectedValue(new CrawlFetchError(403, 'Forbidden'));

    await crawlVenue(venue.id, mockBrowser);

    const [row] = await db
      .select({
        active: venues.active,
        blockedAt: venues.blockedAt,
        crawlPausedAt: venues.crawlPausedAt,
        consecutiveFailures: venues.consecutiveFailures,
      })
      .from(venues)
      .where(eq(venues.id, venue.id));
    expect(row?.consecutiveFailures).toBe(3);
    // A 403 at the 3rd consecutive failure sets blockedAt and does not
    // pause the crawl, so the admin trigger endpoint still accepts a
    // recovery trigger without an extra resume step.
    expect(row?.active).toBe(true);
    expect(row?.crawlPausedAt).toBeNull();
    expect(row?.blockedAt).not.toBeNull();
    expect(mockSendEmail).not.toHaveBeenCalled();

    // The block notice stands in for the three-strikes notice: one, not two.
    const { notifications } = await import('@concert-crawl/db');
    const noteRows = await db
      .select({ title: notifications.title, body: notifications.body })
      .from(notifications)
      .where(eq(notifications.category, 'crawl.failed'));
    expect(noteRows.length).toBe(1);
    expect(noteRows[0]?.title).toBe(`Crawl blocked: ${venue.name}`);
    expect(String(noteRows[0]?.body)).not.toMatch(/crawl paused/i);
  });

  it('does NOT auto-pause when the 3rd failure is a TimeoutError', async () => {
    const { sendCrawlFailureEmail } = await import('./lib/email.js');
    const mockSendEmail = vi.mocked(sendCrawlFailureEmail);
    const venue = await seedVenueWithCount(2);

    // TimeoutError + consecutiveFailures >= 2 = isTimeoutBlock = isBlocked.
    const timeoutError = new Error('Timeout exceeded');
    timeoutError.name = 'TimeoutError';
    mockFetchPage.mockRejectedValue(timeoutError);

    await crawlVenue(venue.id, mockBrowser);

    const [row] = await db
      .select({
        active: venues.active,
        blockedAt: venues.blockedAt,
        crawlPausedAt: venues.crawlPausedAt,
        consecutiveFailures: venues.consecutiveFailures,
      })
      .from(venues)
      .where(eq(venues.id, venue.id));
    expect(row?.consecutiveFailures).toBe(3);
    expect(row?.active).toBe(true);
    expect(row?.blockedAt).not.toBeNull();
    expect(row?.crawlPausedAt).toBeNull();
    expect(mockSendEmail).not.toHaveBeenCalled();

    // A timeout that newly blocks is a block: one block notice, which
    // stands in for the three-strikes notice.
    const { notifications } = await import('@concert-crawl/db');
    const noteRows = await db
      .select({ title: notifications.title, body: notifications.body })
      .from(notifications)
      .where(eq(notifications.category, 'crawl.failed'));
    expect(noteRows.length).toBe(1);
    expect(noteRows[0]?.title).toBe(`Crawl blocked: ${venue.name}`);
    expect(String(noteRows[0]?.body)).toMatch(/timed out/i);
    expect(String(noteRows[0]?.body)).not.toMatch(/crawl paused/i);
  });

  // Crawl rule: a 403 or 429 flags the venue blocked and notifies admin at
  // once, not only when the streak reaches three.
  describe('immediate block notice', () => {
    async function crawlFailedNotices(): Promise<
      { title: string; body: string | null; metadata: string | null }[]
    > {
      const { notifications } = await import('@concert-crawl/db');
      return db
        .select({
          title: notifications.title,
          body: notifications.body,
          metadata: notifications.metadata,
        })
        .from(notifications)
        .where(eq(notifications.category, 'crawl.failed'));
    }

    it.each([403, 429])(
      'a first %i on a healthy venue blocks it and notifies admin once',
      async (status) => {
        const venue = await seedVenueWithCount(0);
        const { CrawlFetchError } = await import('./lib/fetcher.js');
        mockFetchPage.mockRejectedValue(
          new CrawlFetchError(status, `HTTP ${status}`),
        );

        const result = await crawlVenue(venue.id, mockBrowser);

        const [row] = await db
          .select({
            blockedAt: venues.blockedAt,
            consecutiveFailures: venues.consecutiveFailures,
          })
          .from(venues)
          .where(eq(venues.id, venue.id));
        expect(row?.consecutiveFailures).toBe(1);
        expect(row?.blockedAt).toBeInstanceOf(Date);

        const notes = await crawlFailedNotices();
        expect(notes.length).toBe(1);
        expect(notes[0]?.title).toBe(`Crawl blocked: ${venue.name}`);
        expect(String(notes[0]?.body)).toContain(`HTTP ${status}`);
        expect(String(notes[0]?.body)).toMatch(/blocked/i);
        expect(JSON.parse(String(notes[0]?.metadata))).toEqual({
          venueId: venue.id,
          crawlRunId: result.id,
        });
      },
    );

    it('sends no new notice when an already-blocked venue 403s again', async () => {
      const venue = await seedVenueWithCount(1);
      await db
        .update(venues)
        .set({ blockedAt: new Date() })
        .where(eq(venues.id, venue.id));
      const { CrawlFetchError } = await import('./lib/fetcher.js');
      mockFetchPage.mockRejectedValue(new CrawlFetchError(403, 'Forbidden'));

      await crawlVenue(venue.id, mockBrowser);

      const [row] = await db
        .select({ consecutiveFailures: venues.consecutiveFailures })
        .from(venues)
        .where(eq(venues.id, venue.id));
      // The crawl ran and failed; only the notice is held back.
      expect(row?.consecutiveFailures).toBe(2);
      expect(await crawlFailedNotices()).toEqual([]);
    });

    it('sends one notice, not two, when a 403 newly blocks at the 3rd failure', async () => {
      const venue = await seedVenueWithCount(2);
      const { CrawlFetchError } = await import('./lib/fetcher.js');
      mockFetchPage.mockRejectedValue(new CrawlFetchError(403, 'Forbidden'));

      await crawlVenue(venue.id, mockBrowser);

      const notes = await crawlFailedNotices();
      expect(notes.length).toBe(1);
      expect(notes[0]?.title).toBe(`Crawl blocked: ${venue.name}`);
      // It replaces the three-strikes notice, so it carries the count.
      expect(notes[0]?.body).toBe(
        `${venue.name} answered with HTTP 403; crawling is blocked after 3 failures in a row`,
      );
    });

    it('still sends the three-strikes notice when an already-blocked venue fails a 3rd time', async () => {
      // Pins `!newlyBlocked`, not `!isBlocked`: only the run that first
      // blocks stands in for crawl.failed; a venue still blocked re-alerts.
      const venue = await seedVenueWithCount(2);
      await db
        .update(venues)
        .set({ blockedAt: new Date() })
        .where(eq(venues.id, venue.id));
      const { CrawlFetchError } = await import('./lib/fetcher.js');
      mockFetchPage.mockRejectedValue(new CrawlFetchError(403, 'Forbidden'));

      await crawlVenue(venue.id, mockBrowser);

      const notes = await crawlFailedNotices();
      expect(notes.length).toBe(1);
      expect(notes[0]?.title).toBe(`Crawl failing: ${venue.name}`);
    });

    it('names VenuePilot, not the venue, when the VenuePilot API answers 429', async () => {
      const venue = await seedVenueWithCount(0);
      const { VenuePilotFetchError } =
        await import('./lib/fetchers/venuepilot.js');
      mockFetchPage.mockRejectedValue(
        new VenuePilotFetchError(
          429,
          'https://www.venuepilot.co/graphql',
          'HTTP 429',
        ),
      );

      await crawlVenue(venue.id, mockBrowser);

      const [row] = await db
        .select({ blockedAt: venues.blockedAt })
        .from(venues)
        .where(eq(venues.id, venue.id));
      expect(row?.blockedAt).toBeInstanceOf(Date);
      const notes = await crawlFailedNotices();
      expect(notes.length).toBe(1);
      expect(notes[0]?.body).toBe(
        `VenuePilot answered with HTTP 429 for ${venue.name}; crawling is blocked`,
      );
    });

    it('keeps the run row and the audit when the block notice fails to insert', async () => {
      const venue = await seedVenueWithCount(0);
      const { CrawlFetchError } = await import('./lib/fetcher.js');
      mockFetchPage.mockRejectedValue(new CrawlFetchError(403, 'Forbidden'));
      const { notifications } = await import('@concert-crawl/db');
      const realInsert = db.insert.bind(db);
      const insertSpy = vi.spyOn(db, 'insert').mockImplementation((table) => {
        if (table === notifications) throw new Error('notice insert failed');
        return realInsert(table);
      });

      try {
        const result = await crawlVenue(venue.id, mockBrowser);
        expect(result.status).toBe('failed');
      } finally {
        insertSpy.mockRestore();
      }

      const runs = await db
        .select({ status: crawlRuns.status, reason: crawlRuns.reason })
        .from(crawlRuns)
        .where(eq(crawlRuns.venueId, venue.id));
      expect(runs).toEqual([{ status: 'failed', reason: 'blocked_http' }]);
      const audits = await db
        .select({ action: auditLog.action })
        .from(auditLog)
        .where(eq(auditLog.targetId, venue.id));
      expect(audits).toEqual([{ action: 'venue.crawl_blocked' }]);
      expect(await crawlFailedNotices()).toEqual([]);
    });

    it('sends no notice for a plain 500 at the 1st failure', async () => {
      const venue = await seedVenueWithCount(0);
      const { CrawlFetchError } = await import('./lib/fetcher.js');
      mockFetchPage.mockRejectedValue(
        new CrawlFetchError(500, 'Internal Server Error'),
      );

      await crawlVenue(venue.id, mockBrowser);

      const [row] = await db
        .select({ blockedAt: venues.blockedAt })
        .from(venues)
        .where(eq(venues.id, venue.id));
      expect(row?.blockedAt).toBeNull();
      expect(await crawlFailedNotices()).toEqual([]);
    });
  });
});

describe('crawlVenue — a trial re-crawl of a paused venue', () => {
  const PAUSED_AT = new Date('2026-11-01T09:00:00.000Z');

  // Paused by the crawler at its third strike, the state a trial is for.
  async function seedPausedVenue(
    overrides: Partial<typeof venues.$inferInsert> = {},
  ): Promise<{
    id: string;
    name: string;
    url: string;
  }> {
    const [venue] = await db
      .insert(venues)
      .values({
        name: `Trial Test ${crypto.randomUUID()}`,
        slug: `trial-${crypto.randomUUID()}`,
        websiteUrl: 'https://trial-test.example.com',
        city: 'Denver',
        timezone: 'America/Denver',
        active: true,
        verified: true,
        crawlMode: 'browser',
        consecutiveFailures: 3,
        crawlPausedAt: PAUSED_AT,
        ...overrides,
      })
      .returning();
    if (!venue) throw new Error('venue insert returned no row');
    return { id: venue.id, name: venue.name, url: venue.websiteUrl };
  }

  const crawlTrial = (venueId: string) =>
    crawlVenue(venueId, mockBrowser, undefined, [], false, null, true);

  async function venueState(venueId: string) {
    const [row] = await db
      .select({
        blockedAt: venues.blockedAt,
        crawlPausedAt: venues.crawlPausedAt,
        consecutiveFailures: venues.consecutiveFailures,
      })
      .from(venues)
      .where(eq(venues.id, venueId));
    return row;
  }

  async function crawlFailedNotes() {
    const { notifications } = await import('@concert-crawl/db');
    return db
      .select({ title: notifications.title, body: notifications.body })
      .from(notifications)
      .where(eq(notifications.category, 'crawl.failed'));
  }

  beforeEach(async () => {
    const { sendCrawlFailureEmail } = await import('./lib/email.js');
    vi.mocked(sendCrawlFailureEmail).mockReset();
    vi.mocked(sendCrawlFailureEmail).mockResolvedValue(undefined);
  });

  it('crawls past the pause, keeps the events and writes a trial run', async () => {
    const venue = await seedPausedVenue();
    mockFetchPage.mockResolvedValue({
      html: HTML_BASE,
      httpStatus: 200,
      finalUrl: venue.url,
    });
    mockExtractWithLlm.mockResolvedValue({
      events: [makeEvent('Trial Artist', futureDate(10), venue.url)],
      usage: { inputTokens: 100, outputTokens: 50 },
    });

    const run = await crawlTrial(venue.id);

    expect(run.status).toBe('success');
    expect(run.trial).toBe(true);
    expect(run.eventsInserted).toBe(1);
    const kept = await db
      .select({ id: events.id })
      .from(events)
      .where(eq(events.venueId, venue.id));
    expect(kept).toHaveLength(1);
    // A success does not reset the streak or lift the pause.
    const row = await venueState(venue.id);
    expect(row?.consecutiveFailures).toBe(3);
    expect(row?.crawlPausedAt?.getTime()).toBe(PAUSED_AT.getTime());
  });

  it('a normal crawl of the same paused venue is still skipped', async () => {
    const venue = await seedPausedVenue();

    const run = await crawlVenue(venue.id, mockBrowser);

    expect(run.status).toBe('skipped');
    expect(run.reason).toBe('crawl_paused');
    expect(run.trial).toBe(false);
    expect(mockFetchPage).not.toHaveBeenCalled();
  });

  it('a failing trial moves neither the streak nor the pause, and sends no failure notice', async () => {
    const { sendCrawlFailureEmail } = await import('./lib/email.js');
    const venue = await seedPausedVenue();
    mockFetchPage.mockRejectedValue(new Error('generic schema error'));

    const run = await crawlTrial(venue.id);

    expect(run.status).toBe('failed');
    expect(run.trial).toBe(true);
    const row = await venueState(venue.id);
    expect(row?.consecutiveFailures).toBe(3);
    expect(row?.crawlPausedAt?.getTime()).toBe(PAUSED_AT.getTime());
    expect(row?.blockedAt).toBeNull();
    expect(vi.mocked(sendCrawlFailureEmail)).not.toHaveBeenCalled();
    expect(await crawlFailedNotes()).toHaveLength(0);
    const audits = await db
      .select({ action: auditLog.action })
      .from(auditLog)
      .where(eq(auditLog.targetId, venue.id));
    expect(audits).toEqual([]);
  });

  it('a trial timeout is not inferred as a block', async () => {
    const venue = await seedPausedVenue();
    const timeoutError = new Error('Timeout exceeded');
    timeoutError.name = 'TimeoutError';
    mockFetchPage.mockRejectedValue(timeoutError);

    await crawlTrial(venue.id);

    const row = await venueState(venue.id);
    expect(row?.blockedAt).toBeNull();
    expect(row?.consecutiveFailures).toBe(3);
  });

  it('a trial hitting a 403 still flags the venue blocked, audits it and notifies', async () => {
    const { sendCrawlFailureEmail } = await import('./lib/email.js');
    const venue = await seedPausedVenue();
    mockFetchPage.mockRejectedValue(new CrawlFetchError(403, 'Forbidden'));

    const run = await crawlTrial(venue.id);

    expect(run.reason).toBe('blocked_http');
    const row = await venueState(venue.id);
    expect(row?.blockedAt).toBeInstanceOf(Date);
    expect(row?.consecutiveFailures).toBe(3);
    expect(row?.crawlPausedAt?.getTime()).toBe(PAUSED_AT.getTime());
    const audits = await db
      .select({ action: auditLog.action })
      .from(auditLog)
      .where(eq(auditLog.targetId, venue.id));
    expect(audits.map((audit) => audit.action)).toEqual([
      'venue.crawl_blocked',
    ]);
    const notes = await crawlFailedNotes();
    expect(notes).toHaveLength(1);
    expect(notes[0]?.title).toBe(`Crawl blocked: ${venue.name}`);
    expect(notes[0]?.body).toBe(
      `${venue.name} answered a test re-crawl with HTTP 403; crawling is blocked`,
    );
    expect(vi.mocked(sendCrawlFailureEmail)).not.toHaveBeenCalled();
  });

  it('a trial hitting a 429 is a block too', async () => {
    const venue = await seedPausedVenue();
    mockFetchPage.mockRejectedValue(
      new CrawlFetchError(429, 'Too Many Requests'),
    );

    const run = await crawlTrial(venue.id);

    expect(run.reason).toBe('blocked_http');
    const row = await venueState(venue.id);
    expect(row?.blockedAt).toBeInstanceOf(Date);
    expect(row?.consecutiveFailures).toBe(3);
    expect(row?.crawlPausedAt?.getTime()).toBe(PAUSED_AT.getTime());
    const notes = await crawlFailedNotes();
    expect(notes).toHaveLength(1);
    expect(String(notes[0]?.body)).toMatch(/429/);
  });

  it('re-extracts on a trial even when the page is unchanged', async () => {
    const venue = await seedPausedVenue();
    mockFetchPage.mockResolvedValue({
      html: HTML_BASE,
      httpStatus: 200,
      finalUrl: venue.url,
    });
    mockExtractWithLlm.mockResolvedValue({
      events: [makeEvent('Trial Artist', futureDate(10), venue.url)],
      usage: { inputTokens: 100, outputTokens: 50 },
    });

    await crawlTrial(venue.id); // stores the page hash
    const second = await crawlTrial(venue.id); // byte-identical page

    expect(second.status).toBe('success');
    expect(second.reason).not.toBe('page_unchanged');
    expect(mockExtractWithLlm).toHaveBeenCalledTimes(2);
  });

  it('skips a trial on a blocked venue without fetching it', async () => {
    const blockedAt = new Date('2026-11-02T09:00:00.000Z');
    const venue = await seedPausedVenue({ blockedAt });

    const run = await crawlTrial(venue.id);

    expect(run.status).toBe('skipped');
    expect(run.trial).toBe(true);
    expect(mockFetchPage).not.toHaveBeenCalled();
    expect(mockFetchPageHttp).not.toHaveBeenCalled();
    const row = await venueState(venue.id);
    expect(row?.blockedAt?.getTime()).toBe(blockedAt.getTime());
    expect(row?.consecutiveFailures).toBe(3);
    expect(row?.crawlPausedAt?.getTime()).toBe(PAUSED_AT.getTime());
  });

  it('runs a trial on a venue resumed since it was queued as a normal crawl', async () => {
    const venue = await seedPausedVenue({
      crawlPausedAt: null,
      consecutiveFailures: 2,
    });
    mockFetchPage.mockResolvedValue({
      html: HTML_BASE,
      httpStatus: 200,
      finalUrl: venue.url,
    });
    mockExtractWithLlm.mockResolvedValue({
      events: [makeEvent('Resumed Artist', futureDate(10), venue.url)],
      usage: { inputTokens: 100, outputTokens: 50 },
    });

    const run = await crawlTrial(venue.id);

    expect(run.status).toBe('success');
    expect(run.trial).toBe(false);
    // Counted like any crawl: the success resets the streak.
    const row = await venueState(venue.id);
    expect(row?.consecutiveFailures).toBe(0);
  });
});

describe('crawlVenue — insertedEventIds threading (#763)', () => {
  it('returns the DB ids of freshly inserted events on a first crawl', async () => {
    const venue = await seedTestVenue();
    const dateA = futureDate(10);
    const dateB = futureDate(11);

    mockFetchPage.mockResolvedValue({
      html: HTML_BASE,
      httpStatus: 200,
      finalUrl: venue.url,
    });
    mockExtractWithLlm.mockResolvedValue({
      events: [
        makeEvent('Fanout Artist A', dateA, venue.url),
        makeEvent('Fanout Artist B', dateB, venue.url),
      ],
      usage: { inputTokens: 100, outputTokens: 50 },
    });

    const run = await crawlVenue(venue.id, mockBrowser);
    expect(run.status).toBe('success');
    expect(run.eventsInserted).toBe(2);
    expect(run.insertedEventIds).toHaveLength(2);

    // Each returned id maps to a row actually inserted for this venue.
    const rows = await db
      .select({ id: events.id })
      .from(events)
      .where(eq(events.venueId, venue.id));
    const rowIds = rows.map((row) => row.id).sort();
    expect([...run.insertedEventIds].sort()).toEqual(rowIds);
  });

  it('returns no ids when a re-crawl only updates existing events', async () => {
    const venue = await seedTestVenue();
    const dateA = futureDate(10);
    const baseEvent = makeEvent('Fanout Update Artist', dateA, venue.url);

    mockFetchPage.mockResolvedValueOnce({
      html: HTML_BASE,
      httpStatus: 200,
      finalUrl: venue.url,
    });
    mockExtractWithLlm.mockResolvedValueOnce({
      events: [baseEvent],
      usage: { inputTokens: 100, outputTokens: 50 },
    });
    const first = await crawlVenue(venue.id, mockBrowser);
    expect(first.insertedEventIds).toHaveLength(1);

    // Re-crawl: same listing with a changed ticket URL (so the source hash
    // differs and the upsert runs) hits the UPDATE branch — canonical_artist
    // + date + show_time are unchanged so the conflict target resolves the
    // existing row. No new insert, so no id may leak into insertedEventIds
    // (an update must never re-trigger a "new show" alert downstream).
    mockFetchPage.mockResolvedValueOnce({
      html: HTML_BASE_V2,
      httpStatus: 200,
      finalUrl: venue.url,
    });
    mockExtractWithLlm.mockResolvedValueOnce({
      events: [
        {
          ...baseEvent,
          ticketUrl: `${venue.url}/tickets-updated`,
          title: 'Fanout Update Artist Live (Updated)',
        },
      ],
      usage: { inputTokens: 100, outputTokens: 50 },
    });
    const second = await crawlVenue(venue.id, mockBrowser);
    expect(second.status).toBe('success');
    expect(second.eventsUpdated).toBe(1);
    expect(second.insertedEventIds).toEqual([]);
  });

  it('returns no ids on the page-hash skip path', async () => {
    const venue = await seedTestVenue();
    const dateA = futureDate(10);

    mockFetchPage.mockResolvedValue({
      html: HTML_BASE,
      httpStatus: 200,
      finalUrl: venue.url,
    });
    mockExtractWithLlm.mockResolvedValue({
      events: [makeEvent('Fanout Skip Artist', dateA, venue.url)],
      usage: { inputTokens: 100, outputTokens: 50 },
    });
    await crawlVenue(venue.id, mockBrowser);

    // Identical HTML → page-hash skip.
    const skipped = await crawlVenue(venue.id, mockBrowser);
    expect(skipped.status).toBe('skipped');
    expect(skipped.insertedEventIds).toEqual([]);
  });

  it('returns no ids on the failed path', async () => {
    const venue = await seedTestVenue();
    mockFetchPage.mockRejectedValue(new Error('network unreachable'));
    mockFetchPageHttp.mockRejectedValue(new Error('network unreachable'));

    const run = await crawlVenue(venue.id, mockBrowser);
    expect(run.status).toBe('failed');
    expect(run.insertedEventIds).toEqual([]);
  });
});

describe('crawlVenue — force reprocess', () => {
  it('re-upserts an unchanged event to backfill supportingArtists only when force=true', async () => {
    const venue = await seedTestVenue();
    const dateA = futureDate(30);
    const baseEvent = makeEvent('Reprocess Artist', dateA, venue.url);

    mockFetchPage.mockResolvedValue({
      html: HTML_BASE,
      httpStatus: 200,
      finalUrl: venue.url,
    });
    // First crawl persists the event with no openers (legacy shape).
    mockExtractWithLlm.mockResolvedValue({
      events: [baseEvent],
      usage: { inputTokens: 100, outputTokens: 50 },
    });
    const first = await crawlVenue(venue.id, mockBrowser);
    expect(first.status).toBe('success');

    // Force the row into the pre-fix legacy state: null openers.
    await db
      .update(events)
      .set({ supportingArtists: null })
      .where(eq(events.venueId, venue.id));

    // The extractor now yields the SAME event (identical title/date/times, so
    // the source hash is unchanged; identical HTML, so the page hash is
    // unchanged) but with openers present.
    mockExtractWithLlm.mockResolvedValue({
      events: [{ ...baseEvent, observedSupportingArtists: ['Opener One'] }],
      usage: { inputTokens: 100, outputTokens: 50 },
    });

    // A normal re-crawl hits the venue-level page-hash skip and never
    // re-extracts, so the legacy null stays put.
    const skipped = await crawlVenue(venue.id, mockBrowser);
    expect(skipped.status).toBe('skipped');
    const [afterSkip] = await db
      .select({ supportingArtists: events.supportingArtists })
      .from(events)
      .where(eq(events.venueId, venue.id));
    expect(afterSkip?.supportingArtists).toBeNull();

    // A forced re-crawl bypasses both skips and re-upserts, backfilling the
    // openers even though nothing in the hashed fields changed.
    const forced = await crawlVenue(venue.id, mockBrowser, undefined, [], true);
    expect(forced.status).not.toBe('skipped');
    const [afterForce] = await db
      .select({ supportingArtists: events.supportingArtists })
      .from(events)
      .where(eq(events.venueId, venue.id));
    expect(afterForce?.supportingArtists).toEqual(['Opener One']);
  });
});

describe('crawlVenue — run reasons and fetched pages (admin 1a)', () => {
  it('writes robots_disallowed when robots.txt disallows the venue', async () => {
    const venue = await seedTestVenue();
    vi.mocked(checkRobots).mockResolvedValueOnce({ status: 'disallowed' });

    const run = await crawlVenue(venue.id, mockBrowser);

    expect(run.status).toBe('failed');
    expect(run.reason).toBe('robots_disallowed');
  });

  it('reads a Ticketmaster venue without asking its own site anything', async () => {
    vi.stubEnv('TICKETMASTER_API_KEY', 'test-key');
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      Response.json({
        _embedded: {
          events: [
            {
              id: 'show-1',
              name: 'Test Headliner',
              url: 'https://www.ticketmaster.com/event/show-1',
              dates: { start: { localDate: '2027-08-15' } },
              _embedded: {
                venues: [{ id: 'KovZ917AI2V' }],
                attractions: [{ name: 'Test Headliner' }],
              },
            },
          ],
        },
        page: { totalElements: 1, totalPages: 1 },
      }),
    );
    const venue = await seedTestVenue();
    await db
      .update(venues)
      .set({ websiteUrl: 'https://www.thejunkyard.com/' })
      .where(eq(venues.id, venue.id));
    vi.mocked(checkRobots).mockClear();
    vi.mocked(isAiUseAllowed).mockClear();

    try {
      const run = await crawlVenue(venue.id, mockBrowser);

      expect(run.status).toBe('success');
      expect(run.extractionStrategyUsed).toBe('platform:ticketmaster');
      expect(run.eventsFound).toBe(1);
      expect(vi.mocked(checkRobots).mock.calls.map(([url]) => url)).toEqual([
        'https://app.ticketmaster.com/discovery/v2/events.json',
      ]);
      expect(isAiUseAllowed).not.toHaveBeenCalled();
      // Nothing was learned about the venue's own robots.txt.
      const [row] = await db
        .select({ checkedAt: venues.robotsTxtCheckedAt })
        .from(venues)
        .where(eq(venues.id, venue.id));
      expect(row?.checkedAt).toBeNull();
    } finally {
      fetchSpy.mockRestore();
      vi.unstubAllEnvs();
    }
  });

  it("keeps the venue's robots.txt verdict when Ticketmaster's own disallows", async () => {
    vi.stubEnv('TICKETMASTER_API_KEY', 'test-key');
    const venue = await seedTestVenue();
    await db
      .update(venues)
      .set({ websiteUrl: 'https://www.thejunkyard.com/' })
      .where(eq(venues.id, venue.id));
    vi.mocked(checkRobots).mockResolvedValueOnce({ status: 'disallowed' });

    try {
      const run = await crawlVenue(venue.id, mockBrowser);

      expect(run.reason).toBe('robots_disallowed');
      const [row] = await db
        .select({ allowed: venues.robotsTxtAllowed })
        .from(venues)
        .where(eq(venues.id, venue.id));
      expect(row?.allowed).not.toBe(false);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('names Ticketmaster in the notice when its API refuses', async () => {
    vi.stubEnv('TICKETMASTER_API_KEY', 'test-key');
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(null, { status: 429 }));
    const venue = await seedTestVenue();
    await db
      .update(venues)
      .set({ websiteUrl: 'https://www.thejunkyard.com/' })
      .where(eq(venues.id, venue.id));

    try {
      await crawlVenue(venue.id, mockBrowser).catch(() => undefined);

      const { notifications } = await import('@concert-crawl/db');
      const [notice] = await db
        .select({ body: notifications.body })
        .from(notifications);
      expect(notice?.body).toMatch(/^Ticketmaster answered with HTTP 429 for /);
    } finally {
      fetchSpy.mockRestore();
      vi.unstubAllEnvs();
    }
  });

  it('writes crawl_paused for a paused venue', async () => {
    const venue = await seedTestVenue();
    await db
      .update(venues)
      .set({ crawlPausedAt: new Date() })
      .where(eq(venues.id, venue.id));

    const run = await crawlVenue(venue.id, mockBrowser);

    expect(run.status).toBe('skipped');
    expect(run.reason).toBe('crawl_paused');
  });

  it('writes blocked_http for a 403', async () => {
    const venue = await seedTestVenue();
    mockFetchPage.mockRejectedValueOnce(new CrawlFetchError(403, 'HTTP 403'));

    const run = await crawlVenue(venue.id, mockBrowser);

    expect(run.reason).toBe('blocked_http');
  });

  it('writes page_unchanged when the page hash matches the last success', async () => {
    const venue = await seedTestVenue();
    mockFetchPage.mockResolvedValue({
      html: HTML_BASE,
      httpStatus: 200,
      finalUrl: venue.url,
    });
    mockExtractWithLlm.mockResolvedValueOnce({
      events: [makeEvent('Reason Band', futureDate(10), venue.url)],
      usage: { inputTokens: 1, outputTokens: 1 },
    });
    await crawlVenue(venue.id, mockBrowser);

    const run = await crawlVenue(venue.id, mockBrowser);

    expect(run.status).toBe('skipped');
    expect(run.reason).toBe('page_unchanged');
  });

  it('flushes the pages a run fetched beside its row', async () => {
    const venue = await seedTestVenue();
    mockFetchPage.mockImplementationOnce(
      async (_url, _browser, _delay, _wait, _selector, fetchLog) => {
        fetchLog?.record({
          url: venue.url,
          finalUrl: venue.url,
          httpStatus: 200,
          mode: 'browser',
          body: HTML_BASE,
        });
        fetchLog?.record({
          url: `${venue.url}/page-2`,
          httpStatus: 200,
          mode: 'browser',
        });
        return { html: HTML_BASE, httpStatus: 200, finalUrl: venue.url };
      },
    );
    mockExtractWithLlm.mockResolvedValueOnce({
      events: [makeEvent('Pages Band', futureDate(11), venue.url)],
      usage: { inputTokens: 1, outputTokens: 1 },
    });

    const run = await crawlVenue(venue.id, mockBrowser);

    const pages = await db
      .select()
      .from(crawlRunPages)
      .where(eq(crawlRunPages.crawlRunId, run.id));
    expect(pages).toHaveLength(2);
    expect(pages.find((page) => page.url === venue.url)?.bytes).toBe(
      Buffer.byteLength(HTML_BASE),
    );
  });
});

describe('crawlVenue — system audit rows (admin 1b)', () => {
  const systemRows = () =>
    db.select().from(auditLog).where(eq(auditLog.actorId, 'system:crawler'));

  async function seedWithFailures(consecutiveFailures: number) {
    const [venue] = await db
      .insert(venues)
      .values({
        name: `System Audit Venue ${crypto.randomUUID()}`,
        slug: `system-audit-${crypto.randomUUID()}`,
        websiteUrl: 'https://system-audit.example.com',
        consecutiveFailures,
        crawlMode: 'browser',
      })
      .returning();
    if (!venue) throw new Error('venue insert returned no row');
    return venue;
  }

  it('records venue.crawl_auto_paused on the third failure, once', async () => {
    const venue = await seedWithFailures(2);
    mockFetchPage.mockRejectedValueOnce(new Error('boom'));

    const run = await crawlVenue(venue.id, mockBrowser);

    const rows = await systemRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      action: 'venue.crawl_auto_paused',
      targetId: venue.id,
    });
    expect(rows[0]?.metadata).toMatchObject({
      crawlRunId: run.id,
      consecutiveFailures: 3,
    });
  });

  it('writes nothing for the first or second failure', async () => {
    const venue = await seedWithFailures(0);
    mockFetchPage.mockRejectedValueOnce(new Error('boom'));

    await crawlVenue(venue.id, mockBrowser);

    expect(await systemRows()).toHaveLength(0);
  });

  it('records venue.crawl_blocked on a 403', async () => {
    const venue = await seedWithFailures(0);
    mockFetchPage.mockRejectedValueOnce(new CrawlFetchError(403, 'HTTP 403'));

    await crawlVenue(venue.id, mockBrowser);

    const rows = await systemRows();
    expect(rows.map((row) => row.action)).toEqual(['venue.crawl_blocked']);
    expect(rows[0]?.targetId).toBe(venue.id);
  });
});

describe('crawlVenue — a test crawl of a draft venue', () => {
  async function seedDraftVenue(
    overrides: Partial<typeof venues.$inferInsert> = {},
  ): Promise<{ id: string; url: string }> {
    const [venue] = await db
      .insert(venues)
      .values({
        name: `Draft Test ${crypto.randomUUID()}`,
        slug: `draft-${crypto.randomUUID()}`,
        websiteUrl: 'https://draft-test.example.com',
        city: 'Denver',
        timezone: 'America/Denver',
        active: false,
        wentLiveAt: null,
        crawlMode: 'browser',
        consecutiveFailures: 1,
        ...overrides,
      })
      .returning();
    if (!venue) throw new Error('venue insert returned no row');
    return { id: venue.id, url: venue.websiteUrl };
  }

  const crawlTest = (venueId: string) =>
    crawlVenue(
      venueId,
      mockBrowser,
      undefined,
      [],
      false,
      null,
      false,
      undefined,
      true,
    );

  async function venueState(venueId: string) {
    const [row] = await db
      .select({
        blockedAt: venues.blockedAt,
        crawlPausedAt: venues.crawlPausedAt,
        consecutiveFailures: venues.consecutiveFailures,
        lastCrawledAt: venues.lastCrawledAt,
      })
      .from(venues)
      .where(eq(venues.id, venueId));
    return row;
  }

  it('reads the shows, writes no event, and records the result', async () => {
    const venue = await seedDraftVenue();
    mockFetchPage.mockResolvedValue({
      html: HTML_BASE,
      httpStatus: 200,
      finalUrl: venue.url,
    });
    mockExtractWithLlm.mockResolvedValue({
      events: [
        makeEvent('Test Artist One', futureDate(10), venue.url),
        makeEvent('Test Artist Two', futureDate(11), venue.url),
      ],
      usage: { inputTokens: 100, outputTokens: 50 },
    });

    const run = await crawlTest(venue.id);

    expect(run.status).toBe('success');
    expect(run.trial).toBe(true);
    expect(run.eventsInserted).toBe(0);
    expect(run.insertedEventIds).toEqual([]);
    expect(run.testResult).toMatchObject({
      status: 'found',
      strategy: 'llm',
      found: 2,
      counts: { html: 0, jsonLd: 0, haiku: 2 },
      crawlRunId: run.id,
      error: null,
    });
    expect(run.testResult?.samples.map((sample) => sample.artist)).toEqual([
      'Test Artist One',
      'Test Artist Two',
    ]);
    const kept = await db
      .select({ id: events.id })
      .from(events)
      .where(eq(events.venueId, venue.id));
    expect(kept).toHaveLength(0);
    const row = await venueState(venue.id);
    expect(row?.consecutiveFailures).toBe(1);
    expect(row?.lastCrawledAt).toBeNull();
    expect(row?.crawlPausedAt).toBeNull();
  });

  it('a failing test reports the error and moves no venue state', async () => {
    const venue = await seedDraftVenue();
    mockFetchPage.mockRejectedValue(new Error('Request failed with 429'));

    const run = await crawlTest(venue.id);

    expect(run.status).toBe('failed');
    expect(run.testResult?.status).toBe('failed');
    expect(run.testResult?.error).toContain('429');
    const row = await venueState(venue.id);
    expect(row?.consecutiveFailures).toBe(1);
    expect(row?.crawlPausedAt).toBeNull();
    expect(row?.blockedAt).toBeNull();
  });

  it('does not let a test make the first real crawl read as unchanged', async () => {
    const venue = await seedDraftVenue();
    mockFetchPage.mockResolvedValue({
      html: HTML_BASE,
      httpStatus: 200,
      finalUrl: venue.url,
    });
    mockExtractWithLlm.mockResolvedValue({
      events: [makeEvent('Same Page Band', futureDate(10), venue.url)],
      usage: { inputTokens: 1, outputTokens: 1 },
    });
    await crawlTest(venue.id);
    await db
      .update(venues)
      .set({ active: true, wentLiveAt: new Date(), verified: true })
      .where(eq(venues.id, venue.id));

    const run = await crawlVenue(venue.id, mockBrowser);

    expect(run.reason).not.toBe('page_unchanged');
    expect(run.eventsInserted).toBe(1);
  });

  it('a draft that stops before the page still reports a result', async () => {
    const venue = await seedDraftVenue({
      crawlPausedAt: new Date('2026-11-01T09:00:00.000Z'),
    });

    const run = await crawlTest(venue.id);

    expect(run.status).toBe('skipped');
    expect(run.testResult).toMatchObject({
      status: 'failed',
      crawlRunId: run.id,
    });
    expect(run.testResult?.error).toContain('paused');
    expect(mockFetchPage).not.toHaveBeenCalled();
  });

  it('refuses a live venue, even one that is hidden now', async () => {
    const live = await seedDraftVenue({ active: true, wentLiveAt: new Date() });
    const hidden = await seedDraftVenue({
      active: false,
      wentLiveAt: new Date(),
    });

    await expect(crawlTest(live.id)).rejects.toThrow(/not a draft/);
    await expect(crawlTest(hidden.id)).rejects.toThrow(/not a draft/);
    expect(mockFetchPage).not.toHaveBeenCalled();
  });

  it('a normal crawl refuses a draft', async () => {
    const draft = await seedDraftVenue();

    await expect(crawlVenue(draft.id, mockBrowser)).rejects.toThrow(
      /not active\/verified/,
    );
  });
});

describe('crawlVenue — Missing a show? Done by itself', () => {
  async function seedReport(venueId: string, artist: string, date: string) {
    const { feedback } = await import('@concert-crawl/db');
    const [row] = await db
      .insert(feedback)
      .values({
        userId: 'user_fan',
        pageUrl: '/browse',
        category: 'missing_show',
        message: `${artist} is missing`,
        metadata: { show: { venueId, artist, eventDate: date } },
      })
      .returning({ id: feedback.id });
    if (!row) throw new Error('seedReport: no row');
    return row.id;
  }

  async function reportState(id: string) {
    const { feedback } = await import('@concert-crawl/db');
    const [row] = await db
      .select({ status: feedback.status, resolvedBy: feedback.resolvedBy })
      .from(feedback)
      .where(eq(feedback.id, id));
    return row;
  }

  beforeEach(async () => {
    await db.execute(sql`TRUNCATE feedback RESTART IDENTITY CASCADE`);
  });

  it('a crawl that inserts the reported show moves the report to Done', async () => {
    const venue = await seedTestVenue();
    const date = futureDate(12);
    const reportId = await seedReport(venue.id, 'Reported Artist', date);
    mockFetchPage.mockResolvedValue({
      html: HTML_BASE,
      httpStatus: 200,
      finalUrl: venue.url,
    });
    mockExtractWithLlm.mockResolvedValue({
      events: [makeEvent('Reported Artist', date, venue.url)],
      usage: { inputTokens: 100, outputTokens: 50 },
    });

    const run = await crawlVenue(venue.id, mockBrowser);

    expect(run.status).toBe('success');
    expect(await reportState(reportId)).toEqual({
      status: 'resolved',
      resolvedBy: null,
    });
  });

  it('a trial re-crawl leaves the report open', async () => {
    const [venue] = await db
      .insert(venues)
      .values({
        name: `Trial Missing Show ${crypto.randomUUID()}`,
        slug: `trial-missing-${crypto.randomUUID()}`,
        websiteUrl: 'https://trial-missing.example.com',
        city: 'Denver',
        timezone: 'America/Denver',
        active: true,
        verified: true,
        crawlMode: 'browser',
        consecutiveFailures: 3,
        crawlPausedAt: new Date('2026-11-01T09:00:00.000Z'),
      })
      .returning();
    if (!venue) throw new Error('venue insert returned no row');
    const date = futureDate(12);
    const reportId = await seedReport(venue.id, 'Reported Artist', date);
    mockFetchPage.mockResolvedValue({
      html: HTML_BASE,
      httpStatus: 200,
      finalUrl: venue.websiteUrl,
    });
    mockExtractWithLlm.mockResolvedValue({
      events: [makeEvent('Reported Artist', date, venue.websiteUrl)],
      usage: { inputTokens: 100, outputTokens: 50 },
    });

    const run = await crawlVenue(
      venue.id,
      mockBrowser,
      undefined,
      [],
      false,
      null,
      true,
    );

    expect(run.trial).toBe(true);
    expect(run.eventsInserted).toBe(1);
    expect(await reportState(reportId)).toEqual({
      status: 'unread',
      resolvedBy: null,
    });
  });
});
