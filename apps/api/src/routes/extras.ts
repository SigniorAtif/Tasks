// `/api/v1/extras`: add, cancel, restore and remove extra classes, and their notes.

import { createExtraSchema, paths, updateExtraSchema } from '@tasks/core';
import type { Hono } from 'hono';
import { changeExtra, deleteExtra, noteOfExtra, saveExtra } from '../calendar/extras.ts';
import type { AppEnv } from '../http/context.ts';
import { jsonBody } from '../http/json-body.ts';
import { noSuchRow, rowId } from '../http/row-id.ts';

export function extrasRoutes(app: Hono<AppEnv>): void {
  const one = `${paths.extras}/:id` as const;

  app.post(paths.extras, async (c) => {
    const input = await jsonBody(c, createExtraSchema);
    return c.json(await c.var.asUser((scope) => saveExtra(scope, input)), 201);
  });

  app.patch(one, async (c) => {
    const id = rowId(c.req.param('id'), 'extra class');
    const change = await jsonBody(c, updateExtraSchema);
    const occurrence = await c.var.asUser((scope) => changeExtra(scope, id, change));
    if (!occurrence) throw noSuchRow('extra class');
    return c.json(occurrence);
  });

  app.get(`${one}/note`, async (c) => {
    const id = rowId(c.req.param('id'), 'extra class');
    const note = await c.var.asUser((scope) => noteOfExtra(scope, id));
    if (!note) throw noSuchRow('extra class');
    return c.json(note);
  });

  app.delete(one, async (c) => {
    const id = rowId(c.req.param('id'), 'extra class');
    if (!(await c.var.asUser((scope) => deleteExtra(scope, id)))) throw noSuchRow('extra class');
    return c.body(null, 204);
  });
}
