// Whether the visible days have nothing on them, and the words that say so.

import type { IanaZone, ISODate, Occurrence } from '@tasks/core';
import type { CalendarView } from './dates.ts';
import { toSegments } from './segments.ts';

/**
 * "No classes today", or `null` when something is drawn on one of `days`. It asks
 * what the grid would draw, not which dates the classes have: one that began last
 * night and runs past midnight is on today's column too. A cancelled class still
 * counts, since its stripes are there to see.
 */
export function emptyNotice(
  occurrences: readonly Occurrence[],
  {
    days,
    view,
    today,
    zone,
  }: { days: ISODate[]; view: CalendarView; today: ISODate; zone: IanaZone },
): string | null {
  if (toSegments(occurrences, days, zone).length > 0) return null;
  if (view === 'week') return 'No classes this week';
  return days[0] === today ? 'No classes today' : 'No classes this day';
}
