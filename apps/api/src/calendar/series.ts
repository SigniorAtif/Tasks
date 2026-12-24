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
  lastPiece,
  type Series,
  splitSeries,
  type updateSeriesSchema,
} from '@tasks/core';
import { and, asc, eq, inArray } from 'drizzle-orm';
import type { z } from 'zod';
import { series } from '../db/schema.ts';
import type { UserScope } from '../db/user-scope.ts';
import { AppError } from '../http/errors.ts';
import { groupOfSeries } from './groups.ts';
import { moveOverrides } from './overrides.ts';
import { toSeries } from './rows.ts';
import { alreadyCreated, type Created, guardedWrite } from './writes.ts';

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

/** The columns that are the timing: what a split can start on a chosen day. */
const TIMING = ['rule', 'startTime', 'durationMin'] as const;
/** The columns only one piece of a split series has a say in. */
const OWN = ['startDate', 'untilDate'] as const;

const refused = (path: string, message: string) =>
  new AppError('validation_failed', {
    detail: 'Some fields are missing or invalid.',
    errors: [{ path, message }],
  });

/**
 * The series `id` belongs to, oldest piece first. `undefined` if there's no such series.
 * The user's series stay locked until the transaction ends, so two splits of one series
 * can't both start from the same last piece.
 */
async function lockChain(scope: UserScope, id: string): Promise<[Series, ...Series[]] | undefined> {
  await scope.tx
    .select({ id: series.id })
    .from(series)
    .where(eq(series.userId, scope.userId))
    .orderBy(asc(series.id))
    .for('update');
  // Read after the lock, by its own statement: it sees what the one we waited for wrote.
  return chainOf(await listSeries(scope), id);
}

/**
 * Changes a series as the user sees it: the whole chain, whichever piece `id` names (see
 * `updateSeriesSchema`). Returns its last piece, or `undefined` if there's no such series.
 */
export async function updateSeries(
  scope: UserScope,
  id: string,
  { split, ...changes }: SeriesChanges,
): Promise<Series | undefined> {
  const chain = await lockChain(scope, id);
  if (!chain) return undefined;
  const last = lastPiece(chain);
  // A retry of a split that worked: everything it asked for was saved with it.
  if (split && chain.some((piece) => piece.id === split.id)) return last;

  if (changes.startDate !== undefined && chain.length > 1) {
    throw refused('startDate', "can't change once the timing has changed part-way");
  }
  if (split && chain.length > 1 && split.from < last.startDate) {
    throw refused('split.from', `must be ${last.startDate} or later: the timing changed that day`);
  }

  const sent = Object.keys(changes);
  const write = async (ids: string[], set: Partial<SeriesChanges>) => {
    if (Object.keys(set).length === 0) return;
    await guardedWrite(sent, () =>
      scope.tx
        .update(series)
        .set(set)
        .where(and(eq(series.userId, scope.userId), inArray(series.id, ids))),
    );
  };
  const timing = pick(changes, TIMING);
  const own = pick(changes, OWN);
  await write(
    chain.map((piece) => piece.id),
    omit(changes, [...TIMING, ...OWN]),
  );

  const splits =
    split !== undefined &&
    Object.keys(timing).length > 0 &&
    split.from > (changes.startDate ?? last.startDate);
  if (!splits) {
    await write([last.id], { ...own, ...timing });
    return findSeries(scope, last.id);
  }
  await write([last.id], own);
  return splitAt(scope, last.id, split, timing);
}

/** Ends the series the day before `split.from` and continues it, with a new timing, as `split.id`. */
async function splitAt(
  scope: UserScope,
  id: string,
  split: NonNullable<SeriesChanges['split']>,
  timing: Pick<SeriesChanges, (typeof TIMING)[number]>,
): Promise<Series> {
  const current = await findSeries(scope, id);
  if (!current) throw new Error(`series ${id} vanished while locked`);
  const plan = splitSeries({
    series: current,
    at: split.from,
    changes: timing,
    overrides: [],
    newId: split.id,
  });
  const groupEnds = (await groupOfSeries(scope, current))?.untilDate ?? null;
  if (plan.kind !== 'split' || (groupEnds !== null && plan.next.startDate > groupEnds)) {
    throw refused('split.from', 'leaves no class with the new timing before the last day');
  }

  const { untilDate } = plan.old;
  await scope.tx.update(series).set({ untilDate }).where(mine(scope, id));
  const [next] = await guardedWrite(Object.keys(timing), () =>
    scope.tx
      .insert(series)
      .values({ ...plan.next, userId: scope.userId })
      .onConflictDoNothing({ target: series.id })
      .returning(),
  );
  if (!next) return alreadyCreated<Series>(undefined).row;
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
