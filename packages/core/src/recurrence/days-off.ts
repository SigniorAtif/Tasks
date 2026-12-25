// Days off (D-026, ADR v0.3b): a batch of whole days, and what adding it would do.

import { Temporal } from 'temporal-polyfill';
import type { DateWindow, DayException, ISODate, Occurrence } from '../types.ts';
import { dayOffHits, type ExpandInput, expand } from './expand.ts';

/** Every day of the range, both ends included. */
export function daysOf({ from, to }: DateWindow): ISODate[] {
  const first = Temporal.PlainDate.from(from);
  const count = first.until(to).days + 1;
  return Array.from({ length: Math.max(count, 0) }, (_, i) => first.add({ days: i }).toString());
}

/** What adding some days off would do. */
export interface DaysOffEffect {
  /** How many occurrences that are on now it cancels. */
  cancels: number;
  /**
   * The ones on those days that stay on, because they were put there by hand: moved,
   * extra, or restored on an earlier day off.
   */
  stays: Occurrence[];
}

/** What adding `days`, all of one kind, to what `input` already has would do. */
export function daysOffEffect(
  input: Omit<ExpandInput, 'window'>,
  days: readonly DayException[],
  window: DateWindow,
): DaysOffEffect {
  const before = expand({ ...input, window });
  const after = expand({ ...input, dayExceptions: [...input.dayExceptions, ...days], window });
  const wasOn = new Set(before.filter((o) => o.status === 'scheduled').map((o) => o.key));

  const groups = new Map(input.groups.map((g) => [g.id, g]));
  const effectOn = new Map(days.map((d) => [d.day, d.effect]));
  const stays = after.filter((o) => {
    const effect = effectOn.get(o.date);
    if (effect === undefined || o.status !== 'scheduled') return false;
    return dayOffHits(effect, o.groupId === null ? undefined : groups.get(o.groupId));
  });
  const cancels = after.filter((o) => o.status === 'cancelled' && wasOn.has(o.key)).length;
  return { cancels, stays };
}
