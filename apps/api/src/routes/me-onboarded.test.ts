import { Hono } from 'hono';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  userId: 'user_1' as string | null,
  publicMetadata: {} as Record<string, unknown>,
  sessionClaims: undefined as unknown,
  getUserFails: false,
  getUserCalls: 0,
  updateUserMetadata: vi.fn(),
  rateLimit: { allowed: true, retryAfterMs: 0 },
  rateLimitCalls: [] as unknown[][],
}));

vi.mock('../lib/rate-limit.js', () => ({
  checkRateLimit: (...args: unknown[]) => {
    state.rateLimitCalls.push(args);
    return Promise.resolve(state.rateLimit);
  },
}));

vi.mock('@hono/clerk-auth', () => ({
  clerkMiddleware: () => async (_ctx: unknown, next: () => Promise<void>) =>
    next(),
  getAuth: () =>
    state.userId
      ? { userId: state.userId, sessionClaims: state.sessionClaims }
      : null,
}));

vi.mock('@clerk/backend', () => ({
  createClerkClient: () => ({
    users: {
      getUser: () => {
        state.getUserCalls += 1;
        return state.getUserFails
          ? Promise.reject(new Error('clerk down'))
          : Promise.resolve({ publicMetadata: state.publicMetadata });
      },
      updateUserMetadata: state.updateUserMetadata,
    },
  }),
}));

import { meOnboardedRouter } from './me-onboarded.js';

const app = new Hono().route('/v1/me', meOnboardedRouter);

const post = (body: unknown = {}) =>
  app.request('/v1/me/onboarded', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

beforeEach(() => {
  vi.stubEnv('CLERK_SECRET_KEY', 'sk_test_x');
  state.userId = 'user_1';
  state.publicMetadata = { role: 'user', plan: 'premium_gifted' };
  state.sessionClaims = undefined;
  state.getUserFails = false;
  state.getUserCalls = 0;
  state.rateLimit = { allowed: true, retryAfterMs: 0 };
  state.rateLimitCalls = [];
  state.updateUserMetadata.mockReset().mockResolvedValue({});
});

describe('POST /v1/me/onboarded', () => {
  it('stamps onboardedAt, merging so role and plan are kept', async () => {
    const res = await post();
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data.onboardedAt).toMatch(/^\d{4}-\d\d-\d\dT/);
    // Only the new key is sent: updateUserMetadata merges it into the rest.
    expect(state.updateUserMetadata).toHaveBeenCalledWith('user_1', {
      publicMetadata: { onboardedAt: json.data.onboardedAt },
    });
  });

  // Lane 9d finding 6: a token that already carries the stamp costs no Clerk
  // call at all, and no rate-limit slot.
  it('answers from a stamped token with no Clerk call', async () => {
    state.sessionClaims = {
      metadata: { onboardedAt: '2026-11-01T00:00:00.000Z' },
    };
    const res = await post();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      success: true,
      data: { onboardedAt: '2026-11-01T00:00:00.000Z' },
    });
    expect(state.getUserCalls).toBe(0);
    expect(state.updateUserMetadata).not.toHaveBeenCalled();
    expect(state.rateLimitCalls).toHaveLength(0);
  });

  it('reads Clerk when the token carries a malformed stamp', async () => {
    state.sessionClaims = { metadata: { onboardedAt: 'yesterday' } };
    const res = await post();
    expect(res.status).toBe(200);
    expect(state.getUserCalls).toBe(1);
    expect(state.updateUserMetadata).toHaveBeenCalledTimes(1);
  });

  it('keeps the first stamp on a repeat call', async () => {
    state.publicMetadata.onboardedAt = '2026-11-27T10:00:00.000Z';
    const res = await post();
    expect(res.status).toBe(200);
    expect((await res.json()).data.onboardedAt).toBe(
      '2026-11-27T10:00:00.000Z',
    );
    expect(state.updateUserMetadata).not.toHaveBeenCalled();
  });

  it('replaces a malformed stored value', async () => {
    state.publicMetadata.onboardedAt = 'yesterday';
    const res = await post();
    expect(res.status).toBe(200);
    expect(state.updateUserMetadata).toHaveBeenCalledTimes(1);
  });

  it('is 401 signed out', async () => {
    state.userId = null;
    expect((await post()).status).toBe(401);
    expect(state.updateUserMetadata).not.toHaveBeenCalled();
  });

  it('rejects a body with fields: the server sets the time', async () => {
    const res = await post({ onboardedAt: '2020-01-01T00:00:00.000Z' });
    expect(res.status).toBe(400);
    expect(state.updateUserMetadata).not.toHaveBeenCalled();
  });

  it('limits per user, ten in ten minutes, and lets a store error through', async () => {
    await post();
    expect(state.rateLimitCalls).toEqual([
      [
        'me-onboarded:user_1',
        10,
        600_000,
        { onStoreError: 'allow', userId: 'user_1' },
      ],
    ]);
  });

  it('is 429 with Retry-After past the limit, before any Clerk call', async () => {
    state.rateLimit = { allowed: false, retryAfterMs: 90_000 };
    const res = await post();
    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toBe('90');
    expect(state.updateUserMetadata).not.toHaveBeenCalled();
  });

  it('is 502 when Clerk fails', async () => {
    state.getUserFails = true;
    expect((await post()).status).toBe(502);
  });

  it('is 503 with no Clerk key', async () => {
    vi.stubEnv('CLERK_SECRET_KEY', '');
    expect((await post()).status).toBe(503);
  });
});
