import { describe, it, expect, beforeEach } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { auditLog, db, events, feedback, venues } from '@concert-crawl/db';
import { canonicalizeArtist } from '@concert-crawl/types';

import { resolveMissingShows } from './missing-show-resolve.js';
import { SYSTEM_CRAWLER_ACTOR } from './system-audit.js';

const CRAWLED_AT = new Date('2026-12-01T10:04:00.000Z');
const EVENT_DATE = '2027-03-14';

async function reset(): Promise<void> {
  await db.execute(
    sql`TRUNCATE events, venues, feedback, audit_log RESTART IDENTITY CASCADE`,
  );
}

async function seedVenue(): Promise<string> {
  const [venue] = await db
    .insert(venues)
    .values({
      name: 'Missing Show Venue',
      slug: `missing-show-${crypto.randomUUID()}`,
      websiteUrl: 'https://missing-show.example',
    })
    .returning({ id: venues.id });
  if (!venue) throw new Error('seedVenue: no row');
  return venue.id;
}

async function seedEvent(
  venueId: string,
  artist: string,
  overrides: Partial<typeof events.$inferInsert> = {},
): Promise<string> {
  const [row] = await db
    .insert(events)
    .values({
      venueId,
      title: `${artist} Live`,
      artist,
      canonicalArtist: canonicalizeArtist(artist),
      date: EVENT_DATE,
      ...overrides,
    })
    .returning({ id: events.id });
  if (!row) throw new Error('seedEvent: no row');
  return row.id;
}

async function seedReport(
  venueId: string,
  artist: string,
  overrides: Partial<typeof feedback.$inferInsert> = {},
): Promise<string> {
  const [row] = await db
    .insert(feedback)
    .values({
      userId: 'user_fan',
      pageUrl: '/browse',
      category: 'missing_show',
      message: `${artist} is missing`,
      metadata: { show: { venueId, artist, eventDate: EVENT_DATE } },
      ...overrides,
    })
    .returning({ id: feedback.id });
  if (!row) throw new Error('seedReport: no row');
  return row.id;
}

async function readReport(id: string) {
  const [row] = await db.select().from(feedback).where(eq(feedback.id, id));
  if (!row) throw new Error('readReport: no row');
  return row;
}

beforeEach(reset);

describe('resolveMissingShows', () => {
  it('moves a matching open report to Done by itself and records the crawl', async () => {
    const venueId = await seedVenue();
    const eventId = await seedEvent(venueId, 'Mannequin Pussy');
    const reportId = await seedReport(venueId, 'mannequin pussy', {
      status: 'flagged',
    });

    const result = await resolveMissingShows({
      venueId,
      insertedEventIds: [eventId],
      crawledAt: CRAWLED_AT,
    });

    expect(result).toEqual({ open: 1, resolved: 1 });
    const report = await readReport(reportId);
    expect(report.status).toBe('resolved');
    expect(report.resolvedBy).toBeNull();
    expect(report.resolvedAt?.toISOString()).toBe(CRAWLED_AT.toISOString());
    expect(report.metadata).toEqual({
      show: { venueId, artist: 'mannequin pussy', eventDate: EVENT_DATE },
      listedByCrawl: { eventId, crawledAt: CRAWLED_AT.toISOString() },
    });

    const audits = await db
      .select()
      .from(auditLog)
      .where(eq(auditLog.targetId, reportId));
    expect(audits).toHaveLength(1);
    expect(audits[0]?.actorId).toBe(SYSTEM_CRAWLER_ACTOR);
    expect(audits[0]?.action).toBe('feedback.update');
  });

  it('matches a billed support act, not only the headliner', async () => {
    const venueId = await seedVenue();
    const eventId = await seedEvent(venueId, 'Big Headliner', {
      canonicalSupporting: [canonicalizeArtist('Small Opener')],
    });
    const reportId = await seedReport(venueId, 'Small Opener');

    await resolveMissingShows({
      venueId,
      insertedEventIds: [eventId],
      crawledAt: CRAWLED_AT,
    });

    expect((await readReport(reportId)).status).toBe('resolved');
  });

  it('leaves a report open when nothing inserted answers it', async () => {
    const venueId = await seedVenue();
    const otherVenueId = await seedVenue();
    // Same artist, another date.
    const otherDate = await seedEvent(venueId, 'Mannequin Pussy', {
      date: '2027-03-15',
    });
    // Same date, a different band.
    const otherBand = await seedEvent(venueId, 'Completely Different Band');
    // A match that was already listed, so this crawl did not insert it.
    await seedEvent(venueId, 'Mannequin Pussy');
    // A match at another venue.
    const otherVenue = await seedEvent(otherVenueId, 'Mannequin Pussy');
    // A hidden row the event page would not open.
    const hidden = await seedEvent(venueId, 'Mannequin Pussy', {
      showTime: '21:00',
      hiddenFromConsumer: true,
    });
    const reportId = await seedReport(venueId, 'Mannequin Pussy');

    const result = await resolveMissingShows({
      venueId,
      insertedEventIds: [otherDate, otherBand, otherVenue, hidden],
      crawledAt: CRAWLED_AT,
    });

    expect(result.resolved).toBe(0);
    const report = await readReport(reportId);
    expect(report.status).toBe('unread');
    expect(report.resolvedAt).toBeNull();
  });

  it('never touches a report already in Done', async () => {
    const venueId = await seedVenue();
    const eventId = await seedEvent(venueId, 'Mannequin Pussy');
    const reportId = await seedReport(venueId, 'Mannequin Pussy', {
      status: 'archived',
      resolvedBy: 'user_admin',
    });

    const result = await resolveMissingShows({
      venueId,
      insertedEventIds: [eventId],
      crawledAt: CRAWLED_AT,
    });

    expect(result).toEqual({ open: 0, resolved: 0 });
    const report = await readReport(reportId);
    expect(report.status).toBe('archived');
    expect(report.resolvedBy).toBe('user_admin');
  });

  it('reads nothing when the crawl inserted nothing', async () => {
    const venueId = await seedVenue();
    await seedEvent(venueId, 'Mannequin Pussy');
    const reportId = await seedReport(venueId, 'Mannequin Pussy');

    const result = await resolveMissingShows({
      venueId,
      insertedEventIds: [],
      crawledAt: CRAWLED_AT,
    });

    expect(result).toEqual({ open: 0, resolved: 0 });
    expect((await readReport(reportId)).status).toBe('unread');
  });

  it('reads no report for a night the crawl inserted nothing on', async () => {
    const venueId = await seedVenue();
    const eventId = await seedEvent(venueId, 'Mannequin Pussy', {
      date: '2027-03-15',
    });
    const reportId = await seedReport(venueId, 'Mannequin Pussy');

    const result = await resolveMissingShows({
      venueId,
      insertedEventIds: [eventId],
      crawledAt: CRAWLED_AT,
    });

    expect(result).toEqual({ open: 0, resolved: 0 });
    expect((await readReport(reportId)).status).toBe('unread');
  });

  it('skips a report whose stored show does not parse', async () => {
    const venueId = await seedVenue();
    const eventId = await seedEvent(venueId, 'Mannequin Pussy');
    const reportId = await seedReport(venueId, 'Mannequin Pussy', {
      // No artist; the date is the crawl's, so the report is read and skipped.
      metadata: { show: { venueId, eventDate: EVENT_DATE } },
    });

    const result = await resolveMissingShows({
      venueId,
      insertedEventIds: [eventId],
      crawledAt: CRAWLED_AT,
    });

    expect(result).toEqual({ open: 1, resolved: 0 });
    expect((await readReport(reportId)).status).toBe('unread');
  });
});
