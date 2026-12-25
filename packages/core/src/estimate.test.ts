import { describe, expect, it } from 'vitest';
import { formatEstimate, parseEstimate } from './estimate.ts';

describe('parseEstimate', () => {
  it.each([
    ['30m', 30],
    ['2h', 120],
    ['1h30m', 90],
    [' 1H 30 M ', 90],
    ['1h30', 90],
    ['45', 45],
    ['10000m', 10_000],
  ])('reads %j', (text, minutes) => {
    expect(parseEstimate(text)).toBe(minutes);
  });

  it.each(['', '0m', '10001', '167h', 'soon', '1.5h', '-5m', '30m1h', 'h'])(
    'refuses %j',
    (text) => {
      expect(parseEstimate(text)).toBeNull();
    },
  );
});

describe('formatEstimate', () => {
  it.each([
    [30, '30m'],
    [60, '1h'],
    [90, '1h30m'],
    [10_000, '166h40m'],
  ])('writes %i as %s, and reads it back', (minutes, text) => {
    expect(formatEstimate(minutes)).toBe(text);
    expect(parseEstimate(text)).toBe(minutes);
  });
});
