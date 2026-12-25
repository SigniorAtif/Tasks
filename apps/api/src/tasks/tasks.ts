// The `task` table: the things to do (ADR v1.0). As in the calendar's files, every function
// takes a `UserScope`, so row-level security applies, and still filters by user itself.

import type { createTaskSchema, Task, updateTaskSchema } from '@tasks/core';
import { and, asc, eq, gte, max, or, sql } from 'drizzle-orm';
import { generateKeyBetween } from 'fractional-indexing';
import type { z } from 'zod';
import { toInstant } from '../calendar/rows.ts';
import { alreadyCreated, type Created, guardedWrite } from '../calendar/writes.ts';
import { task, taskCounter } from '../db/schema.ts';
import type { UserScope } from '../db/user-scope.ts';

export type NewTask = z.output<typeof createTaskSchema>;
export type TaskChanges = z.output<typeof updateTaskSchema>;
type TaskRow = typeof task.$inferSelect;

const mine = (scope: UserScope, id: string) => and(eq(task.userId, scope.userId), eq(task.id, id));

function toTask(row: TaskRow): Task {
  return {
    id: row.id,
    ref: row.ref,
    title: row.title,
    status: row.status,
    closedAt: toInstant(row.closedAt),
  };
}

/** The open tasks, and those closed at or after `closedSince`, in the user's order. */
export async function listTasks(scope: UserScope, closedSince: Date): Promise<Task[]> {
  const rows = await scope.tx
    .select()
    .from(task)
    .where(
      and(
        eq(task.userId, scope.userId),
        or(eq(task.status, 'open'), gte(task.closedAt, closedSince)),
      ),
    )
    .orderBy(asc(task.sortKey), asc(task.id));
  return rows.map(toTask);
}

export async function findTask(scope: UserScope, id: string): Promise<Task | undefined> {
  const [row] = await scope.tx.select().from(task).where(mine(scope, id));
  return row && toTask(row);
}

/**
 * Locks the user's counter row until the transaction ends, making it first if needed, and
 * returns the last number given out. Whoever comes second waits here, then sees everything
 * the first one did: two new tasks never share a number or a place in the list.
 */
async function lockCounter(scope: UserScope): Promise<number> {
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

/** The sort key after every task of the user's, closed ones too. */
async function keyAtEnd(scope: UserScope): Promise<string> {
  const [row] = await scope.tx
    .select({ last: max(task.sortKey) })
    .from(task)
    .where(eq(task.userId, scope.userId));
  return generateKeyBetween(row?.last ?? null, null);
}

/** Adds an open task at the end, or finds the one an earlier try with this id made. */
export async function createTask(scope: UserScope, input: NewTask): Promise<Created<Task>> {
  const lastRef = await lockCounter(scope);
  // Looked up under the lock: a retry sent while the first try was still running finds the
  // task it made, and uses up no number.
  const existing = await findTask(scope, input.id);
  if (existing) return alreadyCreated(existing);

  const ref = lastRef + 1;
  const sortKey = await keyAtEnd(scope);
  const [row] = await guardedWrite(Object.keys(input), () =>
    scope.tx
      .insert(task)
      .values({ ...input, userId: scope.userId, ref, sortKey })
      .onConflictDoNothing({ target: task.id })
      .returning(),
  );
  // Taken, and not by this user: 409.
  if (!row) return alreadyCreated<Task>(undefined);
  await scope.tx
    .update(taskCounter)
    .set({ lastRef: ref })
    .where(eq(taskCounter.userId, scope.userId));
  return { row: toTask(row), created: true };
}

/** Applies the changes and returns the task as it is now; `undefined` if there's none. */
export async function updateTask(
  scope: UserScope,
  id: string,
  { status, ...fields }: TaskChanges,
  now: Date,
): Promise<Task | undefined> {
  const set = {
    ...fields,
    ...(status !== undefined && {
      status,
      closedAt:
        status === 'open'
          ? null
          : // On the right of `set`, a column is its old value: ticked twice, the time stays.
            sql`case when ${task.status} = ${status} then ${task.closedAt} else ${now.toISOString()}::timestamptz end`,
    }),
  };
  if (Object.keys(set).length === 0) return findTask(scope, id);
  const [row] = await guardedWrite(Object.keys(fields), () =>
    scope.tx.update(task).set(set).where(mine(scope, id)).returning(),
  );
  return row && toTask(row);
}
