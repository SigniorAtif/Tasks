// The `occurrence_override` table: what was said about single occurrences
// (a cancelled class, a lab moved to Friday, a make-up class). v0.2 only read
// it; v0.3 writes the status and cancel reason of one occurrence.

import type {
  DateWindow,
  ISODate,
  ModifiedOverride,
  OccurrenceOverride,
  updateOccurrenceSchema,
} from '@tasks/core';
import { and, between, eq, getTableColumns, gte, inArray, isNull, or } from 'drizzle-orm';
import type { z } from 'zod';
import { occurrenceOverride } from '../db/schema.ts';
import type { UserScope } from '../db/user-scope.ts';
import { toOverride } from './rows.ts';

/**
 * Every override `expand()` could need for the window: those whose original
 * date is in it (the occurrence the rule made there was cancelled, moved out
 * or annotated) and those whose new date is in it (moved in from elsewhere,
 * or an extra, which has only a new date).
 */
export async function listOverridesIn(
  scope: UserScope,
  window: DateWindow,
): Promise<OccurrenceOverride[]> {
  const rows = await scope.tx
    .select()
    .from(occurrenceOverride)
    .where(
      and(
        eq(occurrenceOverride.userId, scope.userId),
        or(
          between(occurrenceOverride.originalDate, window.from, window.to),
          between(occurrenceOverride.newDate, window.from, window.to),
        ),
      ),
    );
  return rows.map(toOverride);
}

/** Every override of these series, whatever its dates: what a new last day could hide. */
export async function listOverridesOf(
  scope: UserScope,
  seriesIds: readonly string[],
): Promise<OccurrenceOverride[]> {
  if (seriesIds.length === 0) return [];
  const rows = await scope.tx
    .select()
    .from(occurrenceOverride)
    .where(
      and(
        eq(occurrenceOverride.userId, scope.userId),
        inArray(occurrenceOverride.seriesId, [...seriesIds]),
      ),
    );
  return rows.map(toOverride);
}

/** What was said about the occurrences these series have, or had, on `originalDate`. */
export async function listOverridesOn(
  scope: UserScope,
  seriesIds: readonly string[],
  originalDate: ISODate,
): Promise<ModifiedOverride[]> {
  const rows = await scope.tx
    .select()
    .from(occurrenceOverride)
    .where(
      and(
        eq(occurrenceOverride.userId, scope.userId),
        inArray(occurrenceOverride.seriesId, [...seriesIds]),
        eq(occurrenceOverride.originalDate, originalDate),
      ),
    );
  return rows.map(toOverride).filter((o): o is ModifiedOverride => o.kind === 'modified');
}

/** A validated occurrence `PATCH` body: a cancel or restore, or a move. */
export type OccurrenceChanges = z.output<typeof updateOccurrenceSchema>;

// Columns that only identify the row or keep its history. Every other column is
// something said about the occurrence, so a column added later counts by itself.
// Listed by their typed names, so renaming one of them fails the typecheck here.
type Column = keyof typeof occurrenceOverride.$inferSelect;
const IDENTITY_COLUMNS: ReadonlySet<string> = new Set<Column>([
  'id',
  'userId',
  'seriesId',
  'kind',
  'originalDate',
  'createdAt',
  'updatedAt',
]);

/** True for a row with nothing left to say: no status, reason, move, length, confirmation or note. */
const saysNothing = and(
  ...Object.entries(getTableColumns(occurrenceOverride))
    .filter(([name]) => !IDENTITY_COLUMNS.has(name))
    .map(([, column]) => isNull(column)),
);

/**
 * Writes some fields of what's said about the occurrence of `originalDate`, and leaves
 * the others. The override row is created when there isn't one and deleted
 * when nothing is left on it, so a client never needs to know whether a row
 * exists; a restore keeps a row that still holds a note. Returns the override
 * as it now is, or `undefined` when there's none left.
 *
 * Two requests for the same occurrence at once (spec #6, edge case 6): the upsert is one
 * statement, so the second can't fail on the unique (series, original date)
 * constraint; it waits and then updates the first one's row. The upsert also
 * locks that row until the transaction ends, so the delete that follows sees
 * exactly what the upsert left, and no other request can slip in between. One
 * statement can't do both: every part of a statement reads the same snapshot,
 * so a DELETE can't see the row its own upsert just wrote.
 */
export async function setOverride(
  scope: UserScope,
  seriesId: string,
  originalDate: ISODate,
  change: Partial<
    Pick<ModifiedOverride, 'status' | 'cancelReason' | 'newDate' | 'newStartTime' | 'durationMin'>
  >,
): Promise<ModifiedOverride | undefined> {
  const [row] = await scope.tx
    .insert(occurrenceOverride)
    .values({ userId: scope.userId, seriesId, kind: 'modified', originalDate, ...change })
    .onConflictDoUpdate({
      target: [occurrenceOverride.seriesId, occurrenceOverride.originalDate],
      set: { ...change, updatedAt: new Date() },
      // Never false here: the series is this user's, so its overrides are too (D-034).
      setWhere: eq(occurrenceOverride.userId, scope.userId),
    })
    .returning();
  if (!row) throw new Error(`upsert of ${seriesId}:${originalDate} returned no row`);

  const emptied = await scope.tx
    .delete(occurrenceOverride)
    .where(
      and(
        eq(occurrenceOverride.userId, scope.userId),
        eq(occurrenceOverride.id, row.id),
        saysNothing,
      ),
    )
    .returning({ id: occurrenceOverride.id });
  if (emptied.length > 0) return undefined;

  const override = toOverride(row);
  if (override.kind !== 'modified') throw new Error(`override ${row.id} has an original date`);
  return override;
}

/**
 * Undoes every move of this series' occurrences, for a one-off that got a new date: it
 * happens once, so it can't also be where it was moved to before.
 */
export async function forgetMoves(scope: UserScope, seriesId: string): Promise<void> {
  const ofSeries = and(
    eq(occurrenceOverride.userId, scope.userId),
    eq(occurrenceOverride.seriesId, seriesId),
    eq(occurrenceOverride.kind, 'modified'),
  );
  await scope.tx
    .update(occurrenceOverride)
    .set({ newDate: null, newStartTime: null, durationMin: null })
    .where(ofSeries);
  await scope.tx.delete(occurrenceOverride).where(and(ofSeries, saysNothing));
}

/**
 * Hands overrides from one piece of a split series to another. With `since`, those of the
 * occurrences from that day on, for the piece that continues it. Those on days the new
 * timing never produces go too: moves still show, and the others are hidden there until the
 * old timing comes back. Extras stay: they have a date of their own, which a split doesn't touch.
 * Without `since`, every one, extras too, for a piece that is about to go.
 */
export async function moveOverrides(
  scope: UserScope,
  { from, to, since }: { from: string; to: string; since?: ISODate },
): Promise<void> {
  await scope.tx
    .update(occurrenceOverride)
    .set({ seriesId: to })
    .where(
      and(
        eq(occurrenceOverride.userId, scope.userId),
        eq(occurrenceOverride.seriesId, from),
        since === undefined ? undefined : gte(occurrenceOverride.originalDate, since),
      ),
    );
}
