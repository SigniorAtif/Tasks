// `/api/v1/days-off`: list, preview, save and remove holidays and "I'm away" days.

import {
  createDaysOffSchema,
  type DaysOffEffect,
  type DaysOffList,
  daysOffPreviewSchema,
  isoDateSchema,
  paths,
} from '@tasks/core';
import type { Hono } from 'hono';
import { deleteDaysOff, listDaysOff, previewDaysOff, saveDaysOff } from '../calendar/days-off.ts';
import type { AppEnv } from '../http/context.ts';
import { validationFailed } from '../http/errors.ts';
import { jsonBody } from '../http/json-body.ts';
import { noSuchRow, rowId } from '../http/row-id.ts';

export function daysOffRoutes(app: Hono<AppEnv>): void {
  const batch = `${paths.daysOff}/:batchId` as const;

  app.get(paths.daysOff, async (c) => {
    const body: DaysOffList = { daysOff: await c.var.asUser(listDaysOff) };
    return c.json(body);
  });

  // How many classes these days would cancel, and which ones stay on.
  app.get(`${paths.daysOff}/preview`, async (c) => {
    const query = daysOffPreviewSchema.safeParse(c.req.query());
    if (!query.success) throw validationFailed(query.error);
    const body: DaysOffEffect = await c.var.asUser((scope) => previewDaysOff(scope, query.data));
    return c.json(body);
  });

  app.post(paths.daysOff, async (c) => {
    const input = await jsonBody(c, createDaysOffSchema);
    const body: DaysOffList = { daysOff: await c.var.asUser((scope) => saveDaysOff(scope, input)) };
    return c.json(body, 201);
  });

  app.delete(batch, async (c) => {
    const id = rowId(c.req.param('batchId'), 'day off');
    if (!(await c.var.asUser((scope) => deleteDaysOff(scope, id)))) throw noSuchRow('day off');
    return c.body(null, 204);
  });

  app.delete(`${batch}/:day`, async (c) => {
    const id = rowId(c.req.param('batchId'), 'day off');
    const day = c.req.param('day');
    if (!isoDateSchema.safeParse(day).success) throw noSuchRow('day off');
    if (!(await c.var.asUser((scope) => deleteDaysOff(scope, id, day)))) throw noSuchRow('day off');
    return c.body(null, 204);
  });
}
