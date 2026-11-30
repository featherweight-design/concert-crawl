import {
  db,
  venueGuideDraftProgress,
  type GuideDraftProgressAttempt,
} from '@concert-crawl/db';
import { and, eq, lt } from 'drizzle-orm';
import { apiLogger } from './logger.js';

// Where a guide draft's page read has got to, so the Add a venue Guide card
// can tick the pages off while the draft call is still open. Best effort
// throughout: the draft itself must never fail because its progress could
// not be saved or read.

/** A row older than this was left by a call that died; a save sweeps it. */
export const GUIDE_DRAFT_PROGRESS_STALE_MS = 10 * 60_000;

export async function saveGuideDraftProgress(
  venueId: string,
  runId: string,
  attempts: readonly GuideDraftProgressAttempt[],
): Promise<void> {
  try {
    // Sweeping on the write keeps the polled read a plain select.
    await db
      .delete(venueGuideDraftProgress)
      .where(
        lt(
          venueGuideDraftProgress.updatedAt,
          new Date(Date.now() - GUIDE_DRAFT_PROGRESS_STALE_MS),
        ),
      );
    const row = { runId, attempts: [...attempts], updatedAt: new Date() };
    await db
      .insert(venueGuideDraftProgress)
      .values({ venueId, ...row })
      .onConflictDoUpdate({
        target: venueGuideDraftProgress.venueId,
        set: row,
      });
  } catch (err) {
    apiLogger.warn({ err, venueId }, 'guide-draft-progress: save failed');
  }
}

export async function clearGuideDraftProgress(
  venueId: string,
  runId: string,
): Promise<void> {
  try {
    // Only this run's row: a newer draft for the venue owns its own.
    await db
      .delete(venueGuideDraftProgress)
      .where(
        and(
          eq(venueGuideDraftProgress.venueId, venueId),
          eq(venueGuideDraftProgress.runId, runId),
        ),
      );
  } catch (err) {
    apiLogger.warn({ err, venueId }, 'guide-draft-progress: clear failed');
  }
}

/** The pages of `runId`'s read so far, or null when there is no such run (yet, or any more). */
export async function readGuideDraftProgress(
  venueId: string,
  runId: string,
): Promise<GuideDraftProgressAttempt[] | null> {
  try {
    const [row] = await db
      .select({ attempts: venueGuideDraftProgress.attempts })
      .from(venueGuideDraftProgress)
      .where(
        and(
          eq(venueGuideDraftProgress.venueId, venueId),
          eq(venueGuideDraftProgress.runId, runId),
        ),
      );
    return row?.attempts ?? null;
  } catch (err) {
    apiLogger.warn({ err, venueId }, 'guide-draft-progress: read failed');
    return null;
  }
}
