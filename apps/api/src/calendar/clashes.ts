// What a class overlaps in the weeks ahead (ADR v0.3b). The phone can't work this out
// itself: it holds only the weeks it has loaded, and a class that starts in January
// clashes in January.

import {
  type Clash,
  chainOf,
  clashWindow,
  type DateWindow,
  dayBefore,
  expand,
  findClashes,
  type ISODate,
  type ScheduleGroup,
  type Series,
} from '@tasks/core';
import type { UserScope } from '../db/user-scope.ts';
import { listDaysOffIn } from './days-off.ts';
import { listGroups } from './groups.ts';
import { listOverridesIn } from './overrides.ts';
import { listSeries } from './series.ts';

/** The clashes inside `window` of the series named in `asked` with the rest of `series`. */
export async function clashesIn(
  scope: UserScope,
  window: DateWindow,
  asked: readonly string[],
  { groups, series }: { groups: ScheduleGroup[]; series: Series[] },
): Promise<Clash[]> {
  // From the evening before: a class that runs past midnight reaches into the first day.
  const wider = { from: dayBefore(window.from), to: window.to };
  const overrides = await listOverridesIn(scope, wider);
  const dayExceptions = await listDaysOffIn(scope, wider);
  const occurrences = expand({ groups, series, overrides, dayExceptions, window: wider });
  return findClashes(occurrences, new Set(asked), series, window.from);
}

/** What the class `id` overlaps in the 16 weeks ahead; `undefined` if there's no such series. */
export async function seriesClashes(
  scope: UserScope,
  id: string,
  today: ISODate,
): Promise<Clash[] | undefined> {
  const series = await listSeries(scope);
  const chain = chainOf(series, id);
  if (!chain) return undefined;
  const asked = chain.map((piece) => piece.id);
  const window = clashWindow(chain[0].startDate, today);
  return clashesIn(scope, window, asked, { groups: await listGroups(scope), series });
}
