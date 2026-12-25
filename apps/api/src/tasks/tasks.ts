// The `task` table: the things to do (ADR v1.0). As in the calendar's files, every function
// takes a `UserScope`, so row-level security applies, and still filters by user itself.

import type { ChecklistItem, createTaskSchema, Task, updateTaskSchema } from '@tasks/core';
import { and, asc, eq, gte, isNull, ne, or, sql } from 'drizzle-orm';
import type { z } from 'zod';
import { toInstant } from '../calendar/rows.ts';
import { task, taskCounter } from '../db/schema.ts';
import type { UserScope } from '../db/user-scope.ts';
import { alreadyCreated, type Created, guardedWrite, refused } from '../db/writes.ts';
import { checklistsOf } from './checklist.ts';
import { lockLists } from './lock.ts';
import { findProject } from './projects.ts';
import { keyAfter, keyAtEnd, keyAtStart } from './sort-key.ts';

export type NewTask = z.output<typeof createTaskSchema>;
export type TaskChanges = z.output<typeof updateTaskSchema>;
type TaskRow = typeof task.$inferSelect;

/** This task, unless it's deleted: to everything but the trash, a deleted one isn't there. */
const mine = (scope: UserScope, id: string) =>
  and(eq(task.userId, scope.userId), eq(task.id, id), isNull(task.deletedAt));

function toTask(row: TaskRow, checklist: ChecklistItem[]): Task {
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
    checklist,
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
  const checklists = await checklistsOf(
    scope,
    rows.map((row) => row.id),
  );
  return rows.map((row) => toTask(row, checklists.get(row.id) ?? []));
}

export async function findTask(scope: UserScope, id: string): Promise<Task | undefined> {
  const [row] = await scope.tx.select().from(task).where(mine(scope, id));
  return row && toTask(row, (await checklistsOf(scope, [id])).get(id) ?? []);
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
  const sortKey = await keyAtEnd(scope, task);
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
  return { row: toTask(row, []), created: true };
}

/**
 * Refuses a deleted project. The foreign key doesn't: it only knows that the row exists. Needs
 * the lock (`lockLists`), so the project can't be deleted in between.
 */
async function inUse(scope: UserScope, projectId: string | null): Promise<void> {
  if (projectId === null || (await findProject(scope, projectId))) return;
  throw refused('projectId', 'must be one of your projects');
}

/** The columns that put a task in another project, or in another place in its list. */
async function placedAt(
  scope: UserScope,
  id: string,
  { projectId, after }: Pick<TaskChanges, 'projectId' | 'after'>,
) {
  await lockLists(scope);
  const current = await findTask(scope, id);
  if (!current) return {};
  const target = projectId === undefined ? current.projectId : projectId;
  const isNew = target !== current.projectId;
  if (isNew) await inUse(scope, target);
  if (after === undefined) {
    return isNew ? { projectId: target, sortKey: await keyAtEnd(scope, task) } : {};
  }

  const inList = target === null ? isNull(task.projectId) : eq(task.projectId, target);
  if (after === null) {
    return { projectId: target, sortKey: await keyAtStart(scope, task, id, inList) };
  }
  const [anchor] = await scope.tx
    .select()
    .from(task)
    .where(and(mine(scope, after), inList, ne(task.id, id)));
  if (!anchor) throw refused('after', 'must be another task in the same list');
  return { projectId: target, sortKey: await keyAfter(scope, task, id, anchor.sortKey) };
}

/** Applies the changes and returns the task as it is now; `undefined` if there's none. */
export async function updateTask(
  scope: UserScope,
  id: string,
  { status, projectId, after, ...fields }: TaskChanges,
  now: Date,
): Promise<Task | undefined> {
  const set = {
    ...fields,
    ...((projectId !== undefined || after !== undefined) &&
      (await placedAt(scope, id, { projectId, after }))),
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
  await guardedWrite(['projectId', ...Object.keys(fields)], () =>
    scope.tx.update(task).set(set).where(mine(scope, id)),
  );
  return findTask(scope, id);
}
