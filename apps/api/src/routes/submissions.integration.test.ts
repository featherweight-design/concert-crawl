import { describe, it, expect, beforeEach, vi } from 'vitest';

const { authState } = vi.hoisted(() => ({
  authState: {
    current: null as {
      userId: string;
      sessionClaims: { metadata?: { role?: string } };
    } | null,
  },
}));

vi.mock('@hono/clerk-auth', () => ({
  clerkMiddleware: () => async (_ctx: unknown, next: () => Promise<void>) =>
    next(),
  getAuth: () => authState.current,
}));

import { eq } from 'drizzle-orm';
import { priceSubmissions, submissionConfirms } from '@concert-crawl/db';
import { createApp } from '../app.js';
import { testDb } from '../test/helpers/db.js';
import {
  clearTables,
  seedEvent,
  seedVenue,
  seedPriceSubmission,
  seedSubmissionConfirm,
} from '../test/helpers/seed.js';
import { waitForLockWaiter } from '../test/helpers/locks.js';
import { allowSeveralPendingCountersPerPrice } from '../test/helpers/pending-counter-index.js';

const app = createApp();

function setAuth(userId = 'user_abc123'): void {
  authState.current = {
    userId,
    sessionClaims: { metadata: { role: 'user' } },
  };
}

function clearAuth(): void {
  authState.current = null;
}

