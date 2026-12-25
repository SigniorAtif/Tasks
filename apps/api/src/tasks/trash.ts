// Deleting and restoring tasks and projects (ADR v1.0). A deleted row stays for 30 days with
// the time in `deleted_at`. A project and the tasks that go with it get the same time, which
// is how restoring it finds exactly those tasks again.

import { type Project, type Task, TRASH_DAYS, type Trash } from '@tasks/core';
import { and, count, desc, eq, gte, isNull, lt, ne, or } from 'drizzle-orm';
import { project, task } from '../db/schema.ts';
import type { UserScope } from '../db/user-scope.ts';
import { guardedWrite } from '../db/writes.ts';
import { lockLists } from './lock.ts';
import { findProject } from './projects.ts';
import { keyAtEnd } from './sort-key.ts';
import { findTask } from './tasks.ts';

const DAY_MS = 86_400_000;
const keptSince = (now: Date) => new Date(now.getTime() - TRASH_DAYS * DAY_MS);

const isTask = (scope: UserScope, id: string) =>
  and(eq(task.userId, scope.userId), eq(task.id, id));
const isProject = (scope: UserScope, id: string) =>
  and(eq(project.userId, scope.userId), eq(project.id, id));

/**
 * Removes for good what has been in the trash for longer than 30 days. Runs inside the
 * user's next delete, so no scheduled job is needed.
 */
async function purge(scope: UserScope, now: Date): Promise<void> {
  const before = keptSince(now);
  await scope.tx.delete(task).where(and(eq(task.userId, scope.userId), lt(task.deletedAt, before)));
  await scope.tx
    .delete(project)
    .where(and(eq(project.userId, scope.userId), lt(project.deletedAt, before)));
}

/** `false` if there's no such task. One that's already deleted keeps its first time. */
export async function deleteTask(scope: UserScope, id: string, now: Date): Promise<boolean> {
  await lockLists(scope);
  await purge(scope, now);
  await scope.tx
    .update(task)
    .set({ deletedAt: now })
    .where(and(isTask(scope, id), isNull(task.deletedAt)));
  const found = await scope.tx.select({ id: task.id }).from(task).where(isTask(scope, id));
  return found.length > 0;
}

/** Deletes a project and the tasks in it. `false` if there's no such project. */
export async function deleteProject(scope: UserScope, id: string, now: Date): Promise<boolean> {
  // Under the lock nobody can put a task in while it goes.
  await lockLists(scope);
  await purge(scope, now);
  const [row] = await scope.tx.select().from(project).where(isProject(scope, id));
  if (!row) return false;
  if (row.deletedAt !== null) return true;
  await scope.tx.update(project).set({ deletedAt: now }).where(isProject(scope, id));
  await scope.tx
    .update(task)
    .set({ deletedAt: now })
    .where(and(eq(task.userId, scope.userId), eq(task.projectId, id), isNull(task.deletedAt)));
  return true;
}

/**
 * Brings a task back where it was. If its project is deleted, it goes to the end of Misc.
 * One that isn't deleted is answered as it is, so a repeated request is harmless.
 */
export async function restoreTask(scope: UserScope, id: string): Promise<Task | undefined> {
  await lockLists(scope);
  const [row] = await scope.tx
    .select({ deletedAt: task.deletedAt, projectDeletedAt: project.deletedAt })
    .from(task)
    .leftJoin(project, eq(project.id, task.projectId))
    .where(isTask(scope, id));
  if (row && row.deletedAt !== null) {
    const place =
      row.projectDeletedAt === null
        ? {}
        : { projectId: null, sortKey: await keyAtEnd(scope, task) };
    await scope.tx
      .update(task)
      .set({ deletedAt: null, ...place })
      .where(isTask(scope, id));
  }
  return findTask(scope, id);
}

/** Brings a project back with the tasks that went with it. Refused if its name is taken. */
export async function restoreProject(scope: UserScope, id: string): Promise<Project | undefined> {
  await lockLists(scope);
  const [row] = await scope.tx.select().from(project).where(isProject(scope, id));
  if (row && row.deletedAt !== null) {
    await guardedWrite(['name'], () =>
      scope.tx.update(project).set({ deletedAt: null }).where(isProject(scope, id)),
    );
    await scope.tx
      .update(task)
      .set({ deletedAt: null })
      .where(
        and(
          eq(task.userId, scope.userId),
          eq(task.projectId, id),
          eq(task.deletedAt, row.deletedAt),
        ),
      );
  }
  return findProject(scope, id);
}

/** What can still be restored, the newest first. */
export async function listTrash(scope: UserScope, now: Date): Promise<Trash> {
  const since = keptSince(now);
  const projects = await scope.tx
    .select({ project, taskCount: count(task.id) })
    .from(project)
    .leftJoin(
      task,
      and(
        eq(task.userId, project.userId),
        eq(task.projectId, project.id),
        eq(task.deletedAt, project.deletedAt),
      ),
    )
    .where(and(eq(project.userId, scope.userId), gte(project.deletedAt, since)))
    .groupBy(project.id)
    .orderBy(desc(project.deletedAt), project.id);
  const tasks = await scope.tx
    .select({ task, projectDeletedAt: project.deletedAt })
    .from(task)
    .leftJoin(project, eq(project.id, task.projectId))
    .where(
      and(
        eq(task.userId, scope.userId),
        gte(task.deletedAt, since),
        // Not the ones that went with their project.
        or(isNull(project.deletedAt), ne(task.deletedAt, project.deletedAt)),
      ),
    )
    .orderBy(desc(task.deletedAt), task.id);
  return {
    projects: projects.map(({ project: row, taskCount }) => ({
      id: row.id,
      name: row.name,
      colorToken: row.colorToken,
      taskCount,
      deletedAt: (row.deletedAt as Date).toISOString(),
    })),
    tasks: tasks.map(({ task: row, projectDeletedAt }) => ({
      id: row.id,
      ref: row.ref,
      title: row.title,
      projectDeleted: projectDeletedAt !== null,
      deletedAt: (row.deletedAt as Date).toISOString(),
    })),
  };
}
