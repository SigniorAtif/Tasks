// What the occurrence sheet offers. Tapping a class opens a sheet for that one
// occurrence; which buttons it shows depends on the occurrence's state (with
// any queued change already applied, model/queued.ts) and its group's
// attendance setting. Kept apart from React, so the rules are tested in Node.

import type { CancelChange, CancelReason, ISODate, Occurrence, ScheduleGroup } from '@tasks/core';
import { quip } from '../../lib/quips.ts';
import { reasonLabel } from './format.ts';

/** A button that cancels the occurrence, or changes the reason it was cancelled for. */
export interface CancelButton {
  /** The first word, which never changes, so the right one is found at 8 am without reading. */
  word: 'Prof' | 'Me' | 'Not today';
  /** The small line under the word: the day's quip (lib/quips.ts). `null` under Not today. */
  line: string | null;
  /** The body of the `PATCH` the button sends. */
  change: CancelChange;
}

/** What the sheet shows for one occurrence; an empty list shows nothing. */
export interface SheetActions {
  /** How the occurrence stands, in words, such as "I skipped". `null` while it's on. */
  state: string | null;
  /** Shown while the class is on. */
  cancel: CancelButton[];
  /** The `PATCH` body that takes the cancel back, while it's cancelled; else `null`. */
  restore: CancelChange | null;
  /** The reasons it could switch to, while cancelled in a group that tracks attendance. */
  changeReason: CancelButton[];
  /** Whether it can be moved: only while it's on. */
  move: boolean;
}

/** The `PATCH` body of Restore, and of Undo, which does exactly the same. */
export const RESTORE: CancelChange = { status: null, cancelReason: null };

const prof = (day: ISODate): CancelButton => ({
  word: 'Prof',
  line: quip('prof', day),
  change: { status: 'cancelled', cancelReason: 'not_held' },
});
const me = (day: ISODate): CancelButton => ({
  word: 'Me',
  line: quip('me', day),
  change: { status: 'cancelled', cancelReason: 'skipped' },
});
const NOT_TODAY: CancelButton = {
  word: 'Not today',
  line: null,
  change: { status: 'cancelled', cancelReason: null },
};

const NOTHING: SheetActions = {
  state: null,
  cancel: [],
  restore: null,
  changeReason: [],
  move: false,
};

/**
 * The actions for one occurrence. A saved reason is always shown as it was saved,
 * whatever the group's attendance setting is now; a cancel saved with no reason
 * reads "No reason given" in a group that tracks attendance, and is never guessed.
 * `day` is the user's day (`todayFor`): it picks the lines under Prof and Me,
 * and nothing else.
 */
export function sheetActions(
  occ: Pick<
    Occurrence,
    'status' | 'cancelReason' | 'cancelOrigin' | 'holidayLabel' | 'originalDate'
  >,
  group: Pick<ScheduleGroup, 'attendance'>,
  day: ISODate,
): SheetActions {
  // An extra has no original date to name it by; changing one arrives with extras in v0.3b.
  if (occ.originalDate === null) return NOTHING;

  if (occ.status !== 'cancelled') {
    return {
      ...NOTHING,
      cancel: group.attendance ? [prof(day), me(day)] : [NOT_TODAY],
      move: true,
    };
  }
  // A day off did it: only "it's on after all" makes sense, not another reason.
  if (occ.cancelOrigin === 'holiday') {
    return { ...NOTHING, state: dayOffInWords(occ), restore: RESTORE };
  }
  return {
    ...NOTHING,
    state: reasonInWords(occ.cancelReason, group.attendance),
    restore: RESTORE,
    changeReason: group.attendance
      ? [prof(day), me(day)].filter((b) => b.change.cancelReason !== occ.cancelReason)
      : [],
  };
}

/** "Holiday: Diwali" or "Away: Trip home". */
function dayOffInWords(occ: Pick<Occurrence, 'cancelReason' | 'holidayLabel'>): string {
  return `${occ.cancelReason === 'skipped' ? 'Away' : 'Holiday'}: ${occ.holidayLabel ?? ''}`;
}

function reasonInWords(reason: CancelReason | null, attendance: boolean): string {
  return reasonLabel(reason) ?? (attendance ? 'No reason given' : 'Cancelled');
}
