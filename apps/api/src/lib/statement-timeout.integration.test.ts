import { db } from '@concert-crawl/db';
import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import {
  bothOrTimeout,
  isStatementTimeout,
  withStatementTimeout,
} from './statement-timeout.js';

const currentTimeout = async (
  exec: Pick<typeof db, 'execute'>,
): Promise<string> => {
  const rows = await exec.execute<{ statement_timeout: string }>(
    sql`show statement_timeout`,
  );
  return String(rows[0]?.statement_timeout);
};

describe('withStatementTimeout', () => {
  it('cancels a statement that runs past the timeout, and says so', async () => {
    const err = await withStatementTimeout(50, (tx) =>
      tx.execute(sql`select pg_sleep(1)`),
    ).then(
      () => null,
      (caught: unknown) => caught,
    );
    expect(err).not.toBeNull();
    expect(isStatementTimeout(err)).toBe(true);
  });

  it('returns the result of a statement that finishes in time', async () => {
    const rows = await withStatementTimeout(2_000, (tx) =>
      tx.execute<{ one: number }>(sql`select 1 as one`),
    );
    expect(rows[0]?.one).toBe(1);
  });

  it('sets the timeout inside the transaction only, never on the pooled connection', async () => {
    const before = await currentTimeout(db);
    const inside = await withStatementTimeout(1_234, (tx) =>
      currentTimeout(tx),
    );
    expect(inside).toBe('1234ms');
    // Every pooled connection still carries the server default afterwards.
    const after = await Promise.all(
      Array.from({ length: 5 }, () => currentTimeout(db)),
    );
    expect(new Set(after)).toEqual(new Set([before]));
  });

  it('does not mistake another database error for a timeout', async () => {
    const err = await withStatementTimeout(2_000, (tx) =>
      tx.execute(sql`select 1 / 0`),
    ).then(
      () => null,
      (caught: unknown) => caught,
    );
    expect(err).not.toBeNull();
    expect(isStatementTimeout(err)).toBe(false);
  });
});

describe('bothOrTimeout', () => {
  it('throws the cancel, not the 25P02 its sibling query hits on the aborted transaction', async () => {
    const err = await withStatementTimeout(50, (tx) =>
      bothOrTimeout(
        tx.execute(sql`select pg_sleep(1)`),
        tx.execute(sql`select 1`),
      ),
    ).then(
      () => null,
      (caught: unknown) => caught,
    );
    expect(err).not.toBeNull();
    expect(isStatementTimeout(err)).toBe(true);
  });

  it('returns both results in order when both succeed', async () => {
    const [first, second] = await bothOrTimeout(
      Promise.resolve('count'),
      Promise.resolve('rows'),
    );
    expect([first, second]).toEqual(['count', 'rows']);
  });
});
