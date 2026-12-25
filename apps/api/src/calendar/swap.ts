// "Start next semester": copying a group into a new one (ADR v0.3b). What to copy is
// core's (swap.ts); this reads and writes the rows.

import {
  clashWindow,
  copiedSeries,
  type ISODate,
  type ScheduleGroup,
  type SwapPreview,
  seriesToCopy,
  type swapGroupSchema,
} from '@tasks/core';
import { and, eq } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import type { z } from 'zod';
import { series as seriesTable } from '../db/schema.ts';
import type { UserScope } from '../db/user-scope.ts';
import type { Created } from '../db/writes.ts';
import { recordEvent } from '../events/events.ts';
import { clashesIn } from './clashes.ts';
import { createGroup, findGroup, listGroups, updateGroup } from './groups.ts';
import { listSeries } from './series.ts';

/** A validated `POST …/swap` body. */
type Swap = z.output<typeof swapGroupSchema>;

/**
 * What copying the group for a semester that starts on `startsOn` would make. The old
 * group is left out of the clashes: each class would only clash with its own copy, and
 * the app already warns when the two groups would run side by side.
 */
export async function previewSwap(
  scope: UserScope,
  id: string,
  startsOn: ISODate,
  today: ISODate,
): Promise<SwapPreview | undefined> {
  const groups = await listGroups(scope);
  const group = groups.find((g) => g.id === id);
  if (!group) return undefined;
  const series = await listSeries(scope);
  const inGroup = series.filter((s) => s.groupId === id);

  const next: ScheduleGroup = { ...group, id: 'next', untilDate: null };
  const copies = seriesToCopy(inGroup).map((s, i) =>
    copiedSeries(s, { id: `copy-${i}`, groupId: next.id, startsOn }),
  );
  const clashes = await clashesIn(
    scope,
    clashWindow(startsOn, today),
    copies.map((s) => s.id),
    {
      groups: [...groups, next],
      series: [...series.filter((s) => s.groupId !== id), ...copies],
    },
  );
  const oneOffs = inGroup.filter((s) => s.rule.freq === 'once').length;
  return { classes: copies.length, oneOffs, clashes };
}

/**
 * Copies the group, and gives the old one its last day when the swap says so. The caller's
 * transaction makes that one step. `undefined` if there's no such group.
 */
export async function swapGroup(
  scope: UserScope,
  id: string,
  { id: newId, name, startsOn, lastDay }: Swap,
): Promise<Created<ScheduleGroup> | undefined> {
  const group = await findGroup(scope, id);
  if (!group) return undefined;
  const made = await createGroup(scope, {
    id: newId,
    name,
    colorToken: group.colorToken,
    untilDate: null,
    observesHolidays: group.observesHolidays,
    attendance: group.attendance,
    attendanceThresholdPct: group.attendanceThresholdPct,
    // A date in the old semester. Empty counts from the new one's first class.
    attendanceTrackingFrom: null,
  });
  const series = await listSeries(scope);
  let next = made.row;
  if (!made.created) {
    // A retry whose first answer was lost. What was corrected in between counts, so the
    // copies nobody has seen yet are made again.
    await scope.tx
      .delete(seriesTable)
      .where(and(eq(seriesTable.userId, scope.userId), eq(seriesTable.groupId, newId)));
    next = (await updateGroup(scope, newId, { name })) ?? next;
  }

  const copies = seriesToCopy(series.filter((s) => s.groupId === id)).map((s) => ({
    ...copiedSeries(s, { id: uuidv7(), groupId: newId, startsOn }),
    userId: scope.userId,
  }));
  if (copies.length > 0) await scope.tx.insert(seriesTable).values(copies);
  if (lastDay !== undefined) await updateGroup(scope, id, { untilDate: lastDay });
  if (made.created) await recordEvent(scope, 'swap', { from: id, to: newId });
  return { row: next, created: made.created };
}
