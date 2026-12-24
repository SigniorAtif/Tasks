// One occurrence, named by its series and the date the rule generated
// (D-022). Occurrences aren't rows (D-021): changing one writes its override,
// and the answer is computed again by core's engine, the same way the
// calendar computes it.

import {
  type ISODate,
  isMoved,
  type ModifiedOverride,
  type Occurrence,
  occurrenceOn,
  occursOn,
  type ScheduleGroup,
  type Series,
} from '@tasks/core';
import type { UserScope } from '../db/user-scope.ts';
import { AppError } from '../http/errors.ts';
import { listDaysOffIn } from './days-off.ts';
import { groupOfSeries } from './groups.ts';
import { listOverridesOn, type OccurrenceChanges, setOverride } from './overrides.ts';
import { lockChain } from './series.ts';

/**
 * Cancels, restores, moves or puts back one occurrence, or changes its cancel reason, and
 * returns it as the calendar now shows it. `undefined` when there's no such occurrence:
 * the series doesn't exist, isn't this user's, or has nothing for that date.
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
  const said = await listOverridesOn(
    scope,
    chain.map((piece) => piece.id),
    originalDate,
  );
  const saidOf = (piece: Series) => said.find((o) => o.seriesId === piece.id);
  // A move stays with its piece, also when the piece no longer has the date it came from.
  const has = (piece: Series) => {
    const o = saidOf(piece);
    return (o !== undefined && isMoved(o)) || occursOn(piece, originalDate, group);
  };
  // A change made offline can name the piece that had this date before a split: the
  // piece that has it now takes it. The pieces never share a date.
  const series = chain.find((piece) => piece.id === seriesId && has(piece)) ?? chain.find(has);
  if (!series) return undefined;

  const dayExceptions = await listDaysOffIn(scope, { from: originalDate, to: originalDate });
  const on = (override: ModifiedOverride | undefined) =>
    occurrenceOn({ series, group, override, dayExceptions }, originalDate);
  const before = saidOf(series);

  if (change.move !== undefined) {
    const placed = placement(change.move, { series, group, originalDate, now: on(before) });
    return on(await setOverride(scope, series.id, originalDate, placed));
  }

  // A move after the group's last day is hidden: nothing to cancel.
  if (on(before) === undefined) return undefined;
  // Restore empties the fields, except on a day off: there it says "it's on", so the
  // day off can't cancel it again. Decided here, since a phone that made the change
  // offline may not know about the day off. (No day off reaches a moved one.)
  const restored = on(before && { ...before, status: null, cancelReason: null });
  const status = change.status ?? (restored?.cancelOrigin === 'holiday' ? 'scheduled' : null);
  const cancelReason = change.cancelReason ?? null;
  return on(await setOverride(scope, series.id, originalDate, { status, cancelReason }));
}

const NOT_PLACED = { newDate: null, newStartTime: null, durationMin: null };

/** The fields a move sets, or empties to put the occurrence back. Throws when it can't. */
function placement(
  move: NonNullable<OccurrenceChanges['move']> | null,
  {
    series,
    group,
    originalDate,
    now,
  }: {
    series: Series;
    group: ScheduleGroup | undefined;
    originalDate: ISODate;
    now: Occurrence | undefined;
  },
): Pick<ModifiedOverride, 'newDate' | 'newStartTime' | 'durationMin'> {
  const hasSlot = occursOn(series, originalDate, group);
  if (move === null) {
    if (hasSlot) return NOT_PLACED;
    throw new AppError('conflict', {
      detail: "The class doesn't meet on the day it came from any more, so it can't go back.",
    });
  }
  if (now?.status === 'cancelled') {
    throw new AppError('conflict', { detail: 'Restore the class before you move it.' });
  }
  const { date, startTime, durationMin } = move;
  if (group && group.untilDate !== null && date > group.untilDate) {
    throw new AppError('validation_failed', {
      errors: [{ path: 'move.date', message: "must be on or before the group's last day" }],
    });
  }
  // Moved to where the timetable has it anyway: that's putting it back.
  const same = startTime === series.startTime && durationMin === series.durationMin;
  if (hasSlot && date === originalDate && same) return NOT_PLACED;
  return { newDate: date, newStartTime: startTime, durationMin };
}
