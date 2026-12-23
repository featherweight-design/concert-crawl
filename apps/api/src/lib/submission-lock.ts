import { sql } from 'drizzle-orm';
import type { DbExecutor } from './db-executor.js';

// Serializes one user's submission writes on one event. The check-then-write
// sequences that use it (submitting a price, moving a waiting price to another
// tier) are racy across API processes without it (TOCTOU): two simultaneous
// requests can both pass the pending/rate checks and both write. A
// transaction-scoped advisory lock keyed on the pair makes the second request
// wait until the first commits, so its checks see the first write. Lock scope
// is per-pair, so unrelated submissions never contend. Take it before any row
// lock.
export const acquireSubmissionLock = async (
  tx: DbExecutor,
  eventId: string,
  userId: string,
): Promise<void> => {
  await tx.execute(
    // Two-int variant: separate 32-bit hashes per key part collide far less
    // than one hash of the concatenated pair. A collision only costs
    // needless serialization, never correctness.
    sql`SELECT pg_advisory_xact_lock(hashtext(${eventId}), hashtext(${userId}))`,
  );
};
