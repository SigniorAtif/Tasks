// One occurrence, named by its series and the date the rule generated
// (D-022). Occurrences aren't rows (D-021): changing one writes its override,
// and the answer is computed again by core's engine, the same way the
// calendar computes it.

import {
  type ISODate,
  isMoved,
  type ModifiedOverride,
  type Occurrence,
  type OccurrenceNote,
  occurrenceOn,
  occursOn,
  type ScheduleGroup,
  type Series,
} from '@tasks/core';
import type { UserScope } from '../db/user-scope.ts';
import { refused } from '../db/writes.ts';
import { recordStatus } from '../events/events.ts';
import { AppError } from '../http/errors.ts';
import { listDaysOffIn } from './days-off.ts';
import { groupOfSeries } from './groups.ts';
import { listOverridesOn, type OccurrenceChanges, setOverride } from './overrides.ts';
import { findChain, lockChain } from './series.ts';

/**
 * Cancels, restores, moves or puts back one occurrence, changes its cancel reason or
 * writes its note, and returns it as the calendar now shows it. `undefined` when there's
 * no such occurrence: the series doesn't exist, isn't this user's, or has nothing for
 * that date.
 */
export async function changeOccurrence(
  scope: UserScope,
  seriesId: string,
  originalDate: ISODate,
  change: OccurrenceChanges,
): Promise<Occurrence | undefined> {
  // Locked, so a split at the same moment can't take the date to another piece in between.
  const chain = await lockChain(scope, seriesId);
  const found = await findOccurrence(scope, chain, seriesId, originalDate);
  if (!found) return undefined;
  const { series, group, before, on } = found;
  const write = async (fields: Parameters<typeof setOverride>[3]) =>
    on(await setOverride(scope, series.id, originalDate, fields));

  if (change.move !== undefined) {
    return write(placement(change.move, { series, group, originalDate, now: on(before) }));
  }

  // A move after the group's last day is hidden: nothing to cancel, or to write on.
  const was = on(before);
  if (was === undefined) return undefined;
  if (change.note !== undefined) return write({ note: change.note });

  // Restore empties the fields, except on a day off: there it says "it's on", so the
  // day off can't cancel it again. Decided here, since a phone that made the change
  // offline may not know about the day off. (No day off reaches a moved one.)
  const restored = on(before && { ...before, status: null, cancelReason: null });
  const status = change.status ?? (restored?.cancelOrigin === 'holiday' ? 'scheduled' : null);
  const now = await write({ status, cancelReason: change.cancelReason ?? null });
  if (now) await recordStatus(scope, was, now);
  return now;
}

/** The whole note of one occurrence. `undefined` when there's no such occurrence. */
export async function noteOf(
  scope: UserScope,
  seriesId: string,
  originalDate: ISODate,
): Promise<OccurrenceNote | undefined> {
  const chain = await findChain(scope, seriesId);
  const found = await findOccurrence(scope, chain, seriesId, originalDate);
  if (found?.on(found.before) === undefined) return undefined;
  return { note: found.before?.note ?? null };
}

/** One occurrence: the series that has it, and what was said about it before. */
interface Found {
  series: Series;
  group: ScheduleGroup | undefined;
  before: ModifiedOverride | undefined;
  /** The occurrence as the calendar shows it with this override. */
  on: (override: ModifiedOverride | undefined) => Occurrence | undefined;
}

async function findOccurrence(
  scope: UserScope,
  chain: readonly [Series, ...Series[]] | undefined,
  seriesId: string,
  originalDate: ISODate,
): Promise<Found | undefined> {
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
  return {
    series,
    group,
    before: saidOf(series),
    on: (override) => occurrenceOn({ series, group, override, dayExceptions }, originalDate),
  };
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
    throw refused('move.date', "must be on or before the group's last day");
  }
  // Moved to where the timetable has it anyway: that's putting it back.
  const same = startTime === series.startTime && durationMin === series.durationMin;
  if (hasSlot && date === originalDate && same) return NOT_PLACED;
  return { newDate: date, newStartTime: startTime, durationMin };
}