describe('GET /v1/submissions/:id', () => {
  beforeEach(async () => {
    clearAuth();
    await clearTables();
  });

  it('returns 401 without auth', async () => {
    const venue = await seedVenue();
    const event = await seedEvent(venue.id);
    const submission = await seedPriceSubmission(event.id, 'user_1');
    const res = await app.request(`/v1/submissions/${submission.id}`);
    expect(res.status).toBe(401);
  });

  it('returns submission by id', async () => {
    setAuth();
    const venue = await seedVenue();
    const event = await seedEvent(venue.id);
    const submission = await seedPriceSubmission(event.id, 'user_1');

    const res = await app.request(`/v1/submissions/${submission.id}`, {
      headers: { Authorization: 'Bearer test-token' },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      success: boolean;
      data: { id: string; status: string };
    };
    expect(body.success).toBe(true);
    expect(body.data.id).toBe(submission.id);
  });

  it('returns 404 for unknown id', async () => {
    setAuth();
    const res = await app.request(
      '/v1/submissions/00000000-0000-0000-0000-000000000000',
      { headers: { Authorization: 'Bearer test-token' } },
    );
    expect(res.status).toBe(404);
  });
});

describe('POST /v1/submissions/:id/confirm', () => {
  let eventId: string;
  let submissionId: string;

  beforeEach(async () => {
    clearAuth();
    await clearTables();
    const venue = await seedVenue();
    const event = await seedEvent(venue.id);
    eventId = event.id;
    const submission = await seedPriceSubmission(eventId, 'user_owner');
    submissionId = submission.id;
  });

  it('returns 401 without auth', async () => {
    const res = await app.request(`/v1/submissions/${submissionId}/confirm`, {
      method: 'POST',
    });
    expect(res.status).toBe(401);
  });

  it('returns 403 when confirming own submission', async () => {
    setAuth('user_owner');
    const res = await app.request(`/v1/submissions/${submissionId}/confirm`, {
      method: 'POST',
      headers: { Authorization: 'Bearer test-token' },
    });
    expect(res.status).toBe(403);
  });

  it('increments corroboration count and promotes after one non-submitter confirm', async () => {
    // 1/2 confirmation model: seed inserts with corroborationCount=1
    // (submitter = observation #1). One non-submitter confirm brings the
    // total to 2, which meets confirmsRequired=2 and promotes immediately.
    setAuth('user_confirmer');
    const res = await app.request(`/v1/submissions/${submissionId}/confirm`, {
      method: 'POST',
      headers: { Authorization: 'Bearer test-token' },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      success: boolean;
      data: { confirms: number; status: string };
    };
    expect(body.success).toBe(true);
    expect(body.data.confirms).toBe(2);
    expect(body.data.status).toBe('corroborated');
  });

  it('keeps incrementing corroboration count after promotion (subsequent confirms)', async () => {
    // First confirm by user_2 — promotes
    setAuth('user_2');
    await app.request(`/v1/submissions/${submissionId}/confirm`, {
      method: 'POST',
      headers: { Authorization: 'Bearer test-token' },
    });

    // Second confirm by user_3 — still increments count; status stays
    // corroborated (the CASE WHEN preserves it via ELSE branch).
    setAuth('user_3');
    const res = await app.request(`/v1/submissions/${submissionId}/confirm`, {
      method: 'POST',
      headers: { Authorization: 'Bearer test-token' },
    });
    const body = (await res.json()) as {
      success: boolean;
      data: { confirms: number; status: string };
    };
    expect(body.data.confirms).toBe(3);
    expect(body.data.status).toBe('corroborated');
  });

  it('is idempotent for same user', async () => {
    setAuth('user_confirmer');
    await app.request(`/v1/submissions/${submissionId}/confirm`, {
      method: 'POST',
      headers: { Authorization: 'Bearer test-token' },
    });
    const res = await app.request(`/v1/submissions/${submissionId}/confirm`, {
      method: 'POST',
      headers: { Authorization: 'Bearer test-token' },
    });
    const body = (await res.json()) as {
      success: boolean;
      data: { confirms: number };
    };
    expect(res.status).toBe(200);
    // Idempotent: the first confirm already bumped corroborationCount from 1
    // to 2 (and promoted the row). The duplicate confirm hits onConflictDoNothing,
    // skips the update, and reads back the existing count — still 2.
    expect(body.data.confirms).toBe(2);
  });
});

describe('POST /v1/submissions/:id/dispute', () => {
  allowSeveralPendingCountersPerPrice();

  let eventId: string;
  let submissionId: string;

  beforeEach(async () => {
    clearAuth();
    await clearTables();
    const venue = await seedVenue();
    const event = await seedEvent(venue.id);
    eventId = event.id;
    // Only a live price takes an update (B+ B9a).
    const submission = await seedPriceSubmission(eventId, 'user_owner', {
      status: 'corroborated',
    });
    submissionId = submission.id;
  });

  it.each<'pending' | 'stale' | 'archived'>(['pending', 'stale', 'archived'])(
    'refuses an update on a %s price, leaving it as it was',
    async (status) => {
      const target = await seedPriceSubmission(eventId, 'user_owner', {
        status,
      });
      setAuth('user_disputer');
      const res = await app.request(`/v1/submissions/${target.id}/dispute`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer test-token',
        },
        body: JSON.stringify({ floor: 50 }),
      });
      expect(res.status).toBe(400);
      const [after] = await testDb
        .select({ status: priceSubmissions.status })
        .from(priceSubmissions)
        .where(eq(priceSubmissions.id, target.id));
      expect(after?.status).toBe(status);
      const counters = await testDb
        .select({ id: priceSubmissions.id })
        .from(priceSubmissions)
        .where(eq(priceSubmissions.disputedSubmissionId, target.id));
      expect(counters).toHaveLength(0);
    },
  );

  it('returns 403 when disputing own submission', async () => {
    setAuth('user_owner');
    const res = await app.request(`/v1/submissions/${submissionId}/dispute`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer test-token',
      },
      body: JSON.stringify({
        floor: 50,
        vendor: 'AXS',
      }),
    });
    expect(res.status).toBe(403);
  });

  it('returns 400 when floor is missing', async () => {
    setAuth('user_disputer');
    const res = await app.request(`/v1/submissions/${submissionId}/dispute`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer test-token',
      },
      body: JSON.stringify({ vendor: 'AXS' }),
    });
    expect(res.status).toBe(400);
  });

  it('creates dispute row and marks parent disputed', async () => {
    setAuth('user_disputer');
    const res = await app.request(`/v1/submissions/${submissionId}/dispute`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer test-token',
      },
      body: JSON.stringify({ floor: 50, vendor: 'AXS' }),
    });
    expect(res.status).toBe(201);
    const body = (await res.json()) as {
      success: boolean;
      data: {
        disputedSubmissionId: string;
        status: string;
        priceMin: string;
      };
    };
    expect(body.success).toBe(true);
    expect(body.data.disputedSubmissionId).toBe(submissionId);
    expect(body.data.status).toBe('pending');
    expect(parseFloat(body.data.priceMin)).toBe(50);

    // Verify parent is marked disputed
    setAuth('user_owner');
    const parentRes = await app.request(`/v1/submissions/${submissionId}`, {
      headers: { Authorization: 'Bearer test-token' },
    });
    const parentBody = (await parentRes.json()) as {
      data: { status: string };
    };
    expect(parentBody.data.status).toBe('disputed');
  });

  it('inherits vendor from parent when dispute body omits it (price-only contest scope)', async () => {
    const corroborated = await seedPriceSubmission(eventId, 'user_owner', {
      tier: 'GA',
      vendor: 'AXS',
      sourceCategory: 'standard',
      priceMin: '40',
      status: 'corroborated',
    });

    setAuth('user_disputer');
    const res = await app.request(
      `/v1/submissions/${corroborated.id}/dispute`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer test-token',
        },
        body: JSON.stringify({ floor: 35 }),
      },
    );
    expect(res.status).toBe(201);
    const body = (await res.json()) as {
      success: boolean;
      data: {
        vendor: string;
        tier: string;
        sourceCategory: string | null;
      };
    };
    expect(body.success).toBe(true);
    expect(body.data.vendor).toBe('AXS');
    expect(body.data.tier).toBe('GA');
    expect(body.data.sourceCategory).toBe('standard');
  });

  it('ignores vendor in dispute body — always inherits from parent (slot identity is fixed)', async () => {
    // Even if a client tries to override vendor (e.g. legacy UI still sends
    // it, or a malicious request hoping to flip the source bucket), the
    // server unconditionally inherits from the parent. Otherwise the dispute
    // mutates the (tier, source_category) slot the corroborated price lives
    // in — exactly what the price-only contest scope is meant to prevent.
    const corroborated = await seedPriceSubmission(eventId, 'user_owner', {
      tier: 'GA',
      vendor: 'AXS',
      sourceCategory: 'standard',
      priceMin: '40',
      status: 'corroborated',
    });

    setAuth('user_disputer');
    const res = await app.request(
      `/v1/submissions/${corroborated.id}/dispute`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer test-token',
        },
        // Try to flip the vendor — server must ignore.
        body: JSON.stringify({ floor: 35, vendor: 'Ticketmaster' }),
      },
    );
    expect(res.status).toBe(201);
    const body = (await res.json()) as {
      success: boolean;
      data: { vendor: string };
    };
    expect(body.success).toBe(true);
    expect(body.data.vendor).toBe('AXS');
  });

  it('accepts a 2nd pending counter from a different fan against the same parent', async () => {
    // B+ B9 (2026-11-11): several fans may each have an update pending on
    // one price. Both counters land pending and the parent stays disputed.
    const parent = await seedPriceSubmission(eventId, 'user_owner', {
      tier: 'GA',
      vendor: 'AXS',
      sourceCategory: 'standard',
      priceMin: '40',
      status: 'corroborated',
    });

    setAuth('user_challenger_1');
    const firstRes = await app.request(`/v1/submissions/${parent.id}/dispute`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer test-token',
      },
      body: JSON.stringify({ floor: 50 }),
    });
    expect(firstRes.status).toBe(201);

    setAuth('user_challenger_2');
    const secondRes = await app.request(
      `/v1/submissions/${parent.id}/dispute`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer test-token',
        },
        body: JSON.stringify({ floor: 55 }),
      },
    );
    expect(secondRes.status).toBe(201);

    const counters = await testDb
      .select({ status: priceSubmissions.status })
      .from(priceSubmissions)
      .where(eq(priceSubmissions.disputedSubmissionId, parent.id));
    expect(counters.map((row) => row.status)).toEqual(['pending', 'pending']);
    const [parentAfter] = await testDb
      .select({ status: priceSubmissions.status })
      .from(priceSubmissions)
      .where(eq(priceSubmissions.id, parent.id));
    expect(parentAfter?.status).toBe('disputed');
  });

  it('rejects a 2nd pending counter from the SAME fan against the same parent with 409', async () => {
    // One pending counter per (parent, submitter): nobody stacks their own.
    const parent = await seedPriceSubmission(eventId, 'user_owner', {
      tier: 'GA',
      vendor: 'AXS',
      sourceCategory: 'standard',
      priceMin: '40',
      status: 'corroborated',
    });

    setAuth('user_challenger_1');
    const fileUpdate = (floor: number) =>
      app.request(`/v1/submissions/${parent.id}/dispute`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer test-token',
        },
        body: JSON.stringify({ floor }),
      });
    expect((await fileUpdate(50)).status).toBe(201);
    const secondRes = await fileUpdate(55);
    expect(secondRes.status).toBe(409);
    const body = (await secondRes.json()) as {
      success: boolean;
      error: string;
    };
    expect(body.success).toBe(false);
    expect(body.error).toMatch(/already have an update pending/i);
  });
});

