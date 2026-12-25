// The `day_exception` table: holidays and "I'm away" days (D-026, ADR v0.3b). They only
// ever cancel what nothing was said about; the rule is core's (expand.ts).

import {
  type createDaysOffSchema,
  type DateWindow,
  type DayException,
  type DaysOffEffect,
  daysOf,
  daysOffEffect,
  type daysOffPreviewSchema,
  type ISODate,
} from '@tasks/core';
import { and, asc, between, eq, sql } from 'drizzle-orm';
import type { z } from 'zod';
import { dayException } from '../db/schema.ts';
import type { UserScope } from '../db/user-scope.ts';
import { recordEvent } from '../events/events.ts';
import { listGroups } from './groups.ts';
import { listOverridesIn } from './overrides.ts';
import { toDayOff } from './rows.ts';
import { listSeries } from './series.ts';

/** Validated bodies: a batch to save, and one to weigh first. */
export type NewDaysOff = z.output<typeof createDaysOffSchema>;
export type DaysOffQuestion = z.output<typeof daysOffPreviewSchema>;

/** Every day off, by day. */
export async function listDaysOff(scope: UserScope): Promise<DayException[]> {
  const rows = await scope.tx
    .select()
    .from(dayException)
    .where(eq(dayException.userId, scope.userId))
    // The id last: when two of a kind share a day, the older one's label shows, always.
    .orderBy(asc(dayException.day), asc(dayException.id));
  return rows.map(toDayOff);
}

/** The days off in the window. */
export async function listDaysOffIn(scope: UserScope, window: DateWindow): Promise<DayException[]> {
  const rows = await scope.tx
    .select()
    .from(dayException)
    .where(
      and(eq(dayException.userId, scope.userId), between(dayException.day, window.from, window.to)),
    )
    .orderBy(asc(dayException.day), asc(dayException.id));
  return rows.map(toDayOff);
}

/** What saving these days off would do. */
export async function previewDaysOff(
  scope: UserScope,
  { from, to, effect, batchId }: DaysOffQuestion,
): Promise<DaysOffEffect> {
  const window = { from, to };
  const input = {
    groups: await listGroups(scope),
    series: await listSeries(scope),
    overrides: await listOverridesIn(scope, window),
    dayExceptions: (await listDaysOffIn(scope, window)).filter((d) => d.batchId !== batchId),
  };
  const days = daysOf(window).map((day) => ({ id: day, day, effect, label: '', batchId: '' }));
  return daysOffEffect(input, days, window);
}

/**
 * Saves the batch, one row per day. The same `batchId` again replaces what it had: a
 * retry changes nothing, and one with corrected dates after a lost answer isn't ignored.
 */
export async function saveDaysOff(
  scope: UserScope,
  { batchId, from, to, effect, label }: NewDaysOff,
): Promise<DayException[]> {
  // One save of a batch at a time: a second Save while the first is under way waits here,
  // so its delete sees the first one's rows.
  await scope.tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${batchId}, 0))`);
  const replaced = await scope.tx
    .delete(dayException)
    .where(inBatch(scope, batchId))
    .returning({ id: dayException.id });
  const rows = await scope.tx
    .insert(dayException)
    .values(
      daysOf({ from, to }).map((day) => ({ userId: scope.userId, batchId, day, effect, label })),
    )
    .returning();
  if (replaced.length === 0) {
    await recordEvent(scope, 'days_off', { effect, days: rows.length });
  }
  return rows.map(toDayOff);
}

/** Removes a batch, or one `day` of it. False when there was nothing to remove. */
export async function deleteDaysOff(
  scope: UserScope,
  batchId: string,
  day?: ISODate,
): Promise<boolean> {
  const gone = await scope.tx
    .delete(dayException)
    .where(and(inBatch(scope, batchId), day === undefined ? undefined : eq(dayException.day, day)))
    .returning({ id: dayException.id });
  return gone.length > 0;
}

const inBatch = (scope: UserScope, batchId: string) =>
  and(eq(dayException.userId, scope.userId), eq(dayException.batchId, batchId));
