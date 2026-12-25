// What the lists of classes say: the ones in a group (its own screen) and the
// ones in no group (the Groups screen). SeriesList.tsx draws them.

import {
  chainsOf,
  type ISODate,
  isArchived,
  lastPiece,
  type Rule,
  type ScheduleGroup,
  type Series,
} from '@tasks/core';
import { dateLabel, dayLabel, wallTimeLabel } from '../calendar/model/format.ts';
import { WEEKDAYS } from './form-values.ts';

/** `Mon, Wed, Fri`, `Every day`, `Thu, every 2 weeks`, or the one day it happens. */
export function repeatLabel(rule: Rule, startDate: ISODate): string {
  switch (rule.freq) {
    case 'once':
      return `${dayLabel(startDate)} ${startDate.slice(0, 4)}`;
    case 'daily':
      return rule.interval === 1 ? 'Every day' : `Every ${rule.interval} days`;
    case 'weekly': {
      const days =
        rule.byDay.length === 7
          ? 'Every day'
          : WEEKDAYS.filter(({ day }) => rule.byDay.includes(day))
              .map(({ short }) => short)
              .join(', ');
      return rule.interval === 1 ? days : `${days}, every ${rule.interval} weeks`;
    }
  }
}

/** The line under a class's title: `Mon, Wed · 10:00 AM · C-301 · From 5 Jan 2027`. */
export function seriesSummary(series: Series, today: ISODate): string {
  const { rule, startDate, untilDate } = series;
  const parts = [repeatLabel(rule, startDate), wallTimeLabel(series.startTime)];
  if (series.location) parts.push(series.location);
  // A one-off already says its only day.
  if (rule.freq !== 'once') {
    if (startDate > today) parts.push(`From ${dateLabel(startDate)}`);
    if (untilDate !== null) {
      const word = isArchived(series, today) ? 'Ended' : 'Last day';
      parts.push(`${word} ${dateLabel(untilDate)}`);
    }
  }
  return parts.join(' · ');
}

/** The classes of one group, or in none (`null`). A class whose timing changed is one, as it is now. */
export function classesIn(series: readonly Series[], groupId: string | null): Series[] {
  return chainsOf(series.filter((s) => s.groupId === groupId)).map(lastPiece);
}

/** What an earlier piece of a class was: `Mon, Wed · 10:00 AM, until 3 Nov 2026`. */
export function earlierTiming(piece: Series): string {
  const timing = `${repeatLabel(piece.rule, piece.startDate)} · ${wallTimeLabel(piece.startTime)}`;
  return piece.untilDate === null ? timing : `${timing}, until ${dateLabel(piece.untilDate)}`;
}

/**
 * The classes still to come and the ones that have ended, by their own last day or
 * their group's. They keep the order they came in: by title, as the server sorts them.
 */
export function seriesSections(
  series: readonly Series[],
  today: ISODate,
  group?: Pick<ScheduleGroup, 'untilDate'>,
): { running: Series[]; ended: Series[] } {
  const hasEnded = (s: Series) =>
    isArchived(s, today) || (group !== undefined && isArchived(group, today));
  return {
    running: series.filter((s) => !hasEnded(s)),
    ended: series.filter(hasEnded),
  };
}
