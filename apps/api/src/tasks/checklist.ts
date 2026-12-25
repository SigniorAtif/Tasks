// The checklist of a task (ADR v1.0): lines with a tick, and nothing more. Every change
// answers with the whole task, so the app has one shape to keep.

import {
  type ChecklistItem,
  type createChecklistItemSchema,
  MAX_CHECKLIST_ITEMS,
  type Task,
  type updateChecklistItemSchema,
} from '@tasks/core';
import { and, asc, eq, inArray } from 'drizzle-orm';
import type { z } from 'zod';
import { checklistItem } from '../db/schema.ts';
import type { UserScope } from '../db/user-scope.ts';
import { type Created, guardedWrite, idTaken, refused } from '../db/writes.ts';
import { lockLists } from './lock.ts';
import { findTask } from './tasks.ts';

const inTask = (scope: UserScope, taskId: string) =>
  and(eq(checklistItem.userId, scope.userId), eq(checklistItem.taskId, taskId));

/** The checklists of these tasks, each in the order its items were added. */
export async function checklistsOf(
  scope: UserScope,
  taskIds: readonly string[],
): Promise<Map<string, ChecklistItem[]>> {
  const lists = new Map<string, ChecklistItem[]>();
  if (taskIds.length === 0) return lists;
  const rows = await scope.tx
    .select()
    .from(checklistItem)
    .where(and(eq(checklistItem.userId, scope.userId), inArray(checklistItem.taskId, [...taskIds])))
    .orderBy(asc(checklistItem.createdAt), asc(checklistItem.id));
  for (const { taskId, id, text, done } of rows) {
    const list = lists.get(taskId) ?? [];
    list.push({ id, text, done });
    lists.set(taskId, list);
  }
  return lists;
}

/** Adds an item at the end. `undefined` if there's no such task. */
export async function addItem(
  scope: UserScope,
  taskId: string,
  input: z.output<typeof createChecklistItemSchema>,
): Promise<Created<Task> | undefined> {
  // Two adds at once would both count 99 without it.
  await lockLists(scope);
  const task = await findTask(scope, taskId);
  if (!task) return undefined;
  // An earlier try with this id made it already.
  if (task.checklist.some(({ id }) => id === input.id)) return { row: task, created: false };
  if (task.checklist.length >= MAX_CHECKLIST_ITEMS) {
    throw refused('text', `a checklist holds up to ${MAX_CHECKLIST_ITEMS} items`);
  }
  const [row] = await guardedWrite(['text'], () =>
    scope.tx
      .insert(checklistItem)
      .values({ ...input, userId: scope.userId, taskId })
      .onConflictDoNothing({ target: checklistItem.id })
      .returning(),
  );
  if (!row) throw idTaken();
  return {
    row: { ...task, checklist: [...task.checklist, { ...input, done: row.done }] },
    created: true,
  };
}

/** Changes an item. `undefined` if the task or the item isn't there. */
export async function updateItem(
  scope: UserScope,
  taskId: string,
  id: string,
  changes: z.output<typeof updateChecklistItemSchema>,
): Promise<Task | undefined> {
  const task = await findTask(scope, taskId);
  if (!task?.checklist.some((item) => item.id === id)) return undefined;
  if (Object.keys(changes).length === 0) return task;
  await guardedWrite(Object.keys(changes), () =>
    scope.tx
      .update(checklistItem)
      .set(changes)
      .where(and(inTask(scope, taskId), eq(checklistItem.id, id))),
  );
  return findTask(scope, taskId);
}

/** Removes an item for good. Already gone counts as done. `undefined` if there's no such task. */
export async function removeItem(
  scope: UserScope,
  taskId: string,
  id: string,
): Promise<Task | undefined> {
  if (!(await findTask(scope, taskId))) return undefined;
  await scope.tx.delete(checklistItem).where(and(inTask(scope, taskId), eq(checklistItem.id, id)));
  return findTask(scope, taskId);
}
