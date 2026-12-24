import { Link } from '@tanstack/react-router';
import type { ISODate, ScheduleGroup, Series } from '@tasks/core';
import { groupColor } from '../calendar/model/palette.ts';
import { seriesSections, seriesSummary } from './series-list.ts';

/**
 * Classes as rows that open their form: the ones still to come, then the ended
 * ones folded away under a line that says how many. `group` is the group they're
 * all in, or `undefined` for the classes in no group.
 */
export function SeriesList({
  series,
  group,
  today,
}: {
  series: readonly Series[];
  group: ScheduleGroup | undefined;
  /** The user's day (`todayFor`): what counts as ended. */
  today: ISODate;
}) {
  const { running, ended } = seriesSections(series, today, group);
  return (
    <div className="flex flex-col gap-3">
      {running.length > 0 && <SeriesRows series={running} group={group} today={today} />}
      {ended.length > 0 && (
        <details>
          <summary className="cursor-pointer rounded px-1 text-sm font-medium text-slate-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 dark:text-slate-400">
            {ended.length} ended
          </summary>
          <div className="mt-2">
            <SeriesRows series={ended} group={group} today={today} />
          </div>
        </details>
      )}
    </div>
  );
}

function SeriesRows({
  series,
  group,
  today,
}: {
  series: readonly Series[];
  group: ScheduleGroup | undefined;
  today: ISODate;
}) {
  return (
    <ul className="divide-y divide-slate-200 overflow-hidden rounded-xl ring-1 ring-slate-200 dark:divide-slate-800 dark:ring-slate-800">
      {series.map((s) => (
        <li key={s.id}>
          <Link
            to="/series/$seriesId"
            params={{ seriesId: s.id }}
            // So the form comes back here, not to the calendar.
            search={{ from: group?.id ?? 'groups' }}
            className="flex min-h-14 items-center gap-3 px-4 py-3 hover:bg-slate-100 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-indigo-600 dark:hover:bg-slate-800"
          >
            <span
              aria-hidden="true"
              style={{
                backgroundColor: groupColor(group?.colorToken ?? s.colorToken ?? undefined),
              }}
              className="size-3 shrink-0 rounded-full"
            />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{s.title}</span>
              <span className="block text-sm text-slate-600 dark:text-slate-400">
                {seriesSummary(s, today)}
              </span>
            </span>
            <span aria-hidden="true" className="text-slate-400">
              ›
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
