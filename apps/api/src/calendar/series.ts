// The `series` table: one timing pattern each ("Data Structures, Mondays,
// Wednesdays and Fridays at 08:00 for 60 minutes"). Same rules as groups.ts:
// every function takes a `UserScope` and still filters by `scope.userId`.
//
// `group_id` is checked by Postgres, not here: the composite foreign key
// `(user_id, group_id)` only accepts a group of the same user, and a refusal
// comes out of `guardedWrite` as a 422 on `groupId`. A series can also be in no
// group (`null`), and then carries its own colour.
//
// A split (ADR v0.3b) leaves linked rows that read as one series: `updateSeries` and
// `deleteSeries` act on all of them, whichever one the request names.

import {
  chainOf,
  type createSeriesSchema,
  firstDayOfRule,
  type ISODate,
  lastPiece,
  type Series,
  sameRule,
  splitSeries,
  TIMING_FIELDS,
  type updateSeriesSchema,
} from '@tasks/core';
import { and, asc, eq, inArray } from 'drizzle-orm';
import type { z } from 'zod';
import { series } from '../db/schema.ts';
import type { UserScope } from '../db/user-scope.ts';
import { alreadyCreated, type Created, guardedWrite, idTaken, refused } from '../db/writes.ts';
import { groupOfSeries } from './groups.ts';
import { forgetMoves, moveOverrides } from './overrides.ts';
import { toSeries } from './rows.ts';

/**
 * A validated `POST` body with its zone decided: the route fills in the
 * user's profile zone when the request didn't send one.
 */
export type NewSeries = Omit<z.output<typeof createSeriesSchema>, 'tzid'> & { tzid: string };
/** A validated `PATCH` body: only the fields being changed. */
export type SeriesChanges = z.output<typeof updateSeriesSchema>;

const mine = (scope: UserScope, id: string) =>
  and(eq(series.userId, scope.userId), eq(series.id, id));

/** Every series, in every group and in none, by title. */
export async function listSeries(scope: UserScope): Promise<Series[]> {
  const rows = await scope.tx
    .select()
    .from(series)
    .where(eq(series.userId, scope.userId))
    .orderBy(asc(series.title), asc(series.id));
  return rows.map(toSeries);
}

export async function findSeries(scope: UserScope, id: string): Promise<Series | undefined> {
  const [row] = await scope.tx.select().from(series).where(mine(scope, id));
  return row && toSeries(row);
}

/** Inserts the series, or finds the one an earlier attempt with the same id made. */
export async function createSeries(scope: UserScope, input: NewSeries): Promise<Created<Series>> {
  const [row] = await guardedWrite(Object.keys(input), () =>
    scope.tx
      .insert(series)
      .values({ ...input, userId: scope.userId })
      .onConflictDoNothing({ target: series.id })
      .returning(),
  );
  if (row) return { row: toSeries(row), created: true };
  return alreadyCreated(await findSeries(scope, input.id));
}

/** The series `id` belongs to, oldest piece first. `undefined` if there's no such series. */
export async function findChain(
  scope: UserScope,
  id: string,
): Promise<[Series, ...Series[]] | undefined> {
  return chainOf(await listSeries(scope), id);
}

/**
 * `findChain` for a change. The user's series stay locked until the transaction ends, so two splits of one series
 * can't both start from the same last piece, and a cancel can't land on a piece that a
 * split is ending.
 */
export async function lockChain(
  scope: UserScope,
  id: string,
): Promise<[Series, ...Series[]] | undefined> {
  await scope.tx
    .select({ id: series.id })
    .from(series)
    .where(eq(series.userId, scope.userId))
    .orderBy(asc(series.id))
    .for('update');
  // Read after the lock, by its own statement: it sees what the one we waited for wrote.
  return findChain(scope, id);
}

/**
 * Changes a series as the user sees it: the whole chain, whichever piece `id` names (see
 * `updateSeriesSchema`). `today` is the user's day. Returns the last piece, or `undefined`
 * if there's no such series.
 */
export async function updateSeries(
  scope: UserScope,
  id: string,
  { split, startDate, untilDate, ...changes }: SeriesChanges,
  today: ISODate,
): Promise<Series | undefined> {
  const found = await lockChain(scope, id);
  if (!found) return undefined;
  const timing = pick(changes, TIMING_FIELDS);
  const shared = omit(changes, TIMING_FIELDS);
  const write = (set: Partial<SeriesChanges>, ids: string[]) =>
    writePieces(scope, set, ids, { ...changes, startDate, untilDate });

  // A retry of a split that worked: the piece is there, so the rest corrects it. An exact
  // retry changes nothing, and one the user edited in between isn't lost.
  const retried = split !== undefined && found.some((piece) => piece.id === split.id);
  if (startDate !== undefined && found.length > 1) {
    if (!retried) throw refused('startDate', "can't change once the timing has changed part-way");
    await write({ startDate }, [found[0].id]);
  }

  const chain = untilDate ? await dropUnstarted(scope, found, untilDate, today) : found;
  await write(
    shared,
    chain.map((piece) => piece.id),
  );

  const last = lastPiece(chain);
  const previous = chain[chain.length - 2];
  // Written together with the last day: the database checks one against the other.
  const firstDay = previous || startDate === undefined ? {} : { startDate };
  const begins = firstDay.startDate ?? last.startDate;
  if (split && previous?.untilDate && split.from <= previous.untilDate) {
    throw refused('split.from', `must be after ${previous.untilDate}: the timing changed then`);
  }
  if (split && !retried && Object.keys(timing).length > 0 && split.from > begins) {
    return splitAt(scope, last.id, { split, timing, firstDay, untilDate });
  }

  const corrected: Partial<SeriesChanges> = { ...firstDay, ...timing };
  if (untilDate !== undefined) corrected.untilDate = untilDate;
  if (previous && split && timing.rule && !sameRule(timing.rule, last.rule)) {
    // Other days can begin earlier than the old ones did, from the day chosen on.
    corrected.startDate = firstDayOfRule(timing.rule, split.from);
  }
  await write(corrected, [last.id]);
  const updated = await findSeries(scope, last.id);
  const stillOnce = last.rule.freq === 'once' && updated?.rule.freq === 'once';
  if (stillOnce && updated.startDate !== last.startDate) {
    await forgetMoves(scope, last.id);
  }
  return updated;
}

