import { Hono } from 'hono';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// Counts the JWT verifications Clerk's middleware would make.
const verify = vi.hoisted(() => ({
  calls: 0,
  userId: null as string | null,
}));

vi.mock('@hono/clerk-auth', () => ({
  clerkMiddleware:
    () =>
    async (
      ctx: { set: (key: string, value: unknown) => void },
      next: () => Promise<void>,
    ) => {
      verify.calls += 1;
      // Signed out is still an object, exactly as the real middleware sets it
      // (@hono/clerk-auth 2.x: `c.set("clerkAuth", requestState.toAuth())`).
      ctx.set('clerkAuth', { userId: verify.userId });
      await next();
    },
  getAuth: (ctx: { get: (key: string) => unknown }) => ctx.get('clerkAuth'),
}));

import { clerkAuth, getAuthOptional } from './auth.js';

beforeEach(() => {
  verify.calls = 0;
  verify.userId = null;
});

// Lane 9d finding 5: four routers share /v1/me and two share /v1/users, each
// with its own auth, so a request that walked through them verified its token
// once per router.
describe('clerkAuth', () => {
  it('verifies once when several routers on one mount each declare it', async () => {
    const first = new Hono();
    first.use('*', clerkAuth);
    first.get('/push', (ctx) => ctx.text('push'));
    const second = new Hono();
    second.use('*', clerkAuth);
    second.get('/invite', (ctx) => ctx.text('invite'));
    const third = new Hono();
    third.use('*', clerkAuth);
    third.post('/onboarded', (ctx) => ctx.text('onboarded'));
    const app = new Hono()
      .route('/v1/me', first)
      .route('/v1/me', second)
      .route('/v1/me', third);

    const res = await app.request('/v1/me/onboarded', { method: 'POST' });

    expect(await res.text()).toBe('onboarded');
    expect(verify.calls).toBe(1);
  });

  it('carries a signed-in first verify to the later routers', async () => {
    verify.userId = 'user_1';
    const first = new Hono();
    first.use('*', clerkAuth);
    first.get('/push', (ctx) => ctx.text('push'));
    const second = new Hono();
    second.use('*', clerkAuth);
    second.get('/invite', (ctx) =>
      ctx.text(getAuthOptional(ctx)?.userId ?? 'signed out'),
    );
    const app = new Hono().route('/v1/me', first).route('/v1/me', second);

    const res = await app.request('/v1/me/invite');

    expect(await res.text()).toBe('user_1');
    expect(verify.calls).toBe(1);
  });

  it('verifies when nothing earlier on the request has', async () => {
    const app = new Hono();
    app.use('*', clerkAuth);
    app.get('/', (ctx) => ctx.text('ok'));

    await app.request('/');

    expect(verify.calls).toBe(1);
  });
});
