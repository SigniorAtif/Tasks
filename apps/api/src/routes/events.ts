// `POST /api/v1/events`: the app was opened, or a class on the calendar looks wrong. The
// server counts cancels, restores, swaps and days off by itself (events/events.ts).

import { createEventSchema, paths } from '@tasks/core';
import type { Hono } from 'hono';
import { recordFromPhone } from '../events/events.ts';
import type { AppEnv } from '../http/context.ts';
import { jsonBody } from '../http/json-body.ts';

export function eventRoutes(app: Hono<AppEnv>): void {
  app.post(paths.events, async (c) => {
    const event = await jsonBody(c, createEventSchema);
    await c.var.asUser((scope) => recordFromPhone(scope, event));
    return c.body(null, 204);
  });
}
