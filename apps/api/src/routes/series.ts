// `/api/v1/series`: list, create, read, change and delete series. Same shape
// and status codes as `/api/v1/groups` (routes/groups.ts).

import {
  type ClashList,
  createSeriesSchema,
  paths,
  type SeriesList,
  seriesImpactQuerySchema,
  updateSeriesSchema,
} from '@tasks/core';
import type { Hono } from 'hono';
import { seriesClashes } from '../calendar/clashes.ts';
import { seriesImpact } from '../calendar/impact.ts';
import {
  createSeries,
  deleteSeries,
  findSeries,
  listSeries,
  updateSeries,
} from '../calendar/series.ts';
import type { Database } from '../db/client.ts';
import type { AppEnv } from '../http/context.ts';
import { validationFailed } from '../http/errors.ts';
import { jsonBody } from '../http/json-body.ts';
import { noSuchRow, rowId } from '../http/row-id.ts';
import { getProfile, todayOf } from '../profile/profile.ts';

export function seriesRoutes(app: Hono<AppEnv>, deps: { db: Database; now: () => Date }): void {
  const one = `${paths.series}/:id` as const;

  app.get(paths.series, async (c) => {
    const body: SeriesList = { series: await c.var.asUser(listSeries) };
    return c.json(body);
  });

  app.post(paths.series, async (c) => {
    const input = await jsonBody(c, createSeriesSchema);
    // No zone sent: the series takes the user's. The profile isn't one of the
    // row-level-security tables (and tasks_app may not read it), so it's read
    // here, before the scoped transaction, the same way /me reads it.
    const tzid = input.tzid ?? (await getProfile(deps.db, c.get('user').id)).tzid;
    const { row, created } = await c.var.asUser((scope) => createSeries(scope, { ...input, tzid }));
    if (!created) return c.json(row, 200);
    c.header('Location', `${paths.series}/${row.id}`);
    return c.json(row, 201);
  });

  app.get(one, async (c) => {
    const id = rowId(c.req.param('id'), 'series');
    const found = await c.var.asUser((scope) => findSeries(scope, id));
    if (!found) throw noSuchRow('series');
    return c.json(found);
  });

  app.patch(one, async (c) => {
    const id = rowId(c.req.param('id'), 'series');
    const changes = await jsonBody(c, updateSeriesSchema);
    const today = await todayOf(deps.db, c.get('user').id, deps.now());
    const updated = await c.var.asUser((scope) => updateSeries(scope, id, changes, today));
    if (!updated) throw noSuchRow('series');
    return c.json(updated);
  });

  // What a new last day, first day, group or timing would hide: `?lastDay=`,
  // `?firstDay=`, `?groupId=`, `?from=`, `?byDay=MO,FR&interval=2`, all optional. And
  // whether Delete would lose anything.
  app.get(`${one}/impact`, async (c) => {
    const id = rowId(c.req.param('id'), 'series');
    const query = seriesImpactQuerySchema.safeParse(c.req.query());
    if (!query.success) throw validationFailed(query.error);
    const today = await todayOf(deps.db, c.get('user').id, deps.now());
    const impact = await c.var.asUser((scope) => seriesImpact(scope, id, query.data, today));
    if (!impact) throw noSuchRow('series');
    return c.json(impact);
  });

  // What the class overlaps in the weeks ahead. Asked after a save, which it never stops.
  app.get(`${one}/clashes`, async (c) => {
    const id = rowId(c.req.param('id'), 'series');
    const today = await todayOf(deps.db, c.get('user').id, deps.now());
    const clashes = await c.var.asUser((scope) => seriesClashes(scope, id, today));
    if (!clashes) throw noSuchRow('series');
    const body: ClashList = { clashes };
    return c.json(body);
  });

  app.delete(one, async (c) => {
    const id = rowId(c.req.param('id'), 'series');
    const deleted = await c.var.asUser((scope) => deleteSeries(scope, id));
    if (!deleted) throw noSuchRow('series');
    return c.body(null, 204);
  });
}
