// `/api/v1/tasks`: list, add, change, delete and restore tasks. Behind `requireSession` and `userScope`
// (see app.ts). The status codes are described once, in `packages/core/src/api.ts`.

import {
  CLOSED_TASK_DAYS,
  createTaskSchema,
  daysBefore,
  localDateOf,
  paths,
  startOfDay,
  type TaskList,
  updateTaskSchema,
} from '@tasks/core';
import type { Hono } from 'hono';
import type { Database } from '../db/client.ts';
import type { AppEnv } from '../http/context.ts';
import { jsonBody } from '../http/json-body.ts';
import { noSuchRow, rowId } from '../http/row-id.ts';
import { getProfile } from '../profile/profile.ts';
import { createTask, listTasks, updateTask } from '../tasks/tasks.ts';
import { deleteTask, restoreTask } from '../tasks/trash.ts';

export function tasksRoutes(app: Hono<AppEnv>, deps: { db: Database; now: () => Date }): void {
  const one = `${paths.tasks}/:id` as const;

  app.get(paths.tasks, async (c) => {
    const { tzid, dayBoundary } = await getProfile(deps.db, c.get('user').id);
    const today = localDateOf(deps.now().getTime(), tzid, dayBoundary);
    const closedSince = startOfDay(daysBefore(today, CLOSED_TASK_DAYS), tzid, dayBoundary);
    const body: TaskList = {
      tasks: await c.var.asUser((scope) => listTasks(scope, new Date(closedSince))),
    };
    return c.json(body);
  });

  app.post(paths.tasks, async (c) => {
    const input = await jsonBody(c, createTaskSchema);
    const { row, created } = await c.var.asUser((scope) => createTask(scope, input));
    return c.json(row, created ? 201 : 200);
  });

  app.patch(one, async (c) => {
    const id = rowId(c.req.param('id'), 'task');
    const changes = await jsonBody(c, updateTaskSchema);
    const task = await c.var.asUser((scope) => updateTask(scope, id, changes, deps.now()));
    if (!task) throw noSuchRow('task');
    return c.json(task);
  });

  app.delete(one, async (c) => {
    const id = rowId(c.req.param('id'), 'task');
    const found = await c.var.asUser((scope) => deleteTask(scope, id, deps.now()));
    if (!found) throw noSuchRow('task');
    return c.body(null, 204);
  });

  app.post(`${one}/restore`, async (c) => {
    const id = rowId(c.req.param('id'), 'task');
    const task = await c.var.asUser((scope) => restoreTask(scope, id));
    if (!task) throw noSuchRow('task');
    return c.json(task);
  });
}
