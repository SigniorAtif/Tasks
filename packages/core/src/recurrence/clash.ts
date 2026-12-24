// Clashes: two occurrences of different classes that overlap in time (D-029, ADR v0.3b).
// Expand first, then sweep: sort by start, walk through once, and keep only the
// occurrences that haven't ended yet to compare with.

import { Temporal } from 'temporal-polyfill';
import type { DateWindow, ISODate, Occurrence, Series } from '../types.ts';
import { chainsOf } from './chain.ts';

/** How far ahead a clash is looked for: about a semester (ADR v0.3b). */
const CLASH_WEEKS = 16;

/** One class overlapping another, however many times it happens. */
export interface Clash {
  /** The class that was asked about, at the first overlap. */
  occurrence: Occurrence;
  /** The other one, at the same moment. */
  other: Occurrence;
  /** How many times they overlap in the window. */
  count: number;
}

/** The days to look for clashes in: 16 weeks from its first day, or from today once it has begun. */
export function clashWindow(firstDay: ISODate, today: ISODate): DateWindow {
  const from = firstDay > today ? firstDay : today;
  const to = Temporal.PlainDate.from(from).add({ weeks: CLASH_WEEKS }).subtract({ days: 1 });
  return { from, to: to.toString() };
}

/**
 * What the classes in `asked` (series ids) overlap, first overlap first. Cancelled
 * occurrences don't count, back-to-back ones don't overlap, and a class whose timing
 * changed never clashes with itself: `series` says which rows are one class. `since`:
 * only overlaps that begin on that day or later, for occurrences expanded from the day
 * before, whose late evening can run into it.
 */
export function findClashes(
  occurrences: readonly Occurrence[],
  asked: ReadonlySet<string>,
  series: readonly Pick<Series, 'id' | 'previousSeriesId'>[],
  since?: ISODate,
): Clash[] {
  const classOf = new Map<string, string>();
  for (const chain of chainsOf(series)) for (const s of chain) classOf.set(s.id, chain[0].id);
  const classId = (o: Occurrence) => classOf.get(o.seriesId) ?? o.seriesId;

  const happening = occurrences
    .filter((o) => o.status === 'scheduled')
    // Instants are all written the same way, in UTC, so text order is time order.
    .sort((a, b) => (a.start === b.start ? (a.key < b.key ? -1 : 1) : a.start < b.start ? -1 : 1));

  const clashes = new Map<string, Clash>();
  let open: Occurrence[] = [];
  for (const next of happening) {
    open = open.filter((earlier) => earlier.end > next.start);
    if (since !== undefined && next.date < since) {
      open.push(next);
      continue;
    }
    for (const earlier of open) {
      // Something that lasts no time at all, or the same class, isn't an overlap.
      if (next.end === next.start || classId(earlier) === classId(next)) continue;
      const askedFirst = asked.has(next.seriesId) && !asked.has(earlier.seriesId);
      if (!askedFirst && !asked.has(earlier.seriesId)) continue;
      const [occurrence, other] = askedFirst ? [next, earlier] : [earlier, next];
      // One entry for the two classes, whichever of them starts first on a given day.
      const pair = [classId(occurrence), classId(other)].sort().join(' ');
      const known = clashes.get(pair);
      if (known) known.count += 1;
      else clashes.set(pair, { occurrence, other, count: 1 });
    }
    open.push(next);
  }
  return [...clashes.values()];
}
