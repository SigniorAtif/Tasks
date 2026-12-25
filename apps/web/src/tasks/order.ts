// Moving a row up or down in a list the user orders by hand (ADR v1.0). The app only says
// which row it goes after; the server works out the rest.

type Row = { id: string };

/** The list with one row put right after another, or in front of everything (`null`). */
export function placeAfter<R extends Row>(
  rows: readonly R[],
  id: string,
  after: string | null,
): R[] {
  const moved = rows.find((row) => row.id === id);
  const rest = rows.filter((row) => row.id !== id);
  const at = after === null ? 0 : rest.findIndex((row) => row.id === after) + 1;
  // An anchor that's gone: leave everything where it is.
  if (moved === undefined || (after !== null && at === 0)) return [...rows];
  return [...rest.slice(0, at), moved, ...rest.slice(at)];
}

/** The rows in the order of `ids`. Rows that aren't in it, added since, stay at the end. */
export function inOrderOf<R extends Row>(rows: readonly R[], ids: readonly string[]): R[] {
  const position = new Map(ids.map((id, index) => [id, index]));
  const at = (row: R) => position.get(row.id) ?? ids.length;
  return [...rows].sort((a, b) => at(a) - at(b));
}

/**
 * What `after` has to be to move the row at `index` one place, among the rows on screen.
 * `undefined` = it's at that end already.
 */
export function stepAfter(
  rows: readonly Row[],
  index: number,
  step: 'up' | 'down',
): string | null | undefined {
  if (step === 'down') return rows[index + 1]?.id;
  if (index === 0) return undefined;
  return rows[index - 2]?.id ?? null;
}
