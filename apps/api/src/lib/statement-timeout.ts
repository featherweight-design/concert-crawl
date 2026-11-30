import { db } from '@concert-crawl/db';
import type { Database } from '@concert-crawl/db';
import { sql } from 'drizzle-orm';
import { describeDbError } from './pg-errors.js';

/**
 * How long a public search query may run. A fuzzy match over every artist or
 * event takes milliseconds when the indexes serve it; one that has not
 * finished in this long is a pathological input, and cancelling it frees the
 * connection for everyone else.
 */
export const SEARCH_STATEMENT_TIMEOUT_MS = 3_000;

/** SQLSTATE for a statement cancelled by `statement_timeout`. */
const PG_QUERY_CANCELED = '57014';

export type QueryTransaction = Parameters<
  Parameters<Database['transaction']>[0]
>[0];

/** The pool or a transaction: what a query builder runs against. */
export type QueryExecutor = Database | QueryTransaction;

/**
 * Runs `run` in a transaction whose statements are cancelled after `ms`.
 * `set_config(..., true)` is SET LOCAL in a form that takes a bound
 * parameter, and it ends with the transaction, so the setting never leaks to
 * the pooled connection's next user (it holds under transaction pooling too).
 */
export async function withStatementTimeout<T>(
  ms: number,
  run: (tx: QueryTransaction) => Promise<T>,
): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`select set_config('statement_timeout', ${String(ms)}, true)`,
    );
    return run(tx);
  });
}

/** Whether `err` is a statement cancelled by its timeout. */
export function isStatementTimeout(err: unknown): boolean {
  return describeDbError(err).code === PG_QUERY_CANCELED;
}

export const SEARCH_TIMED_OUT_ERROR =
  'Search took too long. Try a more specific search.';
