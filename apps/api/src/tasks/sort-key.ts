// The order the user puts their tasks and projects in. Each row has a short text, and rows
// sort by it. A new place is a text between two others, so moving one row changes one row.
//
// The keys of one table are unique per user over every list, and closed and deleted rows
// count too: a row that comes back finds its place still free. Call these under the user's
// lock (lock.ts), or two moves at once could make the same key.

import { and, asc, desc, eq, gt, lt, ne, type SQL } from 'drizzle-orm';
import { generateKeyBetween } from 'fractional-indexing';
import type { project, task } from '../db/schema.ts';
import type { UserScope } from '../db/user-scope.ts';

/** The tables with an order. The queries here use only the columns they share. */
type Ordered = typeof task | typeof project;

const columns = (table: Ordered) => table as typeof project;

/** The first key that matches, in the given direction. `null` if there's none. */
async function nearest(
  scope: UserScope,
  ordered: Ordered,
  direction: typeof asc | typeof desc,
  ...where: SQL[]
): Promise<string | null> {
  const table = columns(ordered);
  const [row] = await scope.tx
    .select({ key: table.sortKey })
    .from(table)
    .where(and(eq(table.userId, scope.userId), ...where))
    .orderBy(direction(table.sortKey))
    .limit(1);
  return row?.key ?? null;
}

/** After every row of the user's, so also at the end of whichever list the row is in. */
export async function keyAtEnd(scope: UserScope, table: Ordered): Promise<string> {
  return generateKeyBetween(await nearest(scope, table, desc), null);
}

/** Right after the row with key `anchor`. `id` is the row that moves: not a neighbour. */
export async function keyAfter(
  scope: UserScope,
  table: Ordered,
  id: string,
  anchor: string,
): Promise<string> {
  const { sortKey, id: rowId } = columns(table);
  const next = await nearest(scope, table, asc, gt(sortKey, anchor), ne(rowId, id));
  return generateKeyBetween(anchor, next);
}

/** Before every other row of the list that `inList` describes. */
export async function keyAtStart(
  scope: UserScope,
  table: Ordered,
  id: string,
  ...inList: SQL[]
): Promise<string> {
  const { sortKey, id: rowId } = columns(table);
  const first = await nearest(scope, table, asc, ne(rowId, id), ...inList);
  if (first === null) return keyAtEnd(scope, table);
  const before = await nearest(scope, table, desc, lt(sortKey, first), ne(rowId, id));
  return generateKeyBetween(before, first);
}
