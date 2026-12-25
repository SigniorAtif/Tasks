// The `project` table: named, coloured sets of tasks (ADR v1.0).

import type { createProjectSchema, Project, updateProjectSchema } from '@tasks/core';
import { and, asc, eq, isNull, ne, type SQL, sql } from 'drizzle-orm';
import type { z } from 'zod';
import { toInstant } from '../calendar/rows.ts';
import { project, task } from '../db/schema.ts';
import type { UserScope } from '../db/user-scope.ts';
import { alreadyCreated, type Created, guardedWrite, refused } from '../db/writes.ts';
import { lockLists } from './lock.ts';
import { keyAfter, keyAtEnd, keyAtStart } from './sort-key.ts';

export type NewProject = z.output<typeof createProjectSchema>;
export type ProjectChanges = z.output<typeof updateProjectSchema>;

/** This project, unless it's deleted (see trash.ts). */
const mine = (scope: UserScope, id: string) =>
  and(eq(project.userId, scope.userId), eq(project.id, id), isNull(project.deletedAt));

/** The user's projects that match, with their tasks counted, in the user's order. */
async function select(scope: UserScope, where?: SQL): Promise<Project[]> {
  const count = (status: string) =>
    sql`count(${task.id}) filter (where ${task.status} = ${status})`.mapWith(Number);
  const rows = await scope.tx
    .select({ project, open: count('open'), done: count('done') })
    .from(project)
    .leftJoin(
      task,
      and(eq(task.userId, project.userId), eq(task.projectId, project.id), isNull(task.deletedAt)),
    )
    .where(and(eq(project.userId, scope.userId), isNull(project.deletedAt), where))
    .groupBy(project.id)
    .orderBy(asc(project.sortKey), asc(project.id));
  return rows.map(({ project: row, open, done }) => ({
    id: row.id,
    name: row.name,
    colorToken: row.colorToken,
    archivedAt: toInstant(row.archivedAt),
    taskCounts: { open, done },
  }));
}

/** Every project, archived ones too, deleted ones not. */
export const listProjects = (scope: UserScope): Promise<Project[]> => select(scope);

export async function findProject(scope: UserScope, id: string): Promise<Project | undefined> {
  const [found] = await select(scope, eq(project.id, id));
  return found;
}

/** Adds a project at the end, or finds the one an earlier try with this id made. */
export async function createProject(
  scope: UserScope,
  input: NewProject,
): Promise<Created<Project>> {
  await lockLists(scope);
  const sortKey = await keyAtEnd(scope, project);
  const [row] = await guardedWrite(Object.keys(input), () =>
    scope.tx
      .insert(project)
      .values({ ...input, userId: scope.userId, sortKey })
      .onConflictDoNothing({ target: project.id })
      .returning(),
  );
  const found = await findProject(scope, input.id);
  if (row && found) return { row: found, created: true };
  return alreadyCreated(found);
}

/** The key right after another project, or before all of them (`null`). */
async function placeAfter(scope: UserScope, id: string, after: string | null): Promise<string> {
  await lockLists(scope);
  if (after === null) return keyAtStart(scope, project, id);
  const [anchor] = await scope.tx
    .select()
    .from(project)
    .where(and(mine(scope, after), ne(project.id, id)));
  if (!anchor) throw refused('after', 'must be another of your projects');
  return keyAfter(scope, project, id, anchor.sortKey);
}

/** Applies the changes; `undefined` if there's no such project. Its tasks stay as they are. */
export async function updateProject(
  scope: UserScope,
  id: string,
  { archived, after, ...fields }: ProjectChanges,
  now: Date,
): Promise<Project | undefined> {
  const set = {
    ...fields,
    ...(after !== undefined && { sortKey: await placeAfter(scope, id, after) }),
    ...(archived !== undefined && {
      // Archived twice, the first time stays.
      archivedAt: archived
        ? sql`coalesce(${project.archivedAt}, ${now.toISOString()}::timestamptz)`
        : null,
    }),
  };
  if (Object.keys(set).length > 0) {
    await guardedWrite(['name'], () => scope.tx.update(project).set(set).where(mine(scope, id)));
  }
  return findProject(scope, id);
}