describe('PATCH /v1/submissions/:id', () => {
  let eventId: string;
  let submissionId: string;

  beforeEach(async () => {
    clearAuth();
    await clearTables();
    const venue = await seedVenue();
    const event = await seedEvent(venue.id);
    eventId = event.id;
    const submission = await seedPriceSubmission(eventId, 'user_owner');
    submissionId = submission.id;
  });

  it('updates own pending submission', async () => {
    setAuth('user_owner');
    const res = await app.request(`/v1/submissions/${submissionId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer test-token',
      },
      body: JSON.stringify({ floor: 75 }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      success: boolean;
      data: { priceMin: string };
    };
    expect(body.success).toBe(true);
    expect(parseFloat(body.data.priceMin)).toBe(75);
  });

  it('returns 403 for wrong owner', async () => {
    setAuth('user_other');
    const res = await app.request(`/v1/submissions/${submissionId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer test-token',
      },
      body: JSON.stringify({ floor: 75 }),
    });
    expect(res.status).toBe(403);
  });

  it('returns 400 for non-pending submission', async () => {
    const corroboratedSub = await seedPriceSubmission(eventId, 'user_owner', {
      status: 'corroborated',
    });
    setAuth('user_owner');
    const res = await app.request(`/v1/submissions/${corroboratedSub.id}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer test-token',
      },
      body: JSON.stringify({ floor: 75 }),
    });
    expect(res.status).toBe(400);
  });
});

describe('PATCH /v1/submissions/:id: edit rules', () => {
  let venueId: string;
  let eventId: string;

  beforeEach(async () => {
    clearAuth();
    await clearTables();
    venueId = (await seedVenue()).id;
    eventId = (await seedEvent(venueId)).id;
    setAuth('user_owner');
  });

  const edit = (id: string, body: Record<string, unknown>) =>
    app.request(`/v1/submissions/${id}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer test-token',
      },
      body: JSON.stringify(body),
    });

  const rowOf = async (id: string) => {
    const [row] = await testDb
      .select()
      .from(priceSubmissions)
      .where(eq(priceSubmissions.id, id));
    if (!row) throw new Error(`rowOf: ${id} not found`);
    return row;
  };

  const confirmsOf = (id: string) =>
    testDb
      .select()
      .from(submissionConfirms)
      .where(eq(submissionConfirms.submissionId, id));

  it('clears the top of a range on null, and keeps it when left out', async () => {
    const { id } = await seedPriceSubmission(eventId, 'user_owner', {
      priceMin: '40',
      priceMax: '60',
    });
    expect((await edit(id, { floor: 45 })).status).toBe(200);
    expect((await rowOf(id)).priceMax).toBe('60.00');
    expect((await edit(id, { floor: 45, ceiling: null })).status).toBe(200);
    expect((await rowOf(id)).priceMax).toBeNull();
  });

  it('refuses a new floor above the stored top', async () => {
    const { id } = await seedPriceSubmission(eventId, 'user_owner', {
      priceMin: '40',
      priceMax: '60',
    });
    expect((await edit(id, { floor: 80 })).status).toBe(400);
    expect(await rowOf(id)).toMatchObject({
      priceMin: '40.00',
      priceMax: '60.00',
    });
  });

  it('drops the confirms, and the hold for an admin, when the price changes', async () => {
    const { id } = await seedPriceSubmission(eventId, 'user_owner', {
      priceMin: '40',
      corroborationCount: 2,
      heldForAdminAt: new Date(),
    });
    await seedSubmissionConfirm(id, 'user_fan');
    expect((await edit(id, { floor: 45 })).status).toBe(200);
    expect(await rowOf(id)).toMatchObject({
      corroborationCount: 1,
      heldForAdminAt: null,
    });
    expect(await confirmsOf(id)).toHaveLength(0);
  });

  it('keeps the confirms when the price is sent unchanged', async () => {
    const { id } = await seedPriceSubmission(eventId, 'user_owner', {
      priceMin: '40',
      corroborationCount: 2,
    });
    await seedSubmissionConfirm(id, 'user_fan');
    const res = await edit(id, {
      floor: 40,
      ceiling: null,
      howFound: 'saw_listing',
    });
    expect(res.status).toBe(200);
    expect((await rowOf(id)).corroborationCount).toBe(2);
    expect(await confirmsOf(id)).toHaveLength(1);
  });

  it('refuses a move into a tier the fan already has a price waiting on', async () => {
    const { id } = await seedPriceSubmission(eventId, 'user_owner');
    await seedPriceSubmission(eventId, 'user_owner', { tier: 'VIP' });
    expect((await edit(id, { tier: 'VIP' })).status).toBe(409);
    expect((await rowOf(id)).tier).toBe('GA');
    // Another fan's waiting price in the tier is no obstacle.
    await seedPriceSubmission(eventId, 'user_other', { tier: 'Pit' });
    expect((await edit(id, { tier: 'Pit' })).status).toBe(200);
  });

  it('keeps an update on the tier and vendor of the price it checks', async () => {
    const parent = await seedPriceSubmission(eventId, 'user_parent', {
      vendor: 'AXS',
      status: 'disputed',
    });
    const { id } = await seedPriceSubmission(eventId, 'user_owner', {
      vendor: 'AXS',
      disputedSubmissionId: parent.id,
    });
    expect((await edit(id, { tier: 'VIP' })).status).toBe(409);
    expect((await edit(id, { vendor: 'Ticketmaster' })).status).toBe(409);
    expect((await edit(id, { floor: 52 })).status).toBe(200);
    expect(await rowOf(id)).toMatchObject({
      tier: 'GA',
      vendor: 'AXS',
      priceMin: '52.00',
    });
  });

  it('leaves a price alone that was published while the edit waited', async () => {
    const { id } = await seedPriceSubmission(eventId, 'user_owner');
    let pending: Promise<Response> | undefined;
    await testDb.transaction(async (tx) => {
      await tx
        .update(priceSubmissions)
        .set({ status: 'corroborated' })
        .where(eq(priceSubmissions.id, id));
      pending = Promise.resolve(edit(id, { floor: 90 }));
      expect(await waitForLockWaiter(pending)).toBe(true);
    });
    expect((await pending)?.status).toBe(400);
    expect(await rowOf(id)).toMatchObject({
      status: 'corroborated',
      priceMin: '35.00',
    });
  });

  it('refuses an edit, a check and a confirm on a hidden show', async () => {
    const hidden = await seedEvent(venueId, {
      artist: 'Hidden Act',
      hiddenFromConsumer: true,
    });
    const own = await seedPriceSubmission(hidden.id, 'user_owner');
    const live = await seedPriceSubmission(hidden.id, 'user_other', {
      tier: 'VIP',
      status: 'corroborated',
    });
    expect((await edit(own.id, { floor: 90 })).status).toBe(404);
    const post = (action: string) =>
      app.request(`/v1/submissions/${live.id}/${action}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer test-token',
        },
        body: JSON.stringify({ floor: 90 }),
      });
    expect((await post('dispute')).status).toBe(404);
    expect((await post('confirm')).status).toBe(404);
    expect((await rowOf(live.id)).status).toBe('corroborated');
  });
});

describe('DELETE /v1/submissions/:id', () => {
  let eventId: string;
  let submissionId: string;

  beforeEach(async () => {
    clearAuth();
    await clearTables();
    const venue = await seedVenue();
    const event = await seedEvent(venue.id);
    eventId = event.id;
    const submission = await seedPriceSubmission(eventId, 'user_owner');
    submissionId = submission.id;
  });

  it('deletes own submission', async () => {
    setAuth('user_owner');
    const res = await app.request(`/v1/submissions/${submissionId}`, {
      method: 'DELETE',
      headers: { Authorization: 'Bearer test-token' },
    });
    expect(res.status).toBe(204);
  });

  it('returns 403 for wrong owner', async () => {
    setAuth('user_other');
    const res = await app.request(`/v1/submissions/${submissionId}`, {
      method: 'DELETE',
      headers: { Authorization: 'Bearer test-token' },
    });
    expect(res.status).toBe(403);
  });

  it('cascades and removes confirms on delete', async () => {
    await seedSubmissionConfirm(submissionId, 'user_confirmer');
    setAuth('user_owner');
    const res = await app.request(`/v1/submissions/${submissionId}`, {
      method: 'DELETE',
      headers: { Authorization: 'Bearer test-token' },
    });
    expect(res.status).toBe(204);

    // Verify submission is gone (404)
    setAuth('user_owner');
    const checkRes = await app.request(`/v1/submissions/${submissionId}`, {
      headers: { Authorization: 'Bearer test-token' },
    });
    expect(checkRes.status).toBe(404);
  });

  // The original of a price check is referenced by its updates (and, once an
  // update won, by the price that replaced it). The foreign key refuses the
  // delete; it used to come back as a 500.
  it('refuses with 409 to withdraw an archived price that a live update replaced', async () => {
    const archived = await seedPriceSubmission(eventId, 'user_owner', {
      status: 'archived',
      archivedReason: 'Replaced by price check update',
    });
    await seedPriceSubmission(eventId, 'user_winner', {
      status: 'corroborated',
      disputedSubmissionId: archived.id,
    });
    setAuth('user_owner');
    const res = await app.request(`/v1/submissions/${archived.id}`, {
      method: 'DELETE',
      headers: { Authorization: 'Bearer test-token' },
    });
    expect(res.status).toBe(409);
    const body = (await res.json()) as { success: boolean; error: string };
    expect(body.success).toBe(false);
    expect(body.error).toMatch(/price check/);
    // Still there.
    const [still] = await testDb
      .select({ id: priceSubmissions.id })
      .from(priceSubmissions)
      .where(eq(priceSubmissions.id, archived.id));
    expect(still?.id).toBe(archived.id);
  });

  it('refuses with 409 to withdraw a live price that has an update pending against it', async () => {
    const live = await seedPriceSubmission(eventId, 'user_owner', {
      status: 'disputed',
    });
    await seedPriceSubmission(eventId, 'user_challenger', {
      status: 'pending',
      disputedSubmissionId: live.id,
    });
    setAuth('user_owner');
    const res = await app.request(`/v1/submissions/${live.id}`, {
      method: 'DELETE',
      headers: { Authorization: 'Bearer test-token' },
    });
    expect(res.status).toBe(409);
  });
});

// B+ B9: withdrawing an update and a counter winning on confirms both end or
// narrow a price check; the parent must never be left 'disputed' with nothing
// pending, which every price surface reads as an admin denial.
describe('price check lifecycle on a price with several updates', () => {
  allowSeveralPendingCountersPerPrice();

  let eventId: string;

  beforeEach(async () => {
    clearAuth();
    await clearTables();
    const venue = await seedVenue();
    const event = await seedEvent(venue.id);
    eventId = event.id;
  });

  async function seedCheck(counterUsers: string[]) {
    const parent = await seedPriceSubmission(eventId, 'user_owner', {
      tier: 'GA',
      vendor: 'AXS',
      sourceCategory: 'standard',
      priceMin: '44',
      status: 'disputed',
    });
    const counters: Array<typeof parent> = [];
    for (const [index, user] of counterUsers.entries()) {
      counters.push(
        await seedPriceSubmission(eventId, user, {
          tier: 'GA',
          vendor: 'AXS',
          sourceCategory: 'standard',
          priceMin: String(50 + index),
          status: 'pending',
          disputedSubmissionId: parent.id,
        }),
      );
    }
    return { parent, counters };
  }

  async function statusOf(id: string): Promise<string | undefined> {
    const [row] = await testDb
      .select({ status: priceSubmissions.status })
      .from(priceSubmissions)
      .where(eq(priceSubmissions.id, id));
    return row?.status;
  }

  it('withdrawing the last pending update puts the price back to corroborated', async () => {
    const { parent, counters } = await seedCheck(['user_rae']);
    setAuth('user_rae');
    const res = await app.request(`/v1/submissions/${counters[0]!.id}`, {
      method: 'DELETE',
      headers: { Authorization: 'Bearer test-token' },
    });
    expect(res.status).toBe(204);
    expect(await statusOf(parent.id)).toBe('corroborated');
  });

  it('withdrawing one of two updates leaves the price under check', async () => {
    const { parent, counters } = await seedCheck(['user_rae', 'user_sam']);
    setAuth('user_rae');
    const res = await app.request(`/v1/submissions/${counters[0]!.id}`, {
      method: 'DELETE',
      headers: { Authorization: 'Bearer test-token' },
    });
    expect(res.status).toBe(204);
    expect(await statusOf(parent.id)).toBe('disputed');
    expect(await statusOf(counters[1]!.id)).toBe('pending');
  });

  it('refuses a confirm on an archived update and does not resurrect it', async () => {
    const { counters } = await seedCheck(['user_rae']);
    await testDb
      .update(priceSubmissions)
      .set({ status: 'archived' })
      .where(eq(priceSubmissions.id, counters[0]!.id));

    setAuth('user_confirmer');
    const res = await app.request(
      `/v1/submissions/${counters[0]!.id}/confirm`,
      {
        method: 'POST',
        headers: { Authorization: 'Bearer test-token' },
      },
    );
    expect(res.status).toBe(409);
    expect(await statusOf(counters[0]!.id)).toBe('archived');
    const confirmRows = await testDb
      .select({ id: submissionConfirms.id })
      .from(submissionConfirms)
      .where(eq(submissionConfirms.submissionId, counters[0]!.id));
    expect(confirmRows).toHaveLength(0);
  });

  it('withdrawing the last update keeps the old price out when a box-office price took the slot', async () => {
    // The parent is a box-office price under check. While the check was
    // open a second box-office price was approved in the same slot, so the
    // partial unique index refuses to reopen the parent; the withdrawal must
    // still succeed.
    const parent = await seedPriceSubmission(eventId, 'user_owner', {
      tier: 'GA',
      vendor: 'VenueBoxOffice',
      sourceCategory: 'boxoffice',
      priceMin: '44',
      status: 'disputed',
    });
    const counter = await seedPriceSubmission(eventId, 'user_rae', {
      tier: 'GA',
      vendor: 'VenueBoxOffice',
      sourceCategory: 'boxoffice',
      priceMin: '52',
      status: 'pending',
      disputedSubmissionId: parent.id,
    });
    await seedPriceSubmission(eventId, 'user_other', {
      tier: 'GA',
      vendor: 'VenueBoxOffice',
      sourceCategory: 'boxoffice',
      priceMin: '50',
      status: 'corroborated',
    });

    setAuth('user_rae');
    const res = await app.request(`/v1/submissions/${counter.id}`, {
      method: 'DELETE',
      headers: { Authorization: 'Bearer test-token' },
    });
    expect(res.status).toBe(204);
    expect(await statusOf(counter.id)).toBeUndefined();
    expect(await statusOf(parent.id)).toBe('disputed');
  });

  it('a counter promoted on confirms wins: parent and other updates are archived', async () => {
    const { parent, counters } = await seedCheck(['user_rae', 'user_sam']);
    setAuth('user_confirmer');
    const res = await app.request(
      `/v1/submissions/${counters[1]!.id}/confirm`,
      {
        method: 'POST',
        headers: { Authorization: 'Bearer test-token' },
      },
    );
    expect(res.status).toBe(200);
    expect(await statusOf(counters[1]!.id)).toBe('corroborated');
    expect(await statusOf(parent.id)).toBe('archived');
    expect(await statusOf(counters[0]!.id)).toBe('archived');
  });
});

describe('malformed submission id', () => {
  beforeEach(async () => {
    clearAuth();
    await clearTables();
  });

  // `price_submissions.id` is a uuid column, so an unparseable id used to reach
  // Postgres as a cast error and come back a 500. Every handler on this router
  // takes the same param, so the guard is only meaningful if all five have it.
  const requests: Array<[string, string, RequestInit]> = [
    ['GET', '/v1/submissions/not-a-uuid', {}],
    ['POST confirm', '/v1/submissions/not-a-uuid/confirm', { method: 'POST' }],
    [
      'POST dispute',
      '/v1/submissions/not-a-uuid/dispute',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ floor: 40 }),
      },
    ],
    [
      'PATCH',
      '/v1/submissions/not-a-uuid',
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ floor: 40 }),
      },
    ],
    ['DELETE', '/v1/submissions/not-a-uuid', { method: 'DELETE' }],
  ];

  it.each(requests)('%s returns 400, not 500', async (_label, path, init) => {
    setAuth();
    const res = await app.request(path, {
      ...init,
      headers: {
        ...(init.headers ?? {}),
        Authorization: 'Bearer test-token',
      },
    });
    expect(res.status).toBe(400);
  });
});
