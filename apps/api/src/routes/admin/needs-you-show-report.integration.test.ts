import { beforeEach, describe, expect, it, vi } from 'vitest';

interface TestAuth {
  userId: string;
  sessionClaims: { metadata?: { role?: string } };
}

const { authState } = vi.hoisted(() => {
  const state: { current: TestAuth | null } = { current: null };
  return { authState: state };
});

vi.mock('@hono/clerk-auth', () => ({
  clerkMiddleware: () => async (_ctx: unknown, next: () => Promise<void>) =>
    next(),
  getAuth: () => authState.current,
}));

import { eq } from 'drizzle-orm';
import { eventReports, events, notifications } from '@concert-crawl/db';
import type { NeedsYouItem, ShowReportStatus } from '@concert-crawl/types';
import { createApp } from '../../app.js';
import { testDb } from '../../test/helpers/db.js';
import {
  clearTables,
  seedEvent,
  seedEventReport,
  seedUserEvent,
  seedVenue,
} from '../../test/helpers/seed.js';
import { addDays, denverDate } from './lib/needs-you/keys.js';

const app = createApp();
const FANS = ['fan-1', 'fan-2', 'fan-3', 'fan-4'];

const as = (userId: string, role: 'admin' | 'user' = 'user') => {
  authState.current = { userId, sessionClaims: { metadata: { role } } };
};

const send = (method: string, path: string, body: unknown) =>
  app.request(path, {
    method,
    headers: {
      Authorization: 'Bearer test-token',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });

const setHold = async (on: boolean) => {
  as('admin-1', 'admin');
  const res = await send('PATCH', '/v1/admin/settings', {
    approveReportsMyself: on,
  });
  expect(res.status).toBe(200);
};

const queue = async (): Promise<NeedsYouItem[]> => {
  as('admin-1', 'admin');
  const res = await app.request('/v1/admin/needs-you?kind=show-report');
  expect(res.status).toBe(200);
  const body: { data: NeedsYouItem[] } = await res.json();
  return body.data;
};

const answer = (key: string, slug: string) =>
  send('POST', `/v1/admin/needs-you/items/${encodeURIComponent(key)}/answer`, {
    answer: slug,
  });

const seedReported = async (status: ShowReportStatus = 'cancelled') => {
  const venue = await seedVenue();
  const event = await seedEvent(venue.id, {
    date: addDays(denverDate(new Date()), 40),
  });
  await seedUserEvent('watcher', event.id, { status: 'watching' });
  const report = await seedEventReport(event.id, 'reporter', { status });
  return { event, report };
};

/** Every fan confirms; true when one of the confirms acted on the report. */
const confirmAll = async (eventId: string, reportId: string) => {
  for (const fan of FANS) {
    as(fan);
    const res = await send(
      'POST',
      `/v1/events/${eventId}/reports/${reportId}/confirm`,
      {},
    );
    expect(res.status).toBe(200);
    const body: { data: { resolved: boolean } } = await res.json();
    if (body.data.resolved) return true;
  }
  return false;
};

const statusOf = async (eventId: string) =>
  (await testDb.select().from(events).where(eq(events.id, eventId)))[0]?.status;
const reportOf = async (id: string) =>
  (await testDb.select().from(eventReports).where(eq(eventReports.id, id)))[0];
const told = () =>
  testDb
    .select()
    .from(notifications)
    .where(eq(notifications.userId, 'watcher'));

describe('show reports held for the admin', () => {
  beforeEach(async () => {
    authState.current = null;
    await clearTables();
  });

  it('acts on a confirmed report by itself while the setting is off', async () => {
    const { event, report } = await seedReported();
    expect(await confirmAll(event.id, report.id)).toBe(true);
    expect(await statusOf(event.id)).toBe('cancelled');
    expect(await queue()).toHaveLength(0);
  });

  it('holds a confirmed report, then changes the show and tells watchers on approve', async () => {
    await setHold(true);
    const { event, report } = await seedReported();
    expect(await queue()).toHaveLength(0);
    expect(await confirmAll(event.id, report.id)).toBe(false);
    expect(await statusOf(event.id)).toBe('upcoming');
    expect(await told()).toHaveLength(0);

    const [item] = await queue();
    expect(item).toMatchObject({
      key: `show-report:${report.id}`,
      reportStatus: 'cancelled',
      confirms: FANS.length,
      watchers: 1,
      venueId: null,
    });
    const res = await answer(item?.key ?? '', 'approve_report');
    expect(res.status).toBe(200);
    expect(await statusOf(event.id)).toBe('cancelled');
    expect((await reportOf(report.id))?.resolution).toBe('promoted');
    expect(await told()).toHaveLength(1);
    expect(await queue()).toHaveLength(0);
  });

  it('turns a report down without touching the show, and takes that back', async () => {
    await setHold(true);
    const { event, report } = await seedReported('sold-out');
    await confirmAll(event.id, report.id);
    const [item] = await queue();
    const res = await answer(item?.key ?? '', 'turn_down_report');
    expect(res.status).toBe(200);
    const body: { data: { auditId: string; undoable: boolean } } =
      await res.json();
    expect(body.data.undoable).toBe(true);
    expect((await reportOf(report.id))?.resolution).toBe('rejected');
    expect(await statusOf(event.id)).toBe('upcoming');
    expect(await told()).toHaveLength(0);
    expect(await queue()).toHaveLength(0);

    const undone = await app.request(
      `/v1/admin/needs-you/answers/${body.data.auditId}/undo`,
      { method: 'POST' },
    );
    expect(undone.status).toBe(200);
    expect(await queue()).toHaveLength(1);
  });

  it('clears the sold-out a tickets available report answers', async () => {
    await setHold(true);
    const { event, report } = await seedReported('available');
    const soldOut = await seedEventReport(event.id, 'someone', {
      status: 'sold-out',
      createdAt: new Date(Date.now() - 86_400_000),
      resolvedAt: new Date(Date.now() - 80_000_000),
      resolution: 'promoted',
    });
    await confirmAll(event.id, report.id);
    const [item] = await queue();
    expect((await answer(item?.key ?? '', 'approve_report')).status).toBe(200);
    expect((await reportOf(report.id))?.resolution).toBe('promoted');
    expect((await reportOf(soldOut.id))?.resolution).not.toBe('promoted');
    expect(await queue()).toHaveLength(0);
  });
});
