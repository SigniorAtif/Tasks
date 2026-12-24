import { describe, expect, it } from 'vitest';
import { chainOf, chainsOf, lastPiece } from './chain.ts';

const row = (id: string, previousSeriesId: string | null = null) => ({ id, previousSeriesId });
const ids = (chain: readonly { id: string }[] | undefined) => chain?.map((s) => s.id);

describe('chains of split series', () => {
  // Physics was split twice; Pottery never.
  const list = [row('p3', 'p2'), row('pottery'), row('p1'), row('p2', 'p1')];

  it('puts linked pieces together, oldest first, whatever order they come in', () => {
    expect(chainsOf(list).map(ids)).toEqual([['p1', 'p2', 'p3'], ['pottery']]);
  });

  it('finds the chain from any of its pieces', () => {
    for (const id of ['p1', 'p2', 'p3']) {
      expect(ids(chainOf(list, id))).toEqual(['p1', 'p2', 'p3']);
    }
    expect(ids(chainOf(list, 'pottery'))).toEqual(['pottery']);
    expect(chainOf(list, 'gone')).toBeUndefined();
  });

  it('starts at a piece whose earlier one is missing', () => {
    expect(chainsOf([row('p2', 'p1')]).map(ids)).toEqual([['p2']]);
  });

  it('takes the last piece as the one in force', () => {
    expect(lastPiece([row('p1'), row('p2', 'p1')]).id).toBe('p2');
  });
});
