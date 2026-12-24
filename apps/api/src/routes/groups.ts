// `/api/v1/groups`: list, create, read, change and delete schedule groups.
// Behind `requireSession` and `userScope` (see app.ts), so `c.var.asUser`
// runs each request's queries as the signed-in user. The status codes are
// described once, in the comment block of `packages/core/src/api.ts`.

import {
  createGroupSchema,
  type GroupList,
  impactQuerySchema,
  paths,
  type SwapPreview,
  swapGroupSchema,
  swapPreviewQuerySchema,
  updateGroupSchema,
} from '@tasks/core';
import type { Hono } from 'hono';
import {
  createGroup,
  deleteGroup,
  findGroup,
  listGroups,
  updateGroup,
} from '../calendar/groups.ts';
import { groupImpact } from '../calendar/impact.ts';
import { previewSwap, swapGroup } from '../calendar/swap.ts';
import type { Database } from '../db/client.ts';
import type { AppEnv } from '../http/context.ts';
import { validationFailed } from '../http/errors.ts';
import { jsonBody } from '../http/json-body.ts';
import { noSuchRow, rowId } from '../http/row-id.ts';
import { todayOf } from '../profile/profile.ts';

export function groupsRoutes(app: Hono<AppEnv>, deps: { db: Database; now: () => Date }): void {
  const one = `${paths.groups}/:id` as const;

  app.get(paths.groups, async (c) => {
    const body: GroupList = { groups: await c.var.asUser(listGroups) };
    return c.json(body);
  });

  app.post(paths.groups, async (c) => {
    const input = await jsonBody(c, createGroupSchema);
    const { row, created } = await c.var.asUser((scope) => createGroup(scope, input));
    // 201 + where the new row lives; a repeat of the same create is a plain 200.
    if (!created) return c.json(row, 200);
    c.header('Location', `${paths.groups}/${row.id}`);
    return c.json(row, 201);
  });

  app.get(one, async (c) => {
    const id = rowId(c.req.param('id'), 'group');
    const group = await c.var.asUser((scope) => findGroup(scope, id));
    if (!group) throw noSuchRow('group');
    return c.json(group);
  });

  app.patch(one, async (c) => {
    const id = rowId(c.req.param('id'), 'group');
    const changes = await jsonBody(c, updateGroupSchema);
    const group = await c.var.asUser((scope) => updateGroup(scope, id, changes));
    if (!group) throw noSuchRow('group');
    return c.json(group);
  });

  // What a new last day would hide (`?lastDay=YYYY-MM-DD`, optional), and whether
  // Delete would lose anything.
  app.get(`${one}/impact`, async (c) => {
    const id = rowId(c.req.param('id'), 'group');
    const query = impactQuerySchema.safeParse(c.req.query());
    if (!query.success) throw validationFailed(query.error);
    const today = await todayOf(deps.db, c.get('user').id, deps.now());
    const impact = await c.var.asUser((scope) => groupImpact(scope, id, query.data.lastDay, today));
    if (!impact) throw noSuchRow('group');
    return c.json(impact);
  });

  // What copying the group for the next semester would make, and what would overlap.
  app.get(`${one}/swap`, async (c) => {
    const id = rowId(c.req.param('id'), 'group');
    const query = swapPreviewQuerySchema.safeParse(c.req.query());
    if (!query.success) throw validationFailed(query.error);
    const { startsOn } = query.data;
    const today = await todayOf(deps.db, c.get('user').id, deps.now());
    const preview = await c.var.asUser((scope) => previewSwap(scope, id, startsOn, today));
    if (!preview) throw noSuchRow('group');
    const body: SwapPreview = preview;
    return c.json(body);
  });

  // Makes the copy, and answers like creating a group does.
  app.post(`${one}/swap`, async (c) => {
    const id = rowId(c.req.param('id'), 'group');
    const swap = await jsonBody(c, swapGroupSchema);
    const made = await c.var.asUser((scope) => swapGroup(scope, id, swap));
    if (!made) throw noSuchRow('group');
    if (!made.created) return c.json(made.row, 200);
    c.header('Location', `${paths.groups}/${made.row.id}`);
    return c.json(made.row, 201);
  });

  app.delete(one, async (c) => {
    const id = rowId(c.req.param('id'), 'group');
    const deleted = await c.var.asUser((scope) => deleteGroup(scope, id));
    if (!deleted) throw noSuchRow('group');
    return c.body(null, 204);
  });
}
