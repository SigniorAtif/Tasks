// Extra classes (ADR v0.3b): one more than the timetable has, such as a make-up lecture on
// Saturday. Each is a row of `occurrence_override` with a date of its own.

import {
  type createExtraSchema,
  type ExtraOverride,
  extraOccurrence,
  type Occurrence,
  type OccurrenceNote,
  type updateExtraSchema,
} from '@tasks/core';
import { and, eq } from 'drizzle-orm';
import type { z } from 'zod';
import { occurrenceOverride } from '../db/schema.ts';
import type { UserScope } from '../db/user-scope.ts';
import { idTaken, refused } from '../db/writes.ts';
import { recordStatus } from '../events/events.ts';
import { groupOfSeries } from './groups.ts';
import { type OverrideRow, toOverride } from './rows.ts';
import { findSeries, lockChain } from './series.ts';

export type NewExtra = z.output<typeof createExtraSchema>;
export type ExtraChanges = z.output<typeof updateExtraSchema>;

const mine = (scope: UserScope, id: string) =>
  and(
    eq(occurrenceOverride.userId, scope.userId),
    eq(occurrenceOverride.id, id),
    eq(occurrenceOverride.kind, 'extra'),
  );

/**
 * Adds the extra, or puts the one with this id where the request says: a retry after a lost
 * answer adds no second one, and one with a corrected date isn't ignored.
 */
export async function saveExtra(
  scope: UserScope,
  { id, seriesId, date, startTime, durationMin, location }: NewExtra,
): Promise<Occurrence> {
  // Locked, so the piece it's hung on can't be taken away in between.
  const chain = await lockChain(scope, seriesId);
  if (!chain) throw refused('seriesId', 'must be one of your classes');
  const group = await groupOfSeries(scope, chain[0]);
  if (group && group.untilDate !== null && date > group.untilDate) {
    throw refused('date', "must be on or before the group's last day");
  }
  const place = { seriesId, newDate: date, newStartTime: startTime, durationMin, location };
  const [added] = await scope.tx
    .insert(occurrenceOverride)
    .values({ id, userId: scope.userId, kind: 'extra', ...place })
    .onConflictDoNothing({ target: occurrenceOverride.id })
    .returning();
  const row = added ?? (await update(scope, id, place));
  if (!row) throw idTaken();
  return occurrenceOf(scope, row);
}

/** Cancels or restores the extra, or writes its note. `undefined` if there's no such extra. */
export async function changeExtra(
  scope: UserScope,
  id: string,
  change: ExtraChanges,
): Promise<Occurrence | undefined> {
  // Locked, so two cancels at once don't both find it on.
  const [before] = await scope.tx
    .select()
    .from(occurrenceOverride)
    .where(mine(scope, id))
    .for('update');
  const row = before && (await update(scope, id, change));
  if (!row) return undefined;
  const now = await occurrenceOf(scope, row);
  await recordStatus(scope, await occurrenceOf(scope, before), now);
  return now;
}

/** The extra's whole note. `undefined` if there's no such extra. */
export async function noteOfExtra(
  scope: UserScope,
  id: string,
): Promise<OccurrenceNote | undefined> {
  const [row] = await scope.tx
    .select({ note: occurrenceOverride.note })
    .from(occurrenceOverride)
    .where(mine(scope, id));
  return row;
}

/** Removes the extra for good. False when there was none. */
export async function deleteExtra(scope: UserScope, id: string): Promise<boolean> {
  const gone = await scope.tx
    .delete(occurrenceOverride)
    .where(mine(scope, id))
    .returning({ id: occurrenceOverride.id });
  return gone.length > 0;
}

async function update(
  scope: UserScope,
  id: string,
  changes: Partial<OverrideRow>,
): Promise<OverrideRow | undefined> {
  const [row] = await scope.tx
    .update(occurrenceOverride)
    .set(changes)
    .where(mine(scope, id))
    .returning();
  return row;
}

async function occurrenceOf(scope: UserScope, row: OverrideRow): Promise<Occurrence> {
  const series = await findSeries(scope, row.seriesId);
  // A foreign key ties the row to its series.
  if (!series) throw new Error(`extra ${row.id} has no series`);
  return extraOccurrence(series, toOverride(row) as ExtraOverride);
}
