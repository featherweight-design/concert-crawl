import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { testDb as db } from './helpers/db.js';

// Migration 0137 (Missing a show?): a seventh feedback_category and the
// partial grouping index on metadata.show. Expand-only.

const migrationPath = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../../../packages/db/migrations/0137_feedback_category_missing_show.sql',
);

describe('migration 0137: missing show', () => {
  it('adds missing_show after the existing feedback kinds', async () => {
    const rows = await db.execute<{ enumlabel: string }>(sql`
      SELECT enumlabel FROM pg_enum
       WHERE enumtypid = 'feedback_category'::regtype
       ORDER BY enumsortorder
    `);
    const labels = rows.map((row) => row.enumlabel);
    expect(labels.at(-1)).toBe('missing_show');
    expect(labels.slice(0, 6)).toEqual([
      'bug',
      'idea',
      'praise',
      'other',
      'error_report',
      'venue_suggestion',
    ]);
  });

  it('indexes (venueId, eventDate) only where metadata carries a show', async () => {
    const rows = await db.execute<{ indexdef: string }>(sql`
      SELECT indexdef FROM pg_indexes
       WHERE tablename = 'feedback'
         AND indexname = 'feedback_missing_show_key_idx'
    `);
    expect(rows).toHaveLength(1);
    const def = rows[0]?.indexdef ?? '';
    expect(def).toMatch(/'venueId'/);
    expect(def).toMatch(/'eventDate'/);
    expect(def).toMatch(/WHERE \(metadata \? 'show'/);
  });

  it('is expand-only and safe to re-run', async () => {
    const file = await readFile(migrationPath, 'utf8');
    const statements = file
      .split('--> statement-breakpoint')
      .map((statement) => statement.trim());
    expect(statements).toHaveLength(2);
    const executable = file
      .split('\n')
      .filter((line) => !line.trimStart().startsWith('--'))
      .join('\n');
    expect(executable).not.toMatch(/\bDROP\b/i);
    // The new value cannot be used in the transaction that adds it: the
    // literal appears once, in the ADD VALUE (the index name is not a use).
    expect(executable.match(/'missing_show'/g)).toHaveLength(1);
    for (const statement of statements) {
      expect(statement).toMatch(/IF NOT EXISTS/);
      await db.execute(sql.raw(statement));
    }
  });
});
