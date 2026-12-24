// A split leaves two linked series rows, and a second split three: "Physics Mon/Wed
// until 3 Nov", then "Physics Tue/Thu from 4 Nov" (ADR v0.3b). The user sees one Physics,
// so whatever acts on "the class" acts on the whole chain.

import type { Series } from '../types.ts';

type Linked = Pick<Series, 'id' | 'previousSeriesId'>;

/**
 * Every chain in `series`, each oldest piece first. A series that was never split is a
 * chain of one. A piece whose earlier one isn't in the list starts a chain. Chains come in
 * the order their last piece has in the list.
 */
export function chainsOf<T extends Linked>(series: readonly T[]): [T, ...T[]][] {
  const byId = new Map(series.map((s) => [s.id, s]));
  const continued = new Set(series.map((s) => s.previousSeriesId));
  return series
    .filter((s) => !continued.has(s.id))
    .map((last) => {
      const chain: [T, ...T[]] = [last];
      let piece = last;
      while (piece.previousSeriesId !== null) {
        const earlier = byId.get(piece.previousSeriesId);
        if (earlier === undefined) break;
        chain.unshift(earlier);
        piece = earlier;
      }
      return chain;
    });
}

/** The chain that holds the series `id`, oldest piece first; `undefined` if it isn't in the list. */
export function chainOf<T extends Linked>(
  series: readonly T[],
  id: string,
): [T, ...T[]] | undefined {
  return chainsOf(series).find((chain) => chain.some((s) => s.id === id));
}

/** The piece in force from now on: the one its form shows and a new timing changes. */
export function lastPiece<T>(chain: readonly [T, ...T[]]): T {
  return chain[chain.length - 1] as T;
}
