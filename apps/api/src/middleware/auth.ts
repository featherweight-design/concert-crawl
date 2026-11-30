import { clerkMiddleware, getAuth } from '@hono/clerk-auth';
import type { Context, MiddlewareHandler, Next } from 'hono';
import { hasServiceKey } from '../lib/service-key.js';

const verifyClerk = clerkMiddleware();

// clerkAuth: verifies the JWT from `Authorization: Bearer <token>` and sets
// `clerkAuth` on the context. Once per request: several routers share a mount
// (/v1/me, /v1/users, /v1/artists, /v1/events) and each declares its own auth,
// so a later one finds the context already set and skips the second verify
// (lane 9d finding 5). Hono's own clerkMiddleware has no such check, so every
// route uses this one, never clerkMiddleware() directly.
export const clerkAuth: MiddlewareHandler = async (ctx, next) => {
  if (ctx.get('clerkAuth')) {
    await next();
    return;
  }
  await verifyClerk(ctx, next);
};

// serviceOrClerkAuth — allows requests that carry a valid INTERNAL_API_SECRET
// service key header (Next.js SSR calling public endpoints) without requiring a
// user session. All other requests must pass Clerk auth as normal.
export const serviceOrClerkAuth: MiddlewareHandler = async (
  ctx: Context,
  next: Next,
) => {
  if (hasServiceKey(ctx)) {
    await next();
    return;
  }

  // Populate Clerk auth context without advancing to the route handler yet,
  // then check auth ourselves and either 401 or call the real next.
  await clerkAuth(ctx, async () => {});

  const authHeader = ctx.req.header('Authorization');
  if (!authHeader?.startsWith('Bearer ')) {
    return ctx.json({ success: false, error: 'Unauthorized' }, 401);
  }

  const auth = getAuth(ctx);
  if (!auth?.userId) {
    return ctx.json({ success: false, error: 'Unauthorized' }, 401);
  }
  await next();
};

// requireAuth — use after clerkAuth on protected routes
// Returns 401 if no valid session is present.
export const requireAuth: MiddlewareHandler = async (
  ctx: Context,
  next: Next,
) => {
  const authHeader = ctx.req.header('Authorization');

  if (!authHeader?.startsWith('Bearer ')) {
    return ctx.json({ success: false, error: 'Unauthorized' }, 401);
  }

  const auth = getAuth(ctx);

  if (!auth?.userId) {
    return ctx.json({ success: false, error: 'Unauthorized' }, 401);
  }
  await next();
};

// requireSignedIn — 401 for a caller with no Clerk user, after clerkMiddleware.
// Unlike requireAuth it does not insist on a Bearer header. Mount it ahead of a
// validator so an anonymous request answers 401, never a 400 about its query.
export const requireSignedIn: MiddlewareHandler = async (ctx, next) => {
  if (!getAuth(ctx)?.userId) {
    return ctx.json({ success: false, error: 'Unauthorized' }, 401);
  }
  await next();
};

// getAuthUser — call inside a route handler after requireAuth to get the userId
export function getAuthUser(ctx: Context): { userId: string } {
  const auth = getAuth(ctx);
  if (!auth?.userId)
    throw new Error('getAuthUser called outside of authenticated context');
  return { userId: auth.userId };
}

// getAuthOptional — returns userId if authenticated, null if not; for
// optional-auth routes.
export function getAuthOptional(ctx: Context): { userId: string } | null {
  const auth = getAuth(ctx);
  if (!auth?.userId) return null;
  return { userId: auth.userId };
}
