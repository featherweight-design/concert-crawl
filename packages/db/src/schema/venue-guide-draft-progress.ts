import { jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { venues } from './venues.js';

// One page of a guide draft's read, as the Add a venue Guide card shows it.
// `skipped` means not reached yet; any other status means the page is done.
export interface GuideDraftProgressAttempt {
  url: string;
  status:
    'read' | 'notFound' | 'disallowed' | 'offSite' | 'unreachable' | 'skipped';
}

/**
 * Where a guide draft's page read has got to (migration 0134). The draft call
 * holds the admin's request open for up to a couple of minutes while it reads
 * the venue's pages a few seconds apart, so the card polls this row to tick
 * the pages off. One row per venue: `run_id` is the id the caller sent with
 * its draft call, so a poll never shows an earlier run's pages. The row is
 * deleted when the draft call ends; `updated_at` lets a read sweep one a
 * crashed call left behind.
 */
export const venueGuideDraftProgress = pgTable('venue_guide_draft_progress', {
  venueId: uuid('venue_id')
    .primaryKey()
    .references(() => venues.id, { onDelete: 'cascade' }),
  runId: text('run_id').notNull(),
  attempts: jsonb('attempts').$type<GuideDraftProgressAttempt[]>().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export type VenueGuideDraftProgressRow =
  typeof venueGuideDraftProgress.$inferSelect;
