import { beforeEach, describe, expect, it, vi } from 'vitest';
import { asc, eq, sql } from 'drizzle-orm';
import { crawlRuns, db, notifications, venues } from '@concert-crawl/db';
import type { CrawlRunReason } from '@concert-crawl/db';

const mockSendEmail = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock('./email.js', () => ({ sendRobotsSkipEmail: mockSendEmail }));

import {
  checkRobotsSkipStreak,
  type RobotsSkipOutcome,
} from './robots-skip-alert.js';

const HTTP_429 = 'robots.txt unreachable (HTTP 429); not crawled';

async function seedVenue(slug: string): Promise<string> {
  const [venue] = await db
    .insert(venues)
    .values({ name: 'Summit', slug, websiteUrl: `https://${slug}.example` })
    .returning({ id: venues.id });
  if (!venue) throw new Error('seedVenue: no row');
  return venue.id;
}

/** Night `n` of the story, at the nightly crawl's hour. */
const night = (n: number): Date => new Date(Date.UTC(2026, 10, 25 + n, 9, 20));

async function seedRun(
  venueId: string,
  createdAt: Date,
  reason: CrawlRunReason | null,
  trial = false,
): Promise<string> {
  const [run] = await db
    .insert(crawlRuns)
    .values({
      venueId,
      status: reason === null ? 'success' : 'skipped',
      reason,
      trial,
      createdAt,
    })
    .returning({ id: crawlRuns.id });
  if (!run) throw new Error('seedRun: no row');
  return run.id;
}

/** One night turned away at robots.txt, as crawlVenue records and checks it. */
async function shutOut(
  venueId: string,
  when: Date,
): Promise<RobotsSkipOutcome> {
  const crawlRunId = await seedRun(venueId, when, 'robots_unreachable');
  return checkRobotsSkipStreak({
    venueId,
    venueName: 'Summit',
    crawlRunId,
    errorMessage: HTTP_429,
    now: when,
  });
}

const alerts = (): Promise<(typeof notifications.$inferSelect)[]> =>
  db
    .select()
    .from(notifications)
    .where(eq(notifications.category, 'crawl.robots_unreachable'))
    .orderBy(asc(notifications.createdAt));

describe('checkRobotsSkipStreak', () => {
  beforeEach(async () => {
    mockSendEmail.mockClear();
    await db.execute(
      sql`TRUNCATE events, venues, crawl_runs, notifications, cost_tracking RESTART IDENTITY CASCADE`,
    );
  });

  it('stays quiet for one or two bad nights and alerts on the third', async () => {
    const venueId = await seedVenue('summit');
    await seedRun(venueId, night(0), null);

    const quiet = { fired: false, reason: 'short_streak' };
    expect(await shutOut(venueId, night(1))).toEqual(quiet);
    expect(await shutOut(venueId, night(2))).toEqual(quiet);
    expect(await alerts()).toHaveLength(0);

    expect(await shutOut(venueId, night(3))).toEqual({
      fired: true,
      streak: 3,
      since: night(1),
    });
    const [alert] = await alerts();
    expect(alert?.type).toBe('admin_alert');
    expect(alert?.title).toBe('Not crawled since Nov 26, 2026: Summit');
    expect(alert?.body).toContain('HTTP 429');
    expect(mockSendEmail).toHaveBeenCalledExactlyOnceWith({
      venueName: 'Summit',
      venueId,
      streak: 3,
      since: 'Nov 26, 2026',
      lastAnswer: HTTP_429,
    });
  });

  it('repeats weekly, not nightly, across the 28 nights that went unnoticed', async () => {
    const venueId = await seedVenue('summit');
    await seedRun(venueId, night(0), null);

    const firedOn: number[] = [];
    for (let day = 1; day <= 28; day += 1) {
      if ((await shutOut(venueId, night(day))).fired) firedOn.push(day);
    }

    expect(firedOn).toEqual([3, 8, 15, 22]);
    expect(mockSendEmail).toHaveBeenCalledTimes(4);
  });

  it('alerts at once for a venue already shut out when the alert ships', async () => {
    const venueId = await seedVenue('summit');
    for (let day = 1; day <= 28; day += 1) {
      await seedRun(venueId, night(day), 'robots_unreachable');
    }

    expect(await shutOut(venueId, night(29))).toMatchObject({
      fired: true,
      streak: 29,
    });
  });

  it('starts over when a crawl gets through, then alerts afresh', async () => {
    const venueId = await seedVenue('summit');
    for (const day of [1, 2, 3]) await shutOut(venueId, night(day));
    // An unchanged page still means robots.txt answered.
    await seedRun(venueId, night(4), 'page_unchanged');

    expect((await shutOut(venueId, night(5))).fired).toBe(false);
    expect((await shutOut(venueId, night(6))).fired).toBe(false);
    expect(await shutOut(venueId, night(7))).toMatchObject({
      fired: true,
      streak: 3,
      since: night(5),
    });
    expect(await alerts()).toHaveLength(2);
  });

  it('leaves test re-crawls out of the streak, either way', async () => {
    const venueId = await seedVenue('summit');
    await shutOut(venueId, night(1));
    await seedRun(venueId, night(2), 'robots_unreachable', true);
    expect((await shutOut(venueId, night(3))).fired).toBe(false);
    await seedRun(venueId, night(4), null, true);
    expect(await shutOut(venueId, night(5))).toMatchObject({
      fired: true,
      streak: 3,
    });
  });

  it('counts each venue on its own', async () => {
    const summit = await seedVenue('summit');
    const marquis = await seedVenue('marquis');
    for (const day of [1, 2]) {
      await shutOut(summit, night(day));
      await shutOut(marquis, night(day));
    }
    expect(await alerts()).toHaveLength(0);
  });

  it('keeps the alert when the email fails', async () => {
    mockSendEmail.mockRejectedValueOnce(new Error('Resend is down'));
    const venueId = await seedVenue('summit');
    for (const day of [1, 2]) await shutOut(venueId, night(day));

    expect((await shutOut(venueId, night(3))).fired).toBe(true);
    expect(await alerts()).toHaveLength(1);
  });
});
