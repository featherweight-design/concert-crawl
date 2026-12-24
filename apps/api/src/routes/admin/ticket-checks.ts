import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import { z } from 'zod';
import { getAuthUser } from '../../middleware/auth.js';
import { idSchema } from '../../lib/id-schema.js';
import {
  startTicketPageCheck,
  ticketPageChecksFor,
} from '../../lib/ticket-page/check.js';
import type { AdminVariables } from './index.js';

export const ticketChecksAdminRouter = new Hono<AdminVariables>();

const paramsSchema = z.object({ eventId: idSchema });

const params = () =>
  zValidator('param', paramsSchema, (result, ctx) => {
    if (!result.success) {
      return ctx.json({ success: false, error: 'Invalid event id' }, 422);
    }
  });

// GET /v1/admin/ticket-checks/:eventId — the show's last ticket page check,
// read every few seconds while one is running.
ticketChecksAdminRouter.get('/:eventId', params(), async (ctx) => {
  const { eventId } = ctx.req.valid('param');
  const check = (await ticketPageChecksFor([eventId])).get(eventId);
  if (check === undefined) {
    return ctx.json({ success: false, error: 'Event not found' }, 404);
  }
  return ctx.json({ success: true, data: { check } });
});

// POST /v1/admin/ticket-checks/:eventId — read the show's ticket page now.
// Answers at once (202) with the state to draw; the page is read afterwards,
// under the crawl rules. A check that makes no request (one is running, or
// the seller said no today) answers 200 and is not audited.
ticketChecksAdminRouter.post('/:eventId', params(), async (ctx) => {
  const { eventId } = ctx.req.valid('param');
  const result = await startTicketPageCheck(eventId);
  if (!result.ok) {
    return result.reason === 'not_found'
      ? ctx.json({ success: false, error: 'Event not found' }, 404)
      : ctx.json(
          { success: false, error: 'This ticket page can’t be checked' },
          409,
        );
  }
  if (result.started) {
    ctx.set('auditAction', 'price.ticket_page.check');
    ctx.set('auditTargetId', eventId);
    ctx.set('auditActorId', getAuthUser(ctx).userId);
  }
  return ctx.json(
    { success: true, data: { check: result.check } },
    result.started ? 202 : 200,
  );
});
