import { describe, expect, it } from 'vitest';
import { inOrderOf, placeAfter, stepAfter } from './order.ts';

const rows = (ids: string) => [...ids].map((id) => ({ id }));
const ids = (list: readonly { id: string }[]) => list.map(({ id }) => id).join('');

describe('placeAfter', () => {
  it('moves one row', () => {
    expect(ids(placeAfter(rows('abcd'), 'd', 'a'))).toBe('adbc');
    expect(ids(placeAfter(rows('abcd'), 'a', 'c'))).toBe('bcad');
    expect(ids(placeAfter(rows('abcd'), 'c', null))).toBe('cabd');
  });

  it('changes nothing when a row is gone', () => {
    expect(ids(placeAfter(rows('abc'), 'x', 'a'))).toBe('abc');
    expect(ids(placeAfter(rows('abc'), 'a', 'x'))).toBe('abc');
  });
});

it('inOrderOf keeps new rows at the end', () => {
  expect(ids(inOrderOf(rows('xabcy'), ['c', 'a', 'gone', 'b']))).toBe('cabxy');
});

describe('stepAfter', () => {
  it('names the row to go after, and stops at the ends', () => {
    const list = rows('abc');
    expect(stepAfter(list, 0, 'up')).toBeUndefined();
    expect(stepAfter(list, 1, 'up')).toBeNull();
    expect(stepAfter(list, 2, 'up')).toBe('a');
    expect(stepAfter(list, 0, 'down')).toBe('b');
    expect(stepAfter(list, 2, 'down')).toBeUndefined();
  });

  it('gives back what placeAfter needs', () => {
    const list = rows('abcd');
    const up = stepAfter(list, 2, 'up') as string | null;
    expect(ids(placeAfter(list, 'c', up))).toBe('acbd');
    const down = stepAfter(list, 1, 'down') as string;
    expect(ids(placeAfter(list, 'b', down))).toBe('acbd');
  });
});
