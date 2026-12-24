import { beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';

const { authState, readTicketPage } = vi.hoisted(() => ({
  authState: {
    current: null as {
      userId: string;
      sessionClaims: { metadata?: { role?: string } };
    } | null,
  },
  readTicketPage: vi.fn(),
}));
vi.mock('@hono/clerk-auth', () => ({
  clerkMiddleware: () => async (_c: unknown, next: () => Promise<void>) =>
    next(),
  getAuth: () => authState.current,
}));
// The network part has its own tests (lib/ticket-page/read.test.ts).
vi.mock(import('../../lib/ticket-page/read.js'), async (original) => ({
  ...(await original()),
  readTicketPage,
}));

import { auditLog, ticketPageChecks, venues } from '@concert-crawl/db';
import type { TicketPageCheck } from '@concert-crawl/types';
import { createApp } from '../../app.js';
import { drainBackgroundTasks } from '../../lib/background-tasks.js';
import { STALE_CHECK_MS } from '../../lib/ticket-page/check.js';
import { testDb } from '../../test/helpers/db.js';
import {
  clearTables,
  seedEvent,
  seedPriceSubmission,
  seedVenue,
} from '../../test/helpers/seed.js';

const app = createApp();
const HEADERS = { Authorization: 'Bearer admin-token' };
const LINK = 'https://www.tickets.example/show-1';
const DAY_MS = 24 * 60 * 60 * 1000;

const call = async (
  eventId: string,
  method: 'GET' | 'POST',
): Promise<{ status: number; check: TicketPageCheck | null | undefined }> => {
  const res = await app.request(`/v1/admin/ticket-checks/${eventId}`, {
    method,
    headers: HEADERS,
  });
  const body = (await res.json()) as {
    data?: { check: TicketPageCheck | null };
  };
  return { status: res.status, check: body.data?.check };
};

const audits = () =>
  testDb
    .select()
    .from(auditLog)
    .where(eq(auditLog.action, 'price.ticket_page.check'));

let venueId = '';
const show = (ticketUrl: string | null, title = 'Show') =>
  seedEvent(venueId, { date: '2027-06-02', title, artist: title, ticketUrl });

beforeEach(async () => {
  await clearTables();
  readTicketPage.mockReset();
  readTicketPage.mockResolvedValue({
    state: 'price',
    min: 45.5,
    max: null,
    label: 'GA',
    fees: 'extra',
  });
  authState.current = {
    userId: 'admin_ticket_check',
    sessionClaims: { metadata: { role: 'admin' } },
  };
  const venue = await seedVenue({
    name: 'Check Venue',
    slug: 'check-venue',
    websiteUrl: 'https://venue.example',
  });
  venueId = venue.id;
});

describe('/v1/admin/ticket-checks/:eventId', () => {
  it('requires admin auth', async () => {
    const event = await show(LINK);
    authState.current = null;
    expect([401, 403]).toContain((await call(event.id, 'POST')).status);
    expect(readTicketPage).not.toHaveBeenCalled();
  });

  it('answers at once, reads the page after, and logs who asked', async () => {
    const event = await show(LINK);
    expect((await call(event.id, 'GET')).check?.state).toBe('not_checked');

    const started = await call(event.id, 'POST');
    expect(started.status).toBe(202);
    expect(started.check?.state).toBe('checking');
    await drainBackgroundTasks();
    expect(readTicketPage).toHaveBeenCalledWith(
      LINK,
      '2027-06-02',
      expect.any(Function),
    );
    expect((await call(event.id, 'GET')).check).toMatchObject({
      state: 'price',
      priceMin: '45.50',
      priceMax: null,
      priceLabel: 'GA',
      fees: 'extra',
      checkedAt: expect.any(String),
    });
    const [entry] = await audits();
    expect(entry).toMatchObject({
      actorId: 'admin_ticket_check',
      targetId: event.id,
    });
  });

  it('comes with the price check on Prices and in Needs you', async () => {
    const event = await show(LINK);
    const parent = await seedPriceSubmission(event.id, 'fan-a', {
      tier: 'GA',
      vendor: 'AXS',
      sourceCategory: 'standard',
      priceMin: '50.00',
      status: 'disputed',
    });
    await seedPriceSubmission(event.id, 'fan-b', {
      tier: 'GA',
      vendor: 'AXS',
      sourceCategory: 'standard',
      priceMin: '45.00',
      status: 'pending',
      disputedSubmissionId: parent.id,
    });
    await call(event.id, 'POST');
    await drainBackgroundTasks();
    const listed = (await (
      await app.request('/v1/admin/contests/prices', { headers: HEADERS })
    ).json()) as { data: { items: { ticketCheck: unknown }[] } };
    expect(listed.data.items[0]?.ticketCheck).toMatchObject({ state: 'price' });
    const queue = (await (
      await app.request('/v1/admin/needs-you', { headers: HEADERS })
    ).json()) as { data: { kind: string }[] };
    expect(
      queue.data.find((item) => item.kind === 'price-check'),
    ).toMatchObject({ eventId: event.id, ticketCheck: { state: 'price' } });
  });

  it('starts one check when two admins press together', async () => {
    const event = await show(LINK);
    let finish: (value: unknown) => void = () => {};
    readTicketPage.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const both = await Promise.all([
      call(event.id, 'POST'),
      call(event.id, 'POST'),
    ]);
    const later = await call(event.id, 'POST');
    expect(both.map((each) => each.status).sort()).toEqual([200, 202]);
    expect(later).toMatchObject({ status: 200, check: { state: 'checking' } });
    finish({ state: 'no_price' });
    await drainBackgroundTasks();
    expect(readTicketPage).toHaveBeenCalledTimes(1);
    expect(await audits()).toHaveLength(1);
    expect((await call(event.id, 'GET')).check?.state).toBe('no_price');
  });

  it('holds a refusal for every show on that seller until the next day', async () => {
    readTicketPage.mockResolvedValue({
      state: 'refused',
      httpStatus: 403,
      url: LINK,
    });
    const first = await show(LINK);
    const second = await show('https://tickets.example/show-2', 'Second');
    await call(first.id, 'POST');
    await drainBackgroundTasks();
    expect(await call(first.id, 'POST')).toMatchObject({
      status: 200,
      check: { state: 'refused', httpStatus: 403 },
    });
    expect(await call(second.id, 'POST')).toMatchObject({
      status: 200,
      check: { state: 'refused', httpStatus: 403 },
    });
    expect(readTicketPage).toHaveBeenCalledTimes(1);

    const yesterday = new Date(Date.now() - DAY_MS);
    await testDb
      .update(ticketPageChecks)
      .set({ startedAt: yesterday, finishedAt: yesterday });
    expect((await call(first.id, 'GET')).check?.state).toBe('not_checked');
    expect((await call(first.id, 'POST')).status).toBe(202);
  });

  it('holds the site a redirect led to, for checks already running too', async () => {
    readTicketPage.mockResolvedValue({
      state: 'refused',
      httpStatus: 429,
      url: 'https://seller.example/x',
    });
    const first = await show('https://go.example/1');
    const second = await show('https://go.example/2', 'Second');
    await call(first.id, 'POST');
    await drainBackgroundTasks();
    // The short link's own host didn't refuse, so the second check starts...
    expect((await call(second.id, 'POST')).status).toBe(202);
    await drainBackgroundTasks();
    // ...and is stopped before it asks the seller that did.
    const mayAsk: unknown = readTicketPage.mock.calls[1]?.[2];
    if (typeof mayAsk !== 'function') throw new Error('no mayAsk');
    await expect(mayAsk('https://go.example/2')).resolves.toBeUndefined();
    await expect(mayAsk('https://www.seller.example/y')).rejects.toMatchObject({
      outcome: { state: 'refused', httpStatus: 429 },
    });
  });

  it('reads a check that never finished as failed, and can start again', async () => {
    const event = await show(LINK);
    await call(event.id, 'POST');
    await drainBackgroundTasks();
    await testDb.update(ticketPageChecks).set({
      state: 'checking',
      finishedAt: null,
      startedAt: new Date(Date.now() - STALE_CHECK_MS - 1000),
    });
    expect((await call(event.id, 'GET')).check?.state).toBe('failed');
    expect((await call(event.id, 'POST')).status).toBe(202);
  });

  it('forgets a check of a link the show no longer has', async () => {
    const event = await show(LINK);
    await call(event.id, 'POST');
    await drainBackgroundTasks();
    await testDb
      .update(ticketPageChecks)
      .set({ ticketUrl: 'https://old.example/show' });
    expect((await call(event.id, 'GET')).check?.state).toBe('not_checked');
  });

  it('won’t check a venue’s own site while its crawl is paused or blocked', async () => {
    const own = await show('https://www.venue.example/show');
    const under = await show('https://tickets.venue.example/show', 'Under');
    const seller = await show(LINK, 'Seller');
    for (const stop of [
      { crawlPausedAt: new Date(), blockedAt: null },
      { crawlPausedAt: null, blockedAt: new Date() },
    ]) {
      await testDb.update(venues).set(stop).where(eq(venues.id, venueId));
      expect((await call(own.id, 'GET')).check).toBeNull();
      expect((await call(own.id, 'POST')).status).toBe(409);
      expect((await call(under.id, 'POST')).status).toBe(409);
      expect((await call(seller.id, 'GET')).check?.state).toBe('not_checked');
    }
    expect(readTicketPage).not.toHaveBeenCalled();
    // Nor by way of a seller's link that redirects there.
    await call(seller.id, 'POST');
    const mayAsk: unknown = readTicketPage.mock.calls[0]?.[2];
    if (typeof mayAsk !== 'function') throw new Error('no mayAsk');
    await expect(mayAsk('https://venue.example/show')).rejects.toMatchObject({
      outcome: { state: 'failed' },
    });
  });

  it('has nothing to check without a web link, and 404s an unknown show', async () => {
    const event = await show(null);
    expect((await call(event.id, 'GET')).check).toBeNull();
    expect((await call(event.id, 'POST')).status).toBe(409);
    const unknown = '00000000-0000-4000-8000-000000000000';
    expect((await call(unknown, 'GET')).status).toBe(404);
    expect((await call(unknown, 'POST')).status).toBe(404);
    expect((await call('nope', 'GET')).status).toBe(422);
  });
});
