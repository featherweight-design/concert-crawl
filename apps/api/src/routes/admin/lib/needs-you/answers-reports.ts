// Needs you answers: a fan's show report held for the admin. See answer-kit.ts
// for the handler shape and report-hold.ts for the hold.

import { and, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import {
  db,
  eventReports,
  events,
  notifications,
  userEvents,
  venues,
} from '@concert-crawl/db';
import {
  fanoutWatchNotification,
  WATCH_CATEGORY_FROM_REPORT_STATUS,
} from '@concert-crawl/push';
import { clearSoldOut } from '../../../../lib/clear-sold-out.js';
import { idSchema } from '../../../../lib/id-schema.js';
import { classifySaleRefusal } from '../../../../lib/past-lock.js';
import { promoteReport } from '../../../../lib/promote-report.js';
import {
  type AnswerFailure,
  define,
  fail,
  noParams,
  STATE_CHANGED,
} from './answer-kit.js';

const alreadyResolved = (): AnswerFailure =>
  fail(409, 'This report was already resolved');

/** A past or missing show as a refused answer; any other error is rethrown. */
const refusedOrThrow = (
  err: unknown,
  ids: { eventId: string; reportId: string },
): AnswerFailure => {
  const refused = classifySaleRefusal(err, {
    msg: 'needs you show report',
    ...ids,
  });
  if (refused === 'past') return fail(409, 'This show has already played');
  if (refused === 'missing') return fail(404, 'Event not found');
  throw err;
};

export const approveReport = define({
  slug: 'approve_report',
  kinds: ['show-report'],
  schema: noParams,
  run: async (item) => {
    if (item.kind !== 'show-report') return fail(400, 'Not a show report');
    const { eventId, reportId, reportStatus } = item;
    const done = (result: Record<string, unknown> = {}) => ({
      ok: true as const,
      params: {},
      before: null,
      result,
    });

    // The same writes as the fan threshold, which decide under the event's and
    // the report's row locks.
    if (reportStatus === 'available') {
      try {
        const { outcome } = await clearSoldOut(
          eventId,
          `cleared by tickets available report ${reportId}`,
          {
            report: {
              id: reportId,
              filedAt: new Date(item.reportedAt),
              // Nothing left to clear closes it, so it never waits forever.
              onPast: 'close',
            },
          },
        );
        return outcome === 'already_resolved'
          ? alreadyResolved()
          : done({ outcome });
      } catch (err) {
        return refusedOrThrow(err, { eventId, reportId });
      }
    }

    let promotion: Awaited<ReturnType<typeof promoteReport>>;
    try {
      promotion = await promoteReport(eventId, reportId, reportStatus, {
        onPast: 'refuse',
      });
    } catch (err) {
      return refusedOrThrow(err, { eventId, reportId });
    }
    if (promotion.outcome === 'already_resolved') return alreadyResolved();
    // Not news (the show already said so): nobody is told twice.
    if (!promotion.isRealTransition) return done({ watchersNotified: 0 });
    const sent = await fanoutWatchNotification(
      { db, notifications, userEvents, events, venues },
      {
        eventId,
        category: WATCH_CATEGORY_FROM_REPORT_STATUS[reportStatus],
        transition: `report:${reportId}`,
      },
    );
    return done({ watchersNotified: sent.watchersNotified });
  },
});

export const turnDownReport = define({
  slug: 'turn_down_report',
  kinds: ['show-report'],
  schema: noParams,
  run: async (item) => {
    if (item.kind !== 'show-report') return fail(400, 'Not a show report');
    const [rejected] = await db
      .update(eventReports)
      .set({ resolvedAt: new Date(), resolution: 'rejected' })
      .where(
        and(
          eq(eventReports.id, item.reportId),
          isNull(eventReports.resolvedAt),
        ),
      )
      .returning({ id: eventReports.id });
    if (!rejected) return alreadyResolved();
    return { ok: true, params: {}, before: { reportId: item.reportId } };
  },
  undo: {
    schema: z.object({ reportId: idSchema }),
    run: async ({ reportId }) => {
      // Still held, so it goes back to Needs you.
      const restored = await db
        .update(eventReports)
        .set({ resolvedAt: null, resolution: null })
        .where(
          and(
            eq(eventReports.id, reportId),
            eq(eventReports.resolution, 'rejected'),
          ),
        )
        .returning({ id: eventReports.id });
      if (restored.length === 0) return fail(409, STATE_CHANGED);
      return { ok: true, restored: { reportId } };
    },
  },
});
