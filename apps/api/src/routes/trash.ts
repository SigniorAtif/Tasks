// `/api/v1/trash`: "Recently deleted". Deleting and restoring are on the rows' own paths
// (routes/tasks.ts, routes/projects.ts).

import { paths } from '@tasks/core';
import type { Hono } from 'hono';
import type { AppEnv } from '../http/context.ts';
import { listTrash } from '../tasks/trash.ts';

export function trashRoute(app: Hono<AppEnv>, deps: { now: () => Date }): void {
  app.get(paths.trash, async (c) =>
    c.json(await c.var.asUser((scope) => listTrash(scope, deps.now()))),
  );
}
