// One occurrence, named by its series and the date the rule generated
// (D-022). Occurrences aren't rows (D-021): changing one writes its override,
// and the answer is computed again by core's engine, the same way the
// calendar computes it.

import {
  type ISODate,
  type ModifiedOverride,
  type Occurrence,
  occurrenceOn,
  occursOn,
} from '@tasks/core';
import type { UserScope } from '../db/user-scope.ts';
import { listDaysOffIn } from './days-off.ts';
import { groupOfSeries } from './groups.ts';
import { type OccurrenceChanges, setCancellation } from './overrides.ts';
import { lockChain } from './series.ts';

/**
 * Cancels, restores or changes the reason of one occurrence, and returns it as
 * the calendar now shows it. `undefined` when there's no such occurrence: the
 * series doesn't exist, isn't this user's, or never generates that date.
 */
export async function changeOccurrence(
  scope: UserScope,
  seriesId: string,
  originalDate: ISODate,
  change: OccurrenceChanges,
): Promise<Occurrence | undefined> {
  // Locked, so a split at the same moment can't take the date to another piece in between.
  const chain = await lockChain(scope, seriesId);
  if (!chain) return undefined;
  // Every piece is in the same group.
  const group = await groupOfSeries(scope, chain[0]);
  // A change made offline can name the piece that had this date before a split: the
  // piece that has it now takes it. The pieces never share a date.
  const series = chain.find((piece) => occursOn(piece, originalDate, group));
  if (!series) return undefined;

  const dayExceptions = await listDaysOffIn(scope, { from: originalDate, to: originalDate });
  const on = (override: ModifiedOverride | undefined) =>
    occurrenceOn({ series, group, override, dayExceptions }, originalDate);

  // Restore empties the fields, except on a day off: there it says "it's on", so the
  // day off can't cancel it again. Decided here, since a phone that made the change
  // offline may not know about the day off.
  const dayOff = on(undefined)?.cancelOrigin === 'holiday';
  const status = change.status ?? (dayOff ? 'scheduled' : null);
  return on(await setCancellation(scope, series.id, originalDate, { ...change, status }));
}