/** Writes `set`, if there's anything in it, to these pieces. `sent` is what the request changes. */
async function writePieces(
  scope: UserScope,
  set: Partial<SeriesChanges>,
  ids: string[],
  sent: Partial<SeriesChanges>,
): Promise<void> {
  if (Object.keys(set).length === 0) return;
  const names = Object.entries(sent).flatMap(([name, value]) => (value === undefined ? [] : name));
  await guardedWrite(names, () =>
    scope.tx
      .update(series)
      .set(set)
      .where(and(eq(series.userId, scope.userId), inArray(series.id, ids))),
  );
}

/**
 * Ending a class before its newest timing begins, such as archiving it the day after
 * planning a change: a piece that would start after `lastDay` and hasn't begun by `today`
 * goes, and what was said about its days goes back to the piece before. One that has
 * begun stays, since past classes are never rewritten, and the last day is refused.
 */
async function dropUnstarted(
  scope: UserScope,
  chain: [Series, ...Series[]],
  lastDay: ISODate,
  today: ISODate,
): Promise<[Series, ...Series[]]> {
  const last = lastPiece(chain);
  const previous = chain[chain.length - 2];
  if (!previous || last.startDate <= lastDay) return chain;
  if (last.startDate < today) {
    throw refused('untilDate', `must be ${last.startDate} or later: the timing changed then`);
  }
  await moveOverrides(scope, { from: last.id, to: previous.id });
  await scope.tx.delete(series).where(mine(scope, last.id));
  return dropUnstarted(scope, chain.slice(0, -1) as [Series, ...Series[]], lastDay, today);
}

/**
 * Ends the series the day before `split.from` and continues it, with the new timing, as
 * `split.id`. A new last day is the new piece's: the old one never runs longer than it did.
 */
async function splitAt(
  scope: UserScope,
  id: string,
  change: {
    split: NonNullable<SeriesChanges['split']>;
    timing: Pick<SeriesChanges, (typeof TIMING_FIELDS)[number]>;
    firstDay: { startDate?: ISODate };
    untilDate: ISODate | null | undefined;
  },
): Promise<Series> {
  const { split, timing, firstDay } = change;
  const current = await findSeries(scope, id);
  if (!current) throw new Error(`series ${id} vanished while locked`);
  const untilDate = change.untilDate === undefined ? current.untilDate : change.untilDate;
  const plan = splitSeries({
    series: { ...current, ...firstDay, untilDate },
    at: split.from,
    changes: timing,
    overrides: [],
    newId: split.id,
  });
  const groupEnds = (await groupOfSeries(scope, current))?.untilDate ?? null;
  if (plan.kind !== 'split' || (groupEnds !== null && plan.next.startDate > groupEnds)) {
    throw refused('split.from', 'leaves no class with the new timing before the last day');
  }

  const ended = current.untilDate !== null && current.untilDate < split.from;
  const ends = ended ? current.untilDate : plan.old.untilDate;
  await writePieces(scope, { ...firstDay, untilDate: ends }, [id], { ...firstDay, untilDate });
  const [next] = await guardedWrite(Object.keys(timing), () =>
    scope.tx
      .insert(series)
      .values({ ...plan.next, userId: scope.userId })
      .onConflictDoNothing({ target: series.id })
      .returning(),
  );
  if (!next) throw idTaken();
  await moveOverrides(scope, { from: id, to: split.id, since: split.from });
  return toSeries(next);
}

/** Deletes the series, every piece of it, and its overrides (the foreign key cascades). */
export async function deleteSeries(scope: UserScope, id: string): Promise<boolean> {
  const chain = await lockChain(scope, id);
  if (!chain) return false;
  const ids = chain.map((piece) => piece.id);
  await scope.tx
    .delete(series)
    .where(and(eq(series.userId, scope.userId), inArray(series.id, ids)));
  return true;
}

function pick<T extends object, K extends keyof T>(from: T, keys: readonly K[]): Pick<T, K> {
  return Object.fromEntries(
    Object.entries(from).filter(([key]) => (keys as readonly string[]).includes(key)),
  ) as Pick<T, K>;
}

function omit<T extends object, K extends keyof T>(from: T, keys: readonly K[]): Omit<T, K> {
  return Object.fromEntries(
    Object.entries(from).filter(([key]) => !(keys as readonly string[]).includes(key)),
  ) as Omit<T, K>;
}
