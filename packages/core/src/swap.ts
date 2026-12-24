// "Start next semester": a group copied into a new one whose classes all begin on one
// day (ADR v0.3b). Pure: it says what to create, and the API does it in one transaction.

import { chainsOf, lastPiece } from './recurrence/chain.ts';
import type { ISODate, Series } from './types.ts';

/**
 * The next name in a numbered row: `Classes · Sem 3` → `Classes · Sem 4`. The last number
 * counts, so `2026 · Sem 3` keeps its year. A name with no number starts one.
 */
export function nextGroupName(name: string): string {
  const match = /^(.*?)(\d+)(\D*)$/s.exec(name);
  if (!match) return `${name} 2`;
  const [, before = '', number = '', after = ''] = match;
  // As text, "09" would lose its zero: pad to the length it had.
  return `${before}${String(Number(number) + 1).padStart(number.length, '0')}${after}`;
}

/**
 * The classes a swap copies: each as it is now, so one whose timing changed counts once,
 * with its last timing. One-offs stay behind: they happened, or they belong to the old
 * semester.
 */
export function seriesToCopy(inGroup: readonly Series[]): Series[] {
  return chainsOf(inGroup)
    .map(lastPiece)
    .filter((s) => s.rule.freq !== 'once');
}

/** A class as it begins again in the new group: same title, room and timing, no last day, no past. */
export function copiedSeries(
  series: Series,
  into: { id: string; groupId: string; startsOn: ISODate },
): Series {
  return {
    ...series,
    id: into.id,
    groupId: into.groupId,
    startDate: into.startsOn,
    untilDate: null,
    previousSeriesId: null,
  };
}
