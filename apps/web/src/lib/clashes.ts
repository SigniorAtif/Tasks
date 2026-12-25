// Clashes in words, and asking the server for a class's (the phone holds only the weeks
// it has loaded, so it can't know them all).

import { type Clash, type ClashList, type ISODate, type Occurrence, paths } from '@tasks/core';
import { dayLabel, timeRangeLabel } from '../calendar/model/format.ts';
import { apiGet } from './api.ts';

const timeOf = (o: Occurrence) => timeRangeLabel(Date.parse(o.start), Date.parse(o.end), o.tzid);

/** `Thu 7 Jan`, with its year when that isn't this year's. */
const day = (date: ISODate, today: ISODate) =>
  date.slice(0, 4) === today.slice(0, 4) ? dayLabel(date) : `${dayLabel(date)} ${date.slice(0, 4)}`;

/** `Chem Lab (5:00–7:00 PM) overlaps Run (6:00–6:30 PM), 12 times from Thu 7 Jan 2027`. */
export function clashSentence({ occurrence, other, count }: Clash, today: ISODate): string {
  const first = day(occurrence.date, today);
  const when = count === 1 ? `on ${first}` : `${count} times from ${first}`;
  return `${occurrence.title} (${timeOf(occurrence)}) overlaps ${other.title} (${timeOf(other)}), ${when}`;
}

/**
 * What a class that was just saved overlaps. Nothing when the check fails: the class is
 * saved, and an error here would look as if it weren't.
 */
export async function clashesAfterSave(seriesId: string): Promise<Clash[]> {
  try {
    const { clashes } = await apiGet<ClashList>(`${paths.series}/${seriesId}/clashes`, {
      signal: AbortSignal.timeout(5_000),
    });
    return clashes;
  } catch {
    return [];
  }
}
