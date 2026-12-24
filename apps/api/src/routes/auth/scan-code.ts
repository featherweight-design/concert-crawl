import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import { z } from 'zod';
import { and, eq, sql } from 'drizzle-orm';
import { db, inviteCodes } from '@concert-crawl/db';
import { isInviteCodeShape, normalizeInviteCode } from '@concert-crawl/types';
import { validationHook } from '../../lib/validator.js';
import { hasServiceKey } from '../../lib/service-key.js';

const codeSchema = z.object({
  code: z
    .string()
    .transform(normalizeInviteCode)
    .refine(isInviteCodeShape, 'Invalid code format'),
});

export const scanCodeRouter = new Hono();

// POST /v1/auth/scan-code: one opening of a poster's link. Only the web
// server calls it (service key), and it answers the same whether or not the
// code exists. A member's own share code is never counted: that would be a
// count of who opened one person's link.
scanCodeRouter.post(
  '/',
  async (ctx, next) => {
    if (!hasServiceKey(ctx)) {
      return ctx.json({ success: false, error: 'Forbidden' }, 403);
    }
    await next();
  },
  zValidator('json', codeSchema, validationHook),
  async (ctx) => {
    const { code } = ctx.req.valid('json');
    await db
      .update(inviteCodes)
      .set({ scanCount: sql`${inviteCodes.scanCount} + 1` })
      .where(and(eq(inviteCodes.code, code), eq(inviteCodes.kind, 'admin')));
    return ctx.json({ success: true });
  },
);
