import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('@hono/clerk-auth', () => ({
  clerkMiddleware: () => async (_c: unknown, next: () => Promise<void>) =>
    next(),
  getAuth: () => ({
    userId: 'test-admin-1',
    sessionClaims: { metadata: { role: 'admin' } },
  }),
}));

import { eq, isNull } from 'drizzle-orm';
import { createApp } from '../../app.js';
import {
  clearTables,
  seedCrawlRun,
  seedEvent,
  seedUserEvent,
  seedUserProfile,
  seedVenue,
} from '../../test/helpers/seed.js';
import { testDb } from '../../test/helpers/db.js';
import { crawlTriggers, events, venues } from '@concert-crawl/db';
import type { NeedsYouCount, NeedsYouItem } from '@concert-crawl/types';
import { addDays, denverDate } from './lib/needs-you/keys.js';

const app = createApp();
const DAY_MS = 24 * 60 * 60 * 1000;
const inDays = (days: number): string => addDays(denverDate(new Date()), days);
const RUN_AT = new Date(Date.now() - 2 * DAY_MS);
const SEEN_AT = new Date(Date.now() - 3 * DAY_MS);

const post = (path: string, body?: unknown) =>
  app.request(`/v1/admin/needs-you${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

const queue = async (): Promise<{
  data: NeedsYouItem[];
  count: NeedsYouCount;
}> => {
  const res = await app.request('/v1/admin/needs-you');
  expect(res.status).toBe(200);
  return res.json();
};

const kindsOf = (items: NeedsYouItem[]) => items.map((item) => item.kind);

const noticeOf = (items: NeedsYouItem[]) => {
  const notice = items.find((item) => item.kind === 'venue-notice');
  if (notice?.kind !== 'venue-notice') throw new Error('no venue notice');
  return notice;
};

/** `dropped` shows gone in one run, and `listed` others the last run still saw. */
const seedDrop = async (
  dropped: number,
  listed: number,
  { slug = 'globe-hall', runAt = RUN_AT } = {},
) => {
  const venue = await seedVenue({ name: 'Globe Hall', slug });
  await seedCrawlRun(venue.id, {
    status: 'success',
    durationMs: 60_000,
    createdAt: new Date(runAt.getTime() + 60_000),
  });
  const gone = [];
  for (let index = 0; index < dropped; index += 1) {
    gone.push(
      await seedEvent(venue.id, {
        verified: true,
        artist: `Gone Act ${index}`,
        date: inDays(index + 1),
        lastSeenAt: SEEN_AT,
        firstMissingAt: runAt,
      }),
    );
  }
  for (let index = 0; index < listed; index += 1) {
    await seedEvent(venue.id, {
      verified: true,
      artist: `Listed Act ${index}`,
      date: inDays(index + 1),
      lastSeenAt: new Date(runAt.getTime() + 30_000),
    });
  }
  return { venue, gone };
};

describe('admin needs-you venue notice', () => {
  beforeEach(async () => {
    await clearTables();
  });

  it('makes one item of a run that drops 5 shows, counting each fan once', async () => {
    const { venue, gone } = await seedDrop(5, 20);
    await seedUserProfile('fan-1');
    await seedUserProfile('fan-2');
    await seedUserEvent('fan-1', gone[0]?.id ?? '');
    await seedUserEvent('fan-1', gone[1]?.id ?? '');
    await seedUserEvent('fan-2', gone[1]?.id ?? '');

    const { data, count } = await queue();
    expect(kindsOf(data)).toEqual(['venue-notice']);
    expect(count.decisions).toBe(1);
    expect(count.byKind['venue-notice']).toBe(1);
    expect(count.byKind['show-dropped']).toBe(0);
    const notice = noticeOf(data);
    expect(notice).toMatchObject({
      key: `venue-notice:${venue.id}:${RUN_AT.getTime()}`,
      title: '5 Globe Hall shows dropped off in one run',
      fanDate: inDays(1),
      watchers: 2,
      otherShowsCrawledFine: 20,
      runAt: RUN_AT.toISOString(),
      lastSeenAt: SEEN_AT.toISOString(),
      venueLive: true,
    });
    expect(notice.shows.map((show) => show.eventId)).toEqual(
      gone.map((event) => event.id),
    );
    expect(notice.shows.map((show) => show.watchers)).toEqual([1, 2, 0, 0, 0]);
    expect(notice.answers.map((answer) => answer.slug)).toEqual([
      'look_at_each',
      're_crawl_now',
    ]);
  });

  it('keeps show cards under the bar, and for shows other runs dropped', async () => {
    const { venue } = await seedDrop(4, 20);
    // A fifth show, dropped a day later: another run, so not the same notice.
    await seedEvent(venue.id, {
      verified: true,
      artist: 'Later Act',
      date: inDays(9),
      firstMissingAt: new Date(RUN_AT.getTime() + DAY_MS),
    });
    const { data } = await queue();
    expect(new Set(kindsOf(data))).toEqual(new Set(['show-dropped']));
    expect(data).toHaveLength(5);
  });

  it('counts a quarter of a small venue’s listings', async () => {
    await seedDrop(3, 9);
    expect(kindsOf((await queue()).data)).toEqual(['venue-notice']);
  });

  it('splits on Look at each without counting it as handled, and Undo groups again', async () => {
    const { gone } = await seedDrop(5, 20);
    const { key } = noticeOf((await queue()).data);
    const path = `/items/${encodeURIComponent(key)}/answer`;

    const res = await post(path, { answer: 'look_at_each' });
    expect(res.status).toBe(200);
    const body: { data: { auditId: string; undoable: boolean } } =
      await res.json();
    expect(body.data.undoable).toBe(true);

    const split = await queue();
    expect(split.data.map((item) => item.key)).toEqual(
      gone.map((event) => `show-dropped:${event.id}:${RUN_AT.getTime()}`),
    );
    expect(split.count.handledToday).toBe(0);
    // Already split, so there is no notice left to answer.
    expect((await post(path, { answer: 'look_at_each' })).status).toBe(404);

    expect((await post(`/answers/${body.data.auditId}/undo`)).status).toBe(200);
    expect(kindsOf((await queue()).data)).toEqual(['venue-notice']);
  });

  it('queues a re-crawl, and does not offer one on a paused venue', async () => {
    const { venue } = await seedDrop(5, 20);
    const { key } = noticeOf((await queue()).data);
    const res = await post(`/items/${encodeURIComponent(key)}/answer`, {
      answer: 're_crawl_now',
    });
    expect(res.status).toBe(200);
    const queued = await testDb
      .select()
      .from(crawlTriggers)
      .where(eq(crawlTriggers.venueId, venue.id));
    expect(queued).toHaveLength(1);

    await testDb
      .update(venues)
      .set({ crawlPausedAt: new Date() })
      .where(eq(venues.id, venue.id));
    expect(
      noticeOf((await queue()).data).answers.map((answer) => answer.slug),
    ).toEqual(['look_at_each']);
  });

  it('snoozing hides the shows with the notice; Not useful brings them back one by one', async () => {
    await seedDrop(5, 20);
    const { key } = noticeOf((await queue()).data);
    const path = `/items/${encodeURIComponent(key)}/snooze`;
    const until = new Date(Date.now() + DAY_MS).toISOString();
    expect((await post(path, { until })).status).toBe(200);
    expect((await queue()).data).toEqual([]);

    expect((await post(path, { notUseful: true })).status).toBe(200);
    const { data } = await queue();
    expect(data).toHaveLength(5);
    expect(new Set(kindsOf(data))).toEqual(new Set(['show-dropped']));
  });

  it('keeps a snoozed notice whole when it later falls under the bar', async () => {
    const { gone } = await seedDrop(5, 20);
    const { key } = noticeOf((await queue()).data);
    const until = new Date(Date.now() + DAY_MS).toISOString();
    await post(`/items/${encodeURIComponent(key)}/snooze`, { until });
    await testDb
      .update(events)
      .set({ date: inDays(-1) })
      .where(eq(events.id, gone[0]?.id ?? ''));
    expect((await queue()).data).toEqual([]);
  });

  it('never pulls a show snoozed on its own into a notice', async () => {
    const { gone } = await seedDrop(4, 20);
    const until = new Date(Date.now() + DAY_MS).toISOString();
    const shows = (await queue()).data;
    for (const show of shows)
      await post(`/items/${encodeURIComponent(show.key)}/snooze`, { until });
    // The listings shrink, so four would now clear the bar.
    await testDb
      .update(events)
      .set({ hiddenFromConsumer: true })
      .where(isNull(events.firstMissingAt));
    expect(gone).toHaveLength(4);
    expect((await queue()).data).toEqual([]);
  });

  it('turns notices back on from the notice key', async () => {
    await seedDrop(5, 20);
    const { key } = noticeOf((await queue()).data);
    const path = `/items/${encodeURIComponent(key)}/snooze`;
    await post(path, { notUseful: true });
    const res = await app.request(`/v1/admin/needs-you${path}`, {
      method: 'DELETE',
    });
    expect(await res.json()).toMatchObject({ data: { clearedNotUseful: 1 } });
    expect(kindsOf((await queue()).data)).toEqual(['venue-notice']);
  });
});
