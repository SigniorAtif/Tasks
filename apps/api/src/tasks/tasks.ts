// The `task` table: the things to do (ADR v1.0). As in the calendar's files, every function
// takes a `UserScope`, so row-level security applies, and still filters by user itself.

import type { createTaskSchema, Task, updateTaskSchema } from '@tasks/core';
import { and, asc, eq, gte, isNull, max, or, sql } from 'drizzle-orm';
import { generateKeyBetween } from 'fractional-indexing';
import type { z } from 'zod';
import { toInstant } from '../calendar/rows.ts';
import { task, taskCounter } from '../db/schema.ts';
import type { UserScope } from '../db/user-scope.ts';
import { alreadyCreated, type Created, guardedWrite, refused } from '../db/writes.ts';
import { lockLists } from './lock.ts';
import { findProject } from './projects.ts';

export type NewTask = z.output<typeof createTaskSchema>;
export type TaskChanges = z.output<typeof updateTaskSchema>;
type TaskRow = typeof task.$inferSelect;

/** This task, unless it's deleted: to everything but the trash, a deleted one isn't there. */
const mine = (scope: UserScope, id: string) =>
  and(eq(task.userId, scope.userId), eq(task.id, id), isNull(task.deletedAt));

function toTask(row: TaskRow): Task {
  return {
    id: row.id,
    ref: row.ref,
    projectId: row.projectId,
    title: row.title,
    notes: row.notes,
    dueDate: row.dueDate,
    estimateMinutes: row.estimateMinutes,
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
        isNull(task.deletedAt),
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
 * The sort key after every task of the user's: in any project, closed and deleted ones too.
 * What comes after everything also comes last in its own list, so the lists need no keys of
 * their own.
 */
export async function keyAtEnd(scope: UserScope): Promise<string> {
  const [row] = await scope.tx
    .select({ last: max(task.sortKey) })
    .from(task)
    .where(eq(task.userId, scope.userId));
  return generateKeyBetween(row?.last ?? null, null);
}

/** Adds an open task at the end, or finds the one an earlier try with this id made. */
export async function createTask(scope: UserScope, input: NewTask): Promise<Created<Task>> {
  const lastRef = await lockLists(scope);
  // Looked up under the lock: a retry sent while the first try was still running finds the
  // task it made, and uses up no number.
  const existing = await findTask(scope, input.id);
  if (existing) return alreadyCreated(existing);

  await inUse(scope, input.projectId);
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

/**
 * Refuses a deleted project. The foreign key doesn't: it only knows that the row exists. Needs
 * the lock (`lockLists`), so the project can't be deleted in between.
 */
async function inUse(scope: UserScope, projectId: string | null): Promise<void> {
  if (projectId === null || (await findProject(scope, projectId))) return;
  throw refused('projectId', 'must be one of your projects');
}

/** The columns that put a task at the end of another list. Nothing for the list it's in. */
async function placedIn(scope: UserScope, id: string, projectId: string | null) {
  await lockLists(scope);
  const current = await findTask(scope, id);
  if (!current || current.projectId === projectId) return {};
  await inUse(scope, projectId);
  return { projectId, sortKey: await keyAtEnd(scope) };
}

/** Applies the changes and returns the task as it is now; `undefined` if there's none. */
export async function updateTask(
  scope: UserScope,
  id: string,
  { status, projectId, ...fields }: TaskChanges,
  now: Date,
): Promise<Task | undefined> {
  const set = {
    ...fields,
    ...(projectId !== undefined && (await placedIn(scope, id, projectId))),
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
  const [row] = await guardedWrite(['projectId', ...Object.keys(fields)], () =>
    scope.tx.update(task).set(set).where(mine(scope, id)).returning(),
  );
  return row && toTask(row);
}
