// The show report hold: while admin_settings.approve_reports_myself is on, a
// confirm that would act on a fan's report stamps it held_for_admin_at and
// leaves it pending. Needs you shows it, and the admin's answer resolves it.

import { and, eq, isNull } from 'drizzle-orm';
import { adminSettings, db, eventReports } from '@concert-crawl/db';

/** Holds the report when the setting is on. True when it now waits. */
export const holdReportForAdmin = async (
  reportId: string,
): Promise<boolean> => {
  const [setting] = await db
    .select({ hold: adminSettings.approveReportsMyself })
    .from(adminSettings)
    .where(eq(adminSettings.id, 1))
    .limit(1);
  if (setting?.hold !== true) return false;
  // The first stamp stands: a later confirm does not restart the wait.
  await db
    .update(eventReports)
    .set({ heldForAdminAt: new Date() })
    .where(
      and(
        eq(eventReports.id, reportId),
        isNull(eventReports.resolvedAt),
        isNull(eventReports.heldForAdminAt),
      ),
    );
  return true;
};
