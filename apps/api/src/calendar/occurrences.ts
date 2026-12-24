// One occurrence, named by its series and the date the rule generated
// (D-022). Occurrences aren't rows (D-021): changing one writes its override,
// and the answer is computed again by core's engine, the same way the
// calendar computes it.

import { chainOf, type ISODate, type Occurrence, occurrenceOn, occursOn } from '@tasks/core';
import type { UserScope } from '../db/user-scope.ts';
import { groupOfSeries } from './groups.ts';
import { type OccurrenceChanges, setCancellation } from './overrides.ts';
import { findSeries, listSeries } from './series.ts';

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
  const named = await findSeries(scope, seriesId);
  if (!named) return undefined;
  const group = await groupOfSeries(scope, named);
  // A change made offline can name the piece that had this date before a split: the
  // piece that has it now takes it. Every piece is in the same group.
  const series = occursOn(named, originalDate, group)
    ? named
    : chainOf(await listSeries(scope), seriesId)?.find((s) => occursOn(s, originalDate, group));
  if (!series) return undefined;

  const override = await setCancellation(scope, series.id, originalDate, change);
  // Holidays and days off (`day_exception`) arrive in v0.3b, as in the calendar route.
  return occurrenceOn({ series, group, override, dayExceptions: [] }, originalDate);
}
