// Moves: occurrences the user placed on a day and time of their own (ADR v0.3b).

import type { ISODate, ModifiedOverride, OccurrenceOverride, ScheduleGroup } from '../types.ts';

/** Whether the user placed this one: it stays there, whatever its series does later. */
export const isMoved = (o: ModifiedOverride): boolean =>
  o.newDate !== null || o.newStartTime !== null;

/** The day the override's occurrence shows on. */
export const shownOn = (o: OccurrenceOverride): ISODate =>
  o.kind === 'extra' ? o.newDate : (o.newDate ?? o.originalDate);

/**
 * Whether a move or an extra shows. Only the group's last day hides one; its series'
 * dates and timing don't.
 */
export const placedShows = (
  o: OccurrenceOverride,
  group: Pick<ScheduleGroup, 'untilDate'> | undefined,
): boolean => {
  const lastDay = group?.untilDate ?? null;
  return lastDay === null || shownOn(o) <= lastDay;
};
