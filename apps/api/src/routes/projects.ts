// `/api/v1/projects`: list, add, change, delete and restore projects. Behind `requireSession` and `userScope`
// (see app.ts). The status codes are described once, in `packages/core/src/api.ts`.

import { createProjectSchema, type ProjectList, paths, updateProjectSchema } from '@tasks/core';
import type { Hono } from 'hono';
import type { AppEnv } from '../http/context.ts';
import { jsonBody } from '../http/json-body.ts';
import { noSuchRow, rowId } from '../http/row-id.ts';
import { createProject, listProjects, updateProject } from '../tasks/projects.ts';
import { deleteProject, restoreProject } from '../tasks/trash.ts';

export function projectsRoutes(app: Hono<AppEnv>, deps: { now: () => Date }): void {
  app.get(paths.projects, async (c) => {
    const body: ProjectList = { projects: await c.var.asUser(listProjects) };
    return c.json(body);
  });

  app.post(paths.projects, async (c) => {
    const input = await jsonBody(c, createProjectSchema);
    const { row, created } = await c.var.asUser((scope) => createProject(scope, input));
    return c.json(row, created ? 201 : 200);
  });

  app.patch(`${paths.projects}/:id`, async (c) => {
    const id = rowId(c.req.param('id'), 'project');
    const changes = await jsonBody(c, updateProjectSchema);
    const project = await c.var.asUser((scope) => updateProject(scope, id, changes, deps.now()));
    if (!project) throw noSuchRow('project');
    return c.json(project);
  });

  app.delete(`${paths.projects}/:id`, async (c) => {
    const id = rowId(c.req.param('id'), 'project');
    const found = await c.var.asUser((scope) => deleteProject(scope, id, deps.now()));
    if (!found) throw noSuchRow('project');
    return c.body(null, 204);
  });

  app.post(`${paths.projects}/:id/restore`, async (c) => {
    const id = rowId(c.req.param('id'), 'project');
    const project = await c.var.asUser((scope) => restoreProject(scope, id));
    if (!project) throw noSuchRow('project');
    return c.json(project);
  });
}
