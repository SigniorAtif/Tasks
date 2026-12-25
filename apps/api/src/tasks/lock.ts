// One user's changes to the order of their tasks and projects, one after the other.

import { sql } from 'drizzle-orm';
import { taskCounter } from '../db/schema.ts';
import type { UserScope } from '../db/user-scope.ts';

/**
 * Locks the user's counter row until the transaction ends, making it first if needed, and
 * returns the last number given out. Whoever comes second waits here, then sees everything
 * the first one did: two new tasks never share a number or a place in the list.
 */
export async function lockLists(scope: UserScope): Promise<number> {
  const [row] = await scope.tx
    .insert(taskCounter)
    .values({ userId: scope.userId })
    // Changing nothing still takes the lock; `do nothing` wouldn't.
    .onConflictDoUpdate({
      target: taskCounter.userId,
      set: { lastRef: sql`${taskCounter.lastRef}` },
    })
    .returning();
  if (!row) throw new Error(`no task counter for user ${scope.userId}`);
  return row.lastRef;
}
