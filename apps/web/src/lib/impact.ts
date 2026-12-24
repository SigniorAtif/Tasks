// What a change to a group or series would hide, for their forms: the server's
// count (`GET .../impact`, which sees every date, where the phone holds only the
// weeks it has loaded) and the sentences a form shows before saving. The same
// read says whether Delete would lose anything (`useHasHistory`).

import { queryOptions, skipToken, useQuery } from '@tanstack/react-query';
import type { Impact, ISODate, SeriesImpact, SeriesImpactQuery } from '@tasks/core';
import { dateLabel, halfTyped } from '../calendar/model/format.ts';
import { apiGet } from './api.ts';
import { useQueuedChanges } from './use-queued-changes.ts';

/**
 * What the change in `ask` would hide in the row at `rowPath` (`/api/v1/groups/<id>`,
 * asked only about a `lastDay` and answered with an `Impact`, or `/api/v1/series/<id>`,
 * with a `SeriesImpact`). Without both, or while a year is half typed, it asks
 * nothing. An empty `ask` asks about no change: only `hasHistory` matters then. Not kept for offline (persist.ts): a form asks again each time it opens.
 */
export function impactQuery<T extends Impact = Impact>(
  rowPath: string | null,
  ask: SeriesImpactQuery | undefined,
) {
  return queryOptions({
    queryKey: ['impact', rowPath, ask],
    // Dropped as soon as no form shows it: a count from an earlier visit could
    // be out of date (a new cancel, another last day) and flash before the refetch.
    gcTime: 0,
    queryFn:
      rowPath === null || ask === undefined || [ask.lastDay, ask.firstDay, ask.from].some(halfTyped)
        ? skipToken
        : ({ signal }) => {
            // String() writes the days as `MO,FR`, the way the query string has them.
            const search = Object.entries(ask).map(([key, value]) => [key, String(value)]);
            return apiGet<T>(`${rowPath}/impact?${new URLSearchParams(search)}`, { signal });
          },
  });
}

/**
 * The last day worth asking about: `typed`, when there is one and it isn't the `saved`
 * one. Clearing it hides nothing.
 */
export const newLastDay = (
  typed: ISODate | null | undefined,
  saved: ISODate | null | undefined,
): ISODate | undefined => (typed && typed !== saved ? typed : undefined);

/**
 * Whether a change to one of these classes still waits on the phone, where the server
 * can't count it. Without the ids, any waiting change might be one.
 */
export const hasWaitingChange = (
  queued: readonly { seriesId: string }[],
  seriesIds: readonly string[] | undefined,
): boolean => queued.some((q) => seriesIds === undefined || seriesIds.includes(q.seriesId));

/** "3 changes after 27 Nov 2026 will stop showing. A later date brings them back." */
function warning(count: number, where: string, undo: string): string | undefined {
  if (count === 0) return undefined;
  const changes = count === 1 ? '1 change' : `${count} changes`;
  const them = count === 1 ? 'it' : 'them';
  return `${changes} ${where} will stop showing. ${undo} brings ${them} back.`;
}

/** "3 changes after 27 Nov 2026 will stop showing…", or nothing when it hides none. */
export function hiddenChangesWarning(changesAfter: number, lastDay: ISODate): string | undefined {
  return warning(changesAfter, `after ${dateLabel(lastDay)}`, 'A later date');
}

/** A series form's warnings, each under the field it's about. */
export interface SeriesChangeWarnings {
  firstDay?: string | undefined;
  lastDay?: string | undefined;
  timing?: string | undefined;
  group?: string | undefined;
}

/**
 * The warning for each part of `ask` that hides something. When the edit makes the
 * class happen `once`, that's a single warning, under its only date.
 */
export function seriesChangeWarnings(
  impact: SeriesImpact,
  ask: SeriesImpactQuery,
  once = false,
): SeriesChangeWarnings {
  const { firstDay, lastDay, byDay, groupId } = ask;
  const warnings: SeriesChangeWarnings = {};
  if (groupId !== undefined) {
    warnings.group = warning(
      impact.changesAfterGroup,
      "after this group's last day",
      'The old group',
    );
  }
  if (once) {
    const { changesBefore, changesAfter, changesOffTiming } = impact;
    warnings.firstDay = warning(
      changesBefore + changesAfter + changesOffTiming,
      'on other days',
      'Undoing this edit',
    );
    return warnings;
  }
  if (firstDay !== undefined) {
    const lines = [
      warning(impact.changesBefore, `before ${dateLabel(firstDay)}`, 'An earlier date'),
    ];
    // Every 2 weeks counts from the first day's week, so a new first day alone can
    // move the class off a change's week. With a new timing, its own warning says so.
    if (byDay === undefined) {
      lines.push(
        warning(impact.changesOffTiming, 'in weeks the class no longer meets', 'The old first day'),
      );
    }
    warnings.firstDay = lines.filter(Boolean).join(' ') || undefined;
  }
  if (lastDay !== undefined) warnings.lastDay = hiddenChangesWarning(impact.changesAfter, lastDay);
  if (byDay !== undefined) {
    warnings.timing = warning(
      impact.changesOffTiming,
      "on days the new timing doesn't produce",
      'The old timing',
    );
  }
  return warnings;
}

/**
 * The warning for a last day a form is about to save: `lastDay` as typed (or
 * Archive's day; '' or `undefined` for none) and `saved`, the row's own ('' for
 * none). Asks only about a saved row, and only once the date differs from its own.
 */
export function useHiddenChangesWarning(
  rowPath: string | null,
  lastDay: string | undefined,
  saved: string,
): string | undefined {
  const asking = newLastDay(lastDay, saved);
  const { data } = useQuery(
    impactQuery(rowPath, asking === undefined ? undefined : { lastDay: asking }),
  );
  if (data === undefined || asking === undefined) return undefined;
  return hiddenChangesWarning(data.changesAfter, asking);
}

/**
 * Whether deleting the saved row at `rowPath` would lose anything: what the server knows
 * (`Impact.hasHistory`), or a change to one of its classes, `seriesIds`, that still waits
 * here. `undefined` until the answer is in, and if it never comes.
 */
export function useHasHistory(
  rowPath: string | null,
  seriesIds: readonly string[] | undefined,
): boolean | undefined {
  const waiting = hasWaitingChange(useQueuedChanges(), seriesIds);
  const { data } = useQuery(impactQuery(rowPath, {}));
  return waiting || data?.hasHistory;
}

/** The series form's warnings for `ask`, what its edit would change (`undefined`: nothing). */
export function useSeriesChangeWarnings(
  rowPath: string | null,
  ask: SeriesImpactQuery | undefined,
  once: boolean,
): SeriesChangeWarnings {
  const { data } = useQuery(impactQuery<SeriesImpact>(rowPath, ask));
  if (data === undefined || ask === undefined) return {};
  return seriesChangeWarnings(data, ask, once);
}
